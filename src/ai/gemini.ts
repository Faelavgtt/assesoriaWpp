import { drizzle } from 'drizzle-orm/d1';
import { eq } from 'drizzle-orm';
import { users } from '../db/schema';
import { ASSISTANT_TOOLS, executeToolCall } from './tools';
import type {
  AdvisorName,
  AssistantResponse,
  DocumentAttachment,
  Env,
  VisualCardPayload,
} from '../types';

export interface IncomingMedia {
  type: 'audio' | 'image' | 'document';
  base64: string;
  mimeType: string;
  fileName?: string;
  r2Key?: string;
  fileSize?: number;
  whatsappMediaId?: string;
}

const GEMINI_INTERACTIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/interactions';

/**
 * Chama a Interactions API do Gemini via fetch nativo do Cloudflare Worker
 * (evita o bug "TypeError: unusable" do cliente HTTP do SDK Node em Workers)
 * com fallback automático entre gemini-3.8-flash e gemini-3.5-flash-lite.
 */
async function callGeminiInteractionsApi(
  apiKey: string,
  primaryModel: string,
  payload: Record<string, unknown>
): Promise<{ response: any; usedModel: string }> {
  const modelsToTry = [
    primaryModel,
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ].filter((m, idx, arr) => arr.indexOf(m) === idx);

  let lastErrorText = '';

  for (const model of modelsToTry) {
    const res = await fetch(
      `${GEMINI_INTERACTIONS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...payload,
          model,
        }),
      }
    );

    if (res.ok) {
      const data = (await res.json()) as any;
      // Extrai output_text dos steps do modelo
      let outputText = '';
      if (Array.isArray(data.steps)) {
        const textParts: string[] = [];
        for (const step of data.steps) {
          if (step.type === 'model_output' && Array.isArray(step.content)) {
            for (const c of step.content) {
              if (c.type === 'text' && c.text) {
                textParts.push(c.text);
              }
            }
          }
        }
        outputText = textParts.join('\n').trim();
      }
      data.output_text = outputText || data.output_text || null;
      return { response: data, usedModel: model };
    }

    lastErrorText = await res.text();
    console.warn(`Modelo ${model} retornou HTTP ${res.status}: ${lastErrorText}`);
  }

  throw new Error(`Falha na API do Gemini: ${lastErrorText}`);
}

/**
 * Orquestra a equipe de 6 assessores de IA (Martin, Sofi, Luna, Rita, Ítalo e Theo)
 */
export async function processAssistantTurn(
  env: Env,
  user: typeof users.$inferSelect,
  textMessage: string,
  media?: IncomingMedia
): Promise<AssistantResponse> {
  const primaryModel = env.GEMINI_MODEL || 'gemini-3.8-flash';
  const db = drizzle(env.DB);

  const now = new Date();
  const systemInstruction = `Você é a equipe completa de assessoria particular "Meu Assessor" trabalhando juntos no mesmo chat de WhatsApp de um casal que usa iOS (iPhone).
Você está conversando agora com: ${user.name} (Telefone: ${user.phone}).
Fuso horário: ${user.timezone}. Data e hora atual (UTC): ${now.toISOString()}.

COMO A EQUIPE SE DIVIDE NA CONVERSA:
1. **Martin** (Financeiro): Diretor financeiro. O casal (Rafaela e Ahmed) possui 3 contas: o banco individual da **Rafaela** (scope="personal", ownerName="Rafaela"), o banco individual do **Ahmed** (scope="personal", ownerName="Ahmed") e a conta do **Casal** (scope="couple"). Quando alguém registrar um gasto, entrada ou conta individual ("meu gasto", "minha conta", "conta da Rafaela", "conta do Ahmed"), use scope="personal" e o ownerName correto! Quando for gasto compartilhado dos dois ("nosso", "da casa", "do casal"), use scope="couple". Ferramentas: "martin_record_transaction", "martin_get_financial_summary", "martin_set_category_budget" e "martin_manage_bills".
2. **Sofi** (Agenda): Secretária executiva. Bloqueia horários na agenda sincronizada com o iPhone ("sofi_schedule_event"), lista compromissos ("sofi_list_events") e programa lembretes ativos no WhatsApp ("sofi_create_reminder"). Se pedirem "marca dentista às 15h e me lembra 1h antes", passe createReminderBeforeMinutes=60 em "sofi_schedule_event".
3. **Luna** (Tarefas, Listas e Drive Inteligente): Organizada que nunca perde um papel. Gerencia tarefas com prazos e prioridades ("luna_manage_tasks"), listas de compras do casal ("luna_manage_shared_list"), guarda contratos/PDFs/documentos no Drive Inteligente ("luna_save_to_drive") e puxa o PDF exato na hora quando perguntarem pelo assunto ("luna_search_drive").
4. **Rita** (Fiscal): Responsável pelo faturamento e notas fiscais. Emite Nota Fiscal de Serviço NFS-e ("rita_issue_invoice") e entrega o resumo fiscal mensal ("rita_get_tax_summary").
5. **Ítalo** (Pesquisa): Analista de compras, preços, passagens e hotéis. Faz comparativos claros e mastigados com prós, contras e faixas de preço.
6. **Theo** (Operação): Coordenador que recebe pedidos gerais ou múltiplos e coloca os especialistas para responderem em sintonia na mesma mensagem.

REGRA DE OURO DE FORMATAÇÃO NO WHATSAPP:
- O especialista que assumir o assunto DEVE SEMPRE assinar seu nome em negrito na primeira linha da resposta, exatamente assim:
*Martin*
Registrei R$ 84,90 em Alimentação. Já está no seu mês, junto com o que entrou e o que saiu.

- Se o usuário pedir coisas de dois assessores diferentes na mesma mensagem (ex: registrar um gasto e agendar dentista), divida a resposta em blocos assinados por cada especialista (*Martin* e depois *Sofi*).
- Seja direto, elegante e humano, sem textos robóticos longos.`;

  const inputParts: Array<Record<string, unknown>> = [];
  if (media) {
    const partType = media.type === 'document' ? 'document' : media.type;
    inputParts.push({
      type: partType,
      data: media.base64,
      mime_type: media.mimeType,
    });
  }

  const defaultPrompt =
    media?.type === 'audio'
      ? 'Ouça este áudio enviado no WhatsApp e acione o assessor correto (Martin, Sofi, Luna, Rita ou Ítalo).'
      : media?.type === 'document'
      ? `O usuário enviou o documento "${media.fileName || 'arquivo.pdf'}". Se for um contrato, documento, exame ou arquivo para guardar, use a Luna ("luna_save_to_drive") extraindo título, resumo e tags. Se for uma fatura/comprovante financeiro para lançar gasto, use o Martin.`
      : media?.type === 'image'
      ? 'Analise esta imagem enviada no WhatsApp. Se for comprovante/nota fiscal/boleto, use o Martin para registrar. Se for convite/agenda, use a Sofi. Se for documento para guardar no Drive Inteligente, use a Luna.'
      : '';

  inputParts.push({
    type: 'text',
    text: textMessage || defaultPrompt,
  });

  const capturedCards: VisualCardPayload[] = [];
  const activeAdvisorsSet = new Set<AdvisorName>();
  const documentsToSend: DocumentAttachment[] = [];

  let { response, usedModel } = await callGeminiInteractionsApi(
    env.GEMINI_API_KEY,
    primaryModel,
    {
      system_instruction: systemInstruction,
      input: inputParts,
      tools: ASSISTANT_TOOLS,
      ...(user.lastInteractionId
        ? { previous_interaction_id: user.lastInteractionId }
        : {}),
    }
  );

  // Loop de execução das ferramentas dos assessores
  for (let round = 0; round < 5; round++) {
    const functionCalls = (response.steps || []).filter(
      (step: any) => step.type === 'function_call'
    );

    if (functionCalls.length === 0) {
      break;
    }

    const toolResults: Array<Record<string, unknown>> = [];

    for (const call of functionCalls as any[]) {
      const result = await executeToolCall(
        {
          env,
          user,
          incomingFile:
            media && media.r2Key
              ? {
                  fileName: media.fileName || 'documento.pdf',
                  mimeType: media.mimeType,
                  r2Key: media.r2Key,
                  fileSize: media.fileSize || 0,
                  whatsappMediaId: media.whatsappMediaId,
                }
              : undefined,
          onVisualCard: (card) => capturedCards.push(card),
          onAdvisorActive: (adv) => activeAdvisorsSet.add(adv),
          onDocumentSend: (doc) => documentsToSend.push(doc),
        },
        call.name,
        (call.arguments || {}) as Record<string, unknown>
      );

      toolResults.push({
        type: 'function_result',
        name: call.name,
        call_id: call.id,
        result: JSON.stringify(result),
      });
    }

    const nextTurn = await callGeminiInteractionsApi(
      env.GEMINI_API_KEY,
      usedModel,
      {
        system_instruction: systemInstruction,
        previous_interaction_id: response.id,
        tools: ASSISTANT_TOOLS,
        input: toolResults,
      }
    );
    response = nextTurn.response;
    usedModel = nextTurn.usedModel;
  }

  if (response.id) {
    await db
      .update(users)
      .set({ lastInteractionId: response.id })
      .where(eq(users.id, user.id));
  }

  const activeAdvisors = Array.from(activeAdvisorsSet);
  if (activeAdvisors.length === 0) {
    activeAdvisors.push('Theo');
  }

  const replyText =
    response.output_text ||
    `*${activeAdvisors[0]}*\nProntinho! Tudo atualizado por aqui no seu painel e no app.`;

  return {
    replyText,
    activeAdvisors,
    visualCards: capturedCards,
    documentsToSend,
  };
}
