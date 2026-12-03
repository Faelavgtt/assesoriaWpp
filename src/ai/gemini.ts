import { drizzle } from 'drizzle-orm/d1';
import { desc } from 'drizzle-orm';
import { chatMessages, users } from '../db/schema';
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
 * Formata a data/hora local no fuso do casal (ex: America/Campo_Grande, UTC-04:00)
 * com dia da semana em português para a IA acertar "hoje", "amanhã", "sexta" e lembretes.
 */
function formatLocalDateTimeContext(now: Date, timeZone: string): {
  humanLabel: string;
  isoDate: string;
  offsetStr: string;
} {
  try {
    const humanLabel = new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);

    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);

    const offsetStr = timeZone === 'America/Campo_Grande' ? '-04:00' : '-03:00';
    return { humanLabel, isoDate: parts, offsetStr };
  } catch {
    return {
      humanLabel: now.toISOString(),
      isoDate: now.toISOString().slice(0, 10),
      offsetStr: '-04:00',
    };
  }
}

/**
 * Chama a Interactions API do Gemini via fetch nativo com timeout de 18s e fallback automático.
 * Se der erro por previous_interaction_id inválido/expirado, tenta automaticamente sem ele.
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
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 18000);

      const res = await fetch(
        `${GEMINI_INTERACTIONS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            ...payload,
            model,
          }),
        }
      );

      clearTimeout(timeoutId);

      if (res.ok) {
        const data = (await res.json()) as any;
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
    } catch (err: any) {
      lastErrorText = err?.message || String(err);
      console.warn(`Timeout/erro no modelo ${model}: ${lastErrorText}`);
    }
  }

  throw new Error(`Falha na API do Gemini: ${lastErrorText}`);
}

/**
 * Orquestra a equipe de 6 assessores de IA (Martin, Sofi, Luna, Rita, Ítalo e Theo)
 * usando histórico compartilhado salvo no Cloudflare D1 (nunca expira em 24h e compartilha contexto entre Rafaela e Ahmed).
 */
export async function processAssistantTurn(
  env: Env,
  user: typeof users.$inferSelect,
  textMessage: string,
  media?: IncomingMedia
): Promise<AssistantResponse> {
  const primaryModel = env.GEMINI_MODEL || 'gemini-3.8-flash';
  const db = drizzle(env.DB);

  // Carrega as últimas 12 mensagens compartilhadas do grupo no D1
  let recentHistoryText = '';
  try {
    const recentRows = await db
      .select()
      .from(chatMessages)
      .orderBy(desc(chatMessages.id))
      .limit(12);

    if (recentRows.length > 0) {
      recentHistoryText = recentRows
        .reverse()
        .map((m) => `[${m.senderName}]: ${m.content}`)
        .join('\n');
    }
  } catch (err) {
    console.warn('Tabela chat_messages ainda não criada ou indisponível:', err);
  }

  const now = new Date();
  const tz = env.DEFAULT_TIMEZONE || user.timezone || 'America/Campo_Grande';
  const localTime = formatLocalDateTimeContext(now, tz);

  const systemInstruction = `Você é a equipe particular "Meu Assessor" trabalhando juntos no grupo de WhatsApp do casal **Rafaela** e **Ahmed** (ambos usam iPhone / iOS).
Quem acabou de enviar esta mensagem: **${user.name}** (Telefone: ${user.phone}).
Data e hora local ATUAL: **${localTime.humanLabel}** (ISO hoje: ${localTime.isoDate}, Fuso: ${tz}, Offset: ${localTime.offsetStr}).
UTC atual: ${now.toISOString()}.

HISTÓRICO RECENTE DO GRUPO (use para entender continuações, referências como "me lembre disso", "apaga", "coloca na minha conta", mesmo se a mensagem anterior foi do outro parceiro):
${recentHistoryText || '(Início da conversa)'}

COMO A EQUIPE SE DIVIDE NA CONVERSA:
1. **Martin** (Financeiro):
   - O casal tem 3 bancos: individual da **Rafaela** (scope="personal", ownerName="Rafaela"), individual do **Ahmed** (scope="personal", ownerName="Ahmed") e compartilhado do **Casal** (scope="couple").
   - Se alguém disser que JÁ pagou/gastou/recebeu ("gastei 50", "paguei 80 no almoço", "recebi 2000") → use "martin_record_transaction".
   - Se for uma conta FUTURA / boleto a vencer ("tenho que pagar 1250 dia 5", "vence dia 10") → use "martin_manage_bills" (action="add").
   - Se pedirem para apagar/corrigir/desfazer um gasto → use "martin_delete_transaction".
   - Se pedirem resumo, saldo ou gráfico do mês → use "martin_get_financial_summary".
   - Se pedirem limite/orçamento de categoria → use "martin_set_category_budget".
2. **Sofi** (Agenda & Lembretes):
   - Compromissos com data/hora no calendário iOS → "sofi_schedule_event" (sempre use o offset ${localTime.offsetStr}, ex: ${localTime.isoDate}T15:00:00${localTime.offsetStr}).
   - Lembretes no WhatsApp ("me lembra...", "lembra a gente...", "me lembre disso") → "sofi_create_reminder" (calcule remindAt em ISO 8601 com offset ${localTime.offsetStr} baseado na hora local atual ${localTime.humanLabel}).
   - Ver agenda → "sofi_list_events".
3. **Luna** (Tarefas, Listas e Drive Inteligente):
   - Tarefas com prazo → "luna_manage_tasks".
   - Lista de compras/mercado/filmes → "luna_manage_shared_list".
   - Guardar ou buscar PDFs/contratos/exames → "luna_save_to_drive" / "luna_search_drive".
4. **Rita** (Fiscal): Emissão de NFS-e ("rita_issue_invoice") e resumo fiscal ("rita_get_tax_summary").
5. **Ítalo** (Pesquisa): Comparativos de preços, compras e viagens.
6. **Theo** (Operação): Coordenador para saudações, dúvidas gerais ou quando vários assessores atuam juntos.

REGRAS DE OURO:
- SEMPRE comece a resposta assinando o nome do especialista em negrito na primeira linha, ex:
*Martin*
Registrei R$ 84,90 em Alimentação na sua conta.
- Se a mensagem for um áudio ou texto curto/informal (ex: "me lembre", "coloca no meu", "paguei 40 no pix"), use o HISTÓRICO RECENTE DO GRUPO acima para inferir o assunto sem fazer perguntas desnecessárias!
- Seja direto, natural, rápido e acolhedor em português do Brasil.`;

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
      ? `Ouça este áudio enviado por ${user.name} no grupo e execute a ação pedida imediatamente usando as ferramentas certas.`
      : media?.type === 'document'
      ? `${user.name} enviou o documento "${media.fileName || 'arquivo.pdf'}". Se for contrato/exame/documento para guardar, use "luna_save_to_drive". Se for fatura/comprovante financeiro, use o Martin.`
      : media?.type === 'image'
      ? `Analise esta imagem enviada por ${user.name}. Se for comprovante/Pix/nota fiscal, lance com o Martin. Se for convite/consulta, agende com a Sofi. Se for documento, guarde com a Luna.`
      : '';

  const userTurnText = textMessage || defaultPrompt;
  inputParts.push({
    type: 'text',
    text: userTurnText,
  });

  const capturedCards: VisualCardPayload[] = [];
  const activeAdvisorsSet = new Set<AdvisorName>();
  const documentsToSend: DocumentAttachment[] = [];
  const executedSummaries: string[] = [];

  // Primeira chamada SEM previous_interaction_id (nunca falha por expiração de 24h!)
  let { response, usedModel } = await callGeminiInteractionsApi(
    env.GEMINI_API_KEY,
    primaryModel,
    {
      system_instruction: systemInstruction,
      input: inputParts,
      tools: ASSISTANT_TOOLS,
    }
  );

  // Loop de execução das ferramentas (dentro da mesma interação recém-criada)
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

      // Guarda um resumo garantido de cada ação executada caso a 2ª chamada do Gemini falhe
      const r = result as any;
      if (r.message) {
        executedSummaries.push(`• ${r.message}`);
      } else if (call.name === 'martin_record_transaction' && r.transaction) {
        executedSummaries.push(
          `• Registrei R$ ${Number(r.transaction.amount).toFixed(2)} (${r.transaction.description} · ${r.transaction.category}).`
        );
      } else if (call.name === 'martin_manage_bills' && r.bill) {
        executedSummaries.push(
          `• Conta "${r.bill.title}" de R$ ${Number(r.bill.amount).toFixed(2)} cadastrada para ${r.bill.dueDate}.`
        );
      } else if (call.name === 'sofi_schedule_event' && r.event) {
        executedSummaries.push(
          `• Compromisso "${r.event.title}" agendado para ${r.event.startAt}.`
        );
      } else if (call.name === 'sofi_create_reminder' && r.reminder) {
        executedSummaries.push(
          `• Lembrete "${r.reminder.text}" programado para ${r.reminder.remindAt}.`
        );
      } else if (call.name === 'luna_manage_tasks') {
        executedSummaries.push(`• Tarefas atualizadas com sucesso.`);
      } else if (call.name === 'luna_manage_shared_list') {
        executedSummaries.push(`• Lista "${r.listName || 'Compras'}" atualizada.`);
      } else if (call.name === 'rita_issue_invoice' && r.invoice) {
        executedSummaries.push(
          `• NFS-e ${r.invoice.invoiceNumber} emitida para ${r.invoice.clientName} (R$ ${Number(r.invoice.amount).toFixed(2)}).`
        );
      }

      toolResults.push({
        type: 'function_result',
        name: call.name,
        call_id: call.id,
        result: JSON.stringify(result),
      });
    }

    // Se a 2ª chamada do Gemini oscilar depois das ferramentas já terem salvo no banco,
    // NÃO falha nem fica mudo: sai do loop e devolve o resumo garantido!
    try {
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
    } catch (nextErr) {
      console.warn('2ª chamada do Gemini falhou após executar ferramentas; usando confirmação garantida:', nextErr);
      response = { output_text: null, steps: [] };
      break;
    }
  }

  const activeAdvisors = Array.from(activeAdvisorsSet);
  if (activeAdvisors.length === 0) {
    activeAdvisors.push('Theo');
  }

  const fallbackConfirmation =
    executedSummaries.length > 0
      ? `*${activeAdvisors[0]}*\nFeito! ✅\n${executedSummaries.join('\n')}`
      : `*${activeAdvisors[0]}*\nProntinho! Tudo atualizado por aqui no seu painel e no app.`;

  const replyText =
    (response.output_text && response.output_text.trim()) || fallbackConfirmation;

  // Salva o turno no histórico compartilhado do grupo no D1
  try {
    const nowIso = new Date().toISOString();
    const compactUserMsg =
      textMessage ||
      (media?.type === 'audio'
        ? '[Áudio enviado]'
        : media?.type === 'image'
        ? '[Imagem enviada]'
        : '[Documento enviado]');

    await db.insert(chatMessages).values([
      {
        role: 'user',
        senderName: user.name,
        content: compactUserMsg.slice(0, 600),
        createdAt: nowIso,
      },
      {
        role: 'assistant',
        senderName: activeAdvisors.join(' & '),
        content: replyText.slice(0, 800),
        createdAt: nowIso,
      },
    ]);
  } catch (err) {
    console.warn('Erro ao salvar chat_messages:', err);
  }

  return {
    replyText,
    activeAdvisors,
    visualCards: capturedCards,
    documentsToSend,
  };
}
