import { drizzle } from 'drizzle-orm/d1';
import { eq, and, gte, lte, or, asc, desc } from 'drizzle-orm';
import {
  users,
  events,
  reminders,
  transactions,
  categoryBudgets,
  bills,
  tasks,
  sharedListItems,
  documents,
  invoices,
} from '../db/schema';
import type { AdvisorName, DocumentAttachment, Env, VisualCardPayload } from '../types';

export interface ToolExecutionContext {
  env: Env;
  user: typeof users.$inferSelect;
  incomingFile?: {
    fileName: string;
    mimeType: string;
    r2Key: string;
    fileSize: number;
    whatsappMediaId?: string;
  };
  onVisualCard: (card: VisualCardPayload) => void;
  onAdvisorActive: (advisor: AdvisorName) => void;
  onDocumentSend: (doc: DocumentAttachment) => void;
}

/**
 * Ferramentas completas dos 6 Assessores de IA:
 * - Martin (Financeiro: Gastos, Resumo, Limites por Categoria, Contas/Boletos)
 * - Sofi (Agenda iOS, Lembretes no WhatsApp)
 * - Luna (Tarefas com prazo/prioridade, Listas compartilhadas e Drive Inteligente de PDFs/Arquivos)
 * - Rita (Fiscal: Emissão de Nota Fiscal NFS-e e Resumo Fiscal Mensal)
 * - Ítalo (Pesquisa: Comparação de preços, viagens e cotações)
 */
export const ASSISTANT_TOOLS = [
  // ======================== MARTIN (FINANCEIRO) ========================
  {
    type: 'function' as const,
    name: 'martin_record_transaction',
    description:
      '[MARTIN - Financeiro] Registra um gasto (expense) ou receita (income), verifica se ultrapassou 80% do orçamento da categoria e gera os Cards Visuais de Gasto + Resumo do Mês.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['expense', 'income'],
          description: '"expense" para gasto/saída, "income" para receita/entrada.',
        },
        amount: {
          type: 'number',
          description: 'Valor em reais (ex: 84.90)',
        },
        description: {
          type: 'string',
          description: 'Descrição curta (ex: Mercado, Almoço, Internet Casa)',
        },
        category: {
          type: 'string',
          enum: ['Casa', 'Alimentação', 'Transporte', 'Lazer', 'Saúde', 'Assinaturas', 'Salário', 'Outros'],
          description: 'Categoria da transação',
        },
        paymentMethod: {
          type: 'string',
          description: 'Forma de pagamento (ex: Pix, Cartão de Crédito, Débito)',
        },
        scope: {
          type: 'string',
          enum: ['personal', 'couple'],
          description: '"personal" para conta individual (Rafaela ou Ahmed), "couple" para conta compartilhada do casal.',
        },
        ownerName: {
          type: 'string',
          enum: ['Rafaela', 'Ahmed'],
          description: 'Opcional: se estiver lançando na conta individual de uma pessoa específica (Rafaela ou Ahmed), informe o nome.',
        },
        occurredAt: {
          type: 'string',
          description: 'Data da transação no formato YYYY-MM-DD',
        },
      },
      required: ['type', 'amount', 'description', 'category', 'scope'],
    },
  },
  {
    type: 'function' as const,
    name: 'martin_get_financial_summary',
    description:
      '[MARTIN - Financeiro] Calcula o resumo financeiro do mês (entradas, saídas, saldo, contas a vencer, limites e gastos por categoria) e gera o Card Visual com gráfico Donut. Pode filtrar por conta individual da Rafaela, do Ahmed, do Casal ou tudo consolidado.',
    parameters: {
      type: 'object',
      properties: {
        yearMonth: {
          type: 'string',
          description: 'Mês e ano no formato YYYY-MM (ex: 2026-12)',
        },
        scope: {
          type: 'string',
          enum: ['all', 'personal', 'couple'],
          description: '"personal" para conta individual de uma pessoa (passe ownerName), "couple" para conta do casal, "all" para consolidado geral.',
        },
        ownerName: {
          type: 'string',
          enum: ['Rafaela', 'Ahmed'],
          description: 'Obrigatório quando scope="personal" e o usuário pedir o banco da Rafaela ou do Ahmed.',
        },
      },
      required: ['yearMonth'],
    },
  },
  {
    type: 'function' as const,
    name: 'martin_set_category_budget',
    description:
      '[MARTIN - Financeiro] Define ou atualiza um teto/limite de orçamento mensal para uma categoria (ex: R$ 1.200 em Alimentação) para o Martin avisar quando atingir 80%.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['Casa', 'Alimentação', 'Transporte', 'Lazer', 'Saúde', 'Assinaturas', 'Outros'],
        },
        monthlyLimit: {
          type: 'number',
          description: 'Limite mensal em reais',
        },
      },
      required: ['category', 'monthlyLimit'],
    },
  },
  {
    type: 'function' as const,
    name: 'martin_manage_bills',
    description:
      '[MARTIN - Financeiro] Cadastra (add), lista (list), marca como paga (pay), EDITA/MOVE de conta (update) ou EXCLUI/REMOVE (delete) uma conta/fatura com vencimento (ex: Conta de Luz, Celular, Moto), podendo ser individual (Rafaela ou Ahmed) ou do casal.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'list', 'pay', 'update', 'delete'],
        },
        title: {
          type: 'string',
          description: 'Nome da conta ou fatura atual (ou nova, se action=add)',
        },
        newTitle: {
          type: 'string',
          description: 'Novo nome da conta (opcional, usado apenas quando action=update)',
        },
        amount: {
          type: 'number',
          description: 'Valor da conta em reais',
        },
        dueDate: {
          type: 'string',
          description: 'Data de vencimento YYYY-MM-DD',
        },
        category: {
          type: 'string',
          description: 'Categoria da conta',
        },
        scope: {
          type: 'string',
          enum: ['personal', 'couple'],
          description: '"personal" para conta individual (banco da Rafaela ou do Ahmed), "couple" para conta compartilhada do casal.',
        },
        ownerName: {
          type: 'string',
          enum: ['Rafaela', 'Ahmed'],
          description: 'Opcional: dono da conta individual (Rafaela ou Ahmed). Se omitido, usa quem mandou a mensagem.',
        },
      },
      required: ['action'],
    },
  },
  {
    type: 'function' as const,
    name: 'martin_update_transaction',
    description:
      '[MARTIN - Financeiro] Edita ou corrige um gasto/entrada já registrado (valor, descrição, categoria, forma de pagamento ou transferir entre Rafaela, Ahmed e Casal).',
    parameters: {
      type: 'object',
      properties: {
        descriptionHint: {
          type: 'string',
          description: 'Descrição do gasto a encontrar (se omitido, edita o último gasto registrado)',
        },
        newDescription: { type: 'string' },
        amount: { type: 'number' },
        category: { type: 'string' },
        paymentMethod: { type: 'string' },
        scope: { type: 'string', enum: ['personal', 'couple'] },
        ownerName: { type: 'string', enum: ['Rafaela', 'Ahmed'] },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'martin_delete_transaction',
    description:
      '[MARTIN - Financeiro] Apaga ou remove um gasto/entrada lançado errado (use quando o usuário pedir para apagar o último gasto, desfazer ou corrigir um lançamento).',
    parameters: {
      type: 'object',
      properties: {
        transactionId: {
          type: 'number',
          description: 'ID da transação, se souber. Se omitido, busca pela descrição ou apaga a última transação registrada.',
        },
        descriptionHint: {
          type: 'string',
          description: 'Palavra-chave da descrição do gasto a apagar (ex: mercado, almoço)',
        },
      },
    },
  },

  // ======================== SOFI (AGENDA & LEMBRETES) ========================
  {
    type: 'function' as const,
    name: 'sofi_schedule_event',
    description:
      '[SOFI - Agenda] Agenda um compromisso no calendário (sincronizado com o Apple Calendar do iPhone) e gera o Card Visual da Agenda da Sofi.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Título do compromisso (ex: Dentista, Reunião, Jantar do Casal)',
        },
        startAt: {
          type: 'string',
          description: 'Data e hora de início ISO 8601 (ex: 2026-12-01T15:00:00-03:00)',
        },
        endAt: {
          type: 'string',
          description: 'Data e hora de término ISO 8601 (padrão +1h)',
        },
        scope: {
          type: 'string',
          enum: ['personal', 'couple'],
          description: '"personal" para individual, "couple" para aparecer no iPhone dos dois.',
        },
        location: {
          type: 'string',
          description: 'Local ou link da reunião',
        },
        createReminderBeforeMinutes: {
          type: 'number',
          description: 'Se o usuário pedir para lembrar antes (ex: 60 para 1 hora antes), informe os minutos.',
        },
      },
      required: ['title', 'startAt', 'endAt', 'scope'],
    },
  },
  {
    type: 'function' as const,
    name: 'sofi_list_events',
    description: '[SOFI - Agenda] Lista os compromissos da agenda em um período de datas e gera o Card Visual da Agenda.',
    parameters: {
      type: 'object',
      properties: {
        startDate: { type: 'string', description: 'Início ISO 8601' },
        endDate: { type: 'string', description: 'Fim ISO 8601' },
      },
      required: ['startDate', 'endDate'],
    },
  },
  {
    type: 'function' as const,
    name: 'sofi_create_reminder',
    description:
      '[SOFI - Agenda] Programa um lembrete ativo que a Sofi enviará no WhatsApp no horário exato (para a própria pessoa, para o namorado(a) ou para o casal).',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Texto do lembrete' },
        remindAt: { type: 'string', description: 'Data e hora do disparo ISO 8601' },
        targetScope: {
          type: 'string',
          enum: ['self', 'partner', 'couple'],
        },
        recurrence: {
          type: 'string',
          enum: ['none', 'daily', 'weekly', 'monthly'],
        },
      },
      required: ['text', 'remindAt', 'targetScope'],
    },
  },
  {
    type: 'function' as const,
    name: 'sofi_manage_reminders',
    description:
      '[SOFI - Agenda] Lista (list) ou EXCLUI/CANCELA (delete) lembretes programados no WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'delete'] },
        textHint: { type: 'string', description: 'Palavra-chave do lembrete a excluir (quando action=delete)' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function' as const,
    name: 'sofi_delete_event',
    description: '[SOFI - Agenda] Cancela/remove um compromisso da agenda iOS pelo título.',
    parameters: {
      type: 'object',
      properties: {
        titleHint: { type: 'string', description: 'Título ou palavra-chave do compromisso a remover' },
      },
      required: ['titleHint'],
    },
  },

  // ======================== LUNA (TAREFAS, LISTAS & DRIVE INTELIGENTE) ========================
  {
    type: 'function' as const,
    name: 'luna_manage_tasks',
    description:
      '[LUNA - Tarefas] Cria, lista ou conclui tarefas com prazos, prioridades e projetos, gerando o Card Visual de Tarefas da Luna.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'list', 'complete'],
        },
        title: {
          type: 'string',
          description: 'Título da tarefa ou pendência',
        },
        project: {
          type: 'string',
          description: 'Projeto ou área (ex: Casa, Trabalho, Viagem)',
        },
        priority: {
          type: 'string',
          enum: ['low', 'normal', 'high'],
        },
        dueDate: {
          type: 'string',
          description: 'Prazo YYYY-MM-DD',
        },
        scope: {
          type: 'string',
          enum: ['personal', 'couple'],
        },
      },
      required: ['action'],
    },
  },
  {
    type: 'function' as const,
    name: 'luna_manage_shared_list',
    description:
      '[LUNA - Listas] Adiciona, lista ou conclui itens nas listas compartilhadas do casal (Compras, Mercado, Filmes, Farmácia).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'list', 'complete'] },
        listName: { type: 'string', description: 'Nome da lista (ex: Compras)' },
        itemText: { type: 'string', description: 'Item da lista' },
      },
      required: ['action', 'listName'],
    },
  },
  {
    type: 'function' as const,
    name: 'luna_save_to_drive',
    description:
      '[LUNA - Drive Inteligente] Salva e indexa um documento, PDF, contrato, exame ou imagem no Drive Inteligente do casal para resgate futuro por assunto.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Título claro do documento (ex: Contrato do Apartamento, Exame de Sangue, Garantia Geladeira)',
        },
        category: {
          type: 'string',
          enum: ['Contratos', 'Moradia', 'Saúde', 'Fiscal & Notas', 'Viagem', 'Documentos Pessoais', 'Outros'],
        },
        summary: {
          type: 'string',
          description: 'Resumo detalhado do conteúdo do documento (valores, datas, cláusulas ou informações úteis)',
        },
        tags: {
          type: 'string',
          description: 'Palavras-chave separadas por vírgula para busca semântica (ex: contrato, aluguel, apartamento, imobiliária)',
        },
        scope: {
          type: 'string',
          enum: ['personal', 'couple'],
        },
      },
      required: ['title', 'category', 'summary', 'tags'],
    },
  },
  {
    type: 'function' as const,
    name: 'luna_search_drive',
    description:
      '[LUNA - Drive Inteligente] Busca documentos, PDFs ou contratos guardados no Drive Inteligente pelo assunto ou palavra-chave e envia o arquivo de volta no WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Assunto ou termo buscado (ex: contrato apartamento, exame, passaporte)',
        },
      },
      required: ['query'],
    },
  },

  // ======================== RITA (FISCAL & NFS-e) ========================
  {
    type: 'function' as const,
    name: 'rita_issue_invoice',
    description:
      '[RITA - Fiscal] Emite e registra uma Nota Fiscal de Serviço (NFS-e), calcula impostos estimados e gera o Card Visual da NFS-e no WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        clientName: {
          type: 'string',
          description: 'Nome ou Razão Social do cliente',
        },
        clientDocument: {
          type: 'string',
          description: 'CNPJ ou CPF do cliente (opcional)',
        },
        clientEmail: {
          type: 'string',
          description: 'E-mail do cliente para envio automático (opcional)',
        },
        serviceDescription: {
          type: 'string',
          description: 'Descrição do serviço prestado',
        },
        amount: {
          type: 'number',
          description: 'Valor bruto da Nota Fiscal em reais',
        },
        taxRatePct: {
          type: 'number',
          description: 'Alíquota de imposto estimada em % (padrão 6.0)',
        },
      },
      required: ['clientName', 'serviceDescription', 'amount'],
    },
  },
  {
    type: 'function' as const,
    name: 'rita_get_tax_summary',
    description:
      '[RITA - Fiscal] Consulta o resumo fiscal mensal (total faturado em NFS-e, quantidade de notas e impostos estimados no mês).',
    parameters: {
      type: 'object',
      properties: {
        yearMonth: {
          type: 'string',
          description: 'Mês e ano YYYY-MM (ex: 2026-11)',
        },
      },
      required: ['yearMonth'],
    },
  },
];

/**
 * Resolve o userId alvo quando o usuário menciona explicitamente "Rafaela" ou "Ahmed"
 */
async function resolveOwnerUser(
  db: ReturnType<typeof drizzle>,
  defaultUser: typeof users.$inferSelect,
  ownerName?: unknown
): Promise<typeof users.$inferSelect> {
  if (!ownerName) return defaultUser;
  const target = String(ownerName).trim().toLowerCase();
  const all = await db.select().from(users);
  const found = all.find((u) => u.name.toLowerCase().includes(target));
  return found || defaultUser;
}

/**
 * Executa a ferramenta acionada pelo especialista correspondente
 */
export async function executeToolCall(
  ctx: ToolExecutionContext,
  toolName: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const db = drizzle(ctx.env.DB);
  const { user } = ctx;
  const nowIso = new Date().toISOString();

  switch (toolName) {
    // ======================== MARTIN ========================
    case 'martin_record_transaction': {
      ctx.onAdvisorActive('Martin');
      const targetUser = await resolveOwnerUser(db, user, args.ownerName);
      const type = String(args.type || 'expense');
      const amount = Number(args.amount || 0);
      const description = String(args.description || 'Lançamento');
      const category = String(args.category || 'Outros');
      const paymentMethod = String(args.paymentMethod || 'Débito');
      const scope = String(args.scope || 'personal');
      const occurredAt = String(args.occurredAt || nowIso.slice(0, 10));

      const inserted = await db
        .insert(transactions)
        .values({
          userId: targetUser.id,
          type,
          amount,
          description,
          category,
          paymentMethod,
          scope,
          occurredAt,
          createdAt: nowIso,
        })
        .returning();

      // 1. Card de comprovante individual ("Gasto registrado")
      ctx.onVisualCard({
        type: 'receipt',
        advisor: 'Martin',
        data: {
          type,
          amount,
          description,
          category,
          paymentMethod,
          scope,
          occurredAt,
          userName: targetUser.name,
        },
      });

      // 2. Resumo do mês + verificação de alerta de 80% do orçamento da categoria
      const yearMonth = occurredAt.slice(0, 7);
      const monthTx = await db
        .select()
        .from(transactions)
        .where(
          and(
            gte(transactions.occurredAt, `${yearMonth}-01`),
            lte(transactions.occurredAt, `${yearMonth}-31`),
            or(eq(transactions.userId, user.id), eq(transactions.scope, 'couple'))
          )
        );

      let totalIncome = 0;
      let totalExpense = 0;
      const byCategory: Record<string, number> = {};

      for (const tx of monthTx) {
        if (tx.type === 'income') {
          totalIncome += tx.amount;
        } else {
          totalExpense += tx.amount;
          byCategory[tx.category] = (byCategory[tx.category] || 0) + tx.amount;
        }
      }

      // Verifica se existe orçamento configurado para essa categoria
      const budgets = await db
        .select()
        .from(categoryBudgets)
        .where(eq(categoryBudgets.category, category));

      let budgetAlert: string | null = null;
      if (budgets[0] && type === 'expense') {
        const catTotal = byCategory[category] || 0;
        const pct = Math.round((catTotal / budgets[0].monthlyLimit) * 100);
        if (pct >= 80) {
          budgetAlert = `Alerta do Martin: Com esse lançamento, a categoria ${category} atingiu ${pct}% do orçamento mensal (R$ ${catTotal.toFixed(2)} de R$ ${budgets[0].monthlyLimit.toFixed(2)}).`;
        }
      }

      ctx.onVisualCard({
        type: 'monthly_summary',
        advisor: 'Martin',
        data: {
          yearMonth,
          totalIncome,
          totalExpense,
          balance: totalIncome - totalExpense,
          byCategory,
          latestTransaction: {
            type,
            amount,
            description,
            category,
          },
          budgetAlert,
          scope,
        },
      });

      return {
        status: 'success',
        advisor: 'Martin',
        transaction: inserted[0],
        monthBalance: totalIncome - totalExpense,
        totalIncome,
        totalExpense,
        budgetAlert,
      };
    }

    case 'martin_get_financial_summary': {
      ctx.onAdvisorActive('Martin');
      const yearMonth = String(args.yearMonth || nowIso.slice(0, 7));
      const scope = String(args.scope || (args.ownerName ? 'personal' : 'all'));
      const targetUser = await resolveOwnerUser(db, user, args.ownerName);

      const allTx = await db
        .select()
        .from(transactions)
        .where(
          and(
            gte(transactions.occurredAt, `${yearMonth}-01`),
            lte(transactions.occurredAt, `${yearMonth}-31`)
          )
        );

      const filteredTx = allTx.filter((tx) => {
        if (scope === 'personal') return tx.scope === 'personal' && tx.userId === targetUser.id;
        if (scope === 'couple') return tx.scope === 'couple';
        return true; // 'all' inclui Rafaela + Ahmed + Casal
      });

      const allPendingBills = await db
        .select()
        .from(bills)
        .where(eq(bills.status, 'pending'))
        .orderBy(asc(bills.dueDate));

      const filteredBills = allPendingBills.filter((b) => {
        if (scope === 'personal') return b.scope === 'personal' && b.userId === targetUser.id;
        if (scope === 'couple') return b.scope === 'couple';
        return true;
      });

      let totalIncome = 0;
      let totalExpense = 0;
      const byCategory: Record<string, number> = {};

      for (const tx of filteredTx) {
        if (tx.type === 'income') {
          totalIncome += tx.amount;
        } else {
          totalExpense += tx.amount;
          byCategory[tx.category] = (byCategory[tx.category] || 0) + tx.amount;
        }
      }

      const allBudgets = await db.select().from(categoryBudgets);
      const alerts: string[] = [];
      for (const b of allBudgets) {
        const spent = byCategory[b.category] || 0;
        const pct = Math.round((spent / b.monthlyLimit) * 100);
        if (pct >= 80) {
          alerts.push(`${b.category}: ${pct}% do limite (R$ ${spent.toFixed(2)} / R$ ${b.monthlyLimit.toFixed(2)})`);
        }
      }

      ctx.onVisualCard({
        type: 'monthly_summary',
        advisor: 'Martin',
        data: {
          yearMonth,
          totalIncome,
          totalExpense,
          balance: totalIncome - totalExpense,
          byCategory,
          scope,
        },
      });

      return {
        status: 'success',
        advisor: 'Martin',
        accountOwner: scope === 'personal' ? targetUser.name : scope === 'couple' ? 'Casal' : 'Consolidado (Rafaela + Ahmed + Casal)',
        yearMonth,
        totalIncome,
        totalExpense,
        balance: totalIncome - totalExpense,
        byCategory,
        pendingBills: filteredBills,
        budgetAlerts: alerts,
      };
    }

    case 'martin_set_category_budget': {
      ctx.onAdvisorActive('Martin');
      const category = String(args.category);
      const monthlyLimit = Number(args.monthlyLimit);

      const existing = await db
        .select()
        .from(categoryBudgets)
        .where(eq(categoryBudgets.category, category));

      if (existing[0]) {
        await db
          .update(categoryBudgets)
          .set({ monthlyLimit, updatedAt: nowIso })
          .where(eq(categoryBudgets.id, existing[0].id));
      } else {
        await db.insert(categoryBudgets).values({
          category,
          monthlyLimit,
          scope: 'couple',
          updatedAt: nowIso,
        });
      }

      return {
        status: 'success',
        advisor: 'Martin',
        message: `Teto mensal da categoria ${category} configurado para R$ ${monthlyLimit.toFixed(2)}. Avisarei quando atingir 80%.`,
      };
    }

    case 'martin_manage_bills': {
      ctx.onAdvisorActive('Martin');
      const action = String(args.action || 'list');

      if (action === 'add') {
        const targetUser = await resolveOwnerUser(db, user, args.ownerName);
        const title = String(args.title || 'Conta');
        const amount = Number(args.amount || 0);
        const dueDate = String(args.dueDate || nowIso.slice(0, 10));
        const category = String(args.category || 'Casa');
        const scope = String(args.scope || 'personal');

        const inserted = await db
          .insert(bills)
          .values({
            userId: targetUser.id,
            scope,
            title,
            amount,
            category,
            dueDate,
            status: 'pending',
            createdAt: nowIso,
          })
          .returning();

        return {
          status: 'success',
          advisor: 'Martin',
          owner: scope === 'couple' ? 'Casal' : targetUser.name,
          bill: inserted[0],
        };
      }

      if (action === 'update' && args.title) {
        const searchTitle = String(args.title).trim().toLowerCase();
        const allBills = await db.select().from(bills);
        const match = allBills.find((b) => b.title.toLowerCase().includes(searchTitle));
        if (!match) {
          return {
            status: 'not_found',
            advisor: 'Martin',
            message: `Não encontrei a conta "${args.title}" para alterar.`,
          };
        }

        const updates: Record<string, unknown> = {};
        if (args.newTitle) updates.title = String(args.newTitle);
        if (args.amount !== undefined) updates.amount = Number(args.amount);
        if (args.dueDate) updates.dueDate = String(args.dueDate);
        if (args.category) updates.category = String(args.category);
        if (args.scope) updates.scope = String(args.scope);
        if (args.ownerName) {
          const targetUser = await resolveOwnerUser(db, user, args.ownerName);
          updates.userId = targetUser.id;
        }

        await db.update(bills).set(updates).where(eq(bills.id, match.id));
        return {
          status: 'success',
          advisor: 'Martin',
          message: `Conta "${match.title}" atualizada com sucesso!`,
        };
      }

      if (action === 'delete' && args.title) {
        const searchTitle = String(args.title).trim().toLowerCase();
        const targetUser = args.ownerName
          ? await resolveOwnerUser(db, user, args.ownerName)
          : null;

        const allBills = await db.select().from(bills);
        const matches = allBills.filter((b) => {
          const titleOk = b.title.toLowerCase().includes(searchTitle);
          const ownerOk = targetUser ? b.userId === targetUser.id : true;
          return titleOk && ownerOk;
        });

        for (const m of matches) {
          await db.delete(bills).where(eq(bills.id, m.id));
        }

        return {
          status: matches.length > 0 ? 'success' : 'not_found',
          advisor: 'Martin',
          deletedCount: matches.length,
          message:
            matches.length > 0
              ? `Removi ${matches.length} conta(s) com "${args.title}" da lista de contas a vencer.`
              : `Não encontrei nenhuma conta chamada "${args.title}" para remover.`,
        };
      }

      if (action === 'pay' && args.title) {
        const searchTitle = String(args.title).toLowerCase();
        const pending = await db
          .select()
          .from(bills)
          .where(eq(bills.status, 'pending'));

        const match = pending.find((b) => b.title.toLowerCase().includes(searchTitle));
        if (match) {
          await db
            .update(bills)
            .set({ status: 'paid' })
            .where(eq(bills.id, match.id));
          return {
            status: 'success',
            advisor: 'Martin',
            message: `Conta "${match.title}" marcada como paga!`,
          };
        }
      }

      const pendingBills = await db
        .select()
        .from(bills)
        .where(eq(bills.status, 'pending'))
        .orderBy(asc(bills.dueDate));

      return {
        status: 'success',
        advisor: 'Martin',
        pendingBills,
      };
    }

    case 'martin_update_transaction': {
      ctx.onAdvisorActive('Martin');
      const hint = args.descriptionHint ? String(args.descriptionHint).toLowerCase() : '';
      const recent = await db.select().from(transactions).orderBy(desc(transactions.id));
      const target = hint
        ? recent.find((t) => `${t.description} ${t.category}`.toLowerCase().includes(hint))
        : recent[0];

      if (!target) {
        return {
          status: 'not_found',
          advisor: 'Martin',
          message: 'Não encontrei esse lançamento para editar.',
        };
      }

      const updates: Record<string, unknown> = {};
      if (args.newDescription) updates.description = String(args.newDescription);
      if (args.amount !== undefined) updates.amount = Number(args.amount);
      if (args.category) updates.category = String(args.category);
      if (args.paymentMethod) updates.paymentMethod = String(args.paymentMethod);
      if (args.scope) updates.scope = String(args.scope);
      if (args.ownerName) {
        const targetUser = await resolveOwnerUser(db, user, args.ownerName);
        updates.userId = targetUser.id;
      }

      await db.update(transactions).set(updates).where(eq(transactions.id, target.id));
      return {
        status: 'success',
        advisor: 'Martin',
        message: `Lançamento "${target.description}" atualizado com sucesso!`,
      };
    }

    case 'martin_delete_transaction': {
      ctx.onAdvisorActive('Martin');
      const txId = args.transactionId ? Number(args.transactionId) : null;
      const hint = args.descriptionHint ? String(args.descriptionHint).toLowerCase() : '';

      const recent = await db
        .select()
        .from(transactions)
        .orderBy(desc(transactions.id));

      let target = txId ? recent.find((t) => t.id === txId) : undefined;
      if (!target && hint) {
        target = recent.find((t) =>
          `${t.description} ${t.category}`.toLowerCase().includes(hint)
        );
      }
      if (!target) {
        target = recent[0];
      }

      if (!target) {
        return {
          status: 'not_found',
          advisor: 'Martin',
          message: 'Não encontrei nenhum lançamento para apagar.',
        };
      }

      await db.delete(transactions).where(eq(transactions.id, target.id));
      return {
        status: 'success',
        advisor: 'Martin',
        deleted: target,
        message: `Lançamento "${target.description}" (R$ ${target.amount.toFixed(2)}) apagado com sucesso.`,
      };
    }

    // ======================== SOFI ========================
    case 'sofi_schedule_event': {
      ctx.onAdvisorActive('Sofi');
      const title = String(args.title || 'Compromisso');
      const startAt = String(args.startAt);
      const endAt = String(args.endAt || startAt);
      const scope = String(args.scope || 'personal');
      const location = args.location ? String(args.location) : null;

      const inserted = await db
        .insert(events)
        .values({
          userId: user.id,
          scope,
          title,
          startAt,
          endAt,
          location,
          createdAt: nowIso,
        })
        .returning();

      let autoReminderCreated = false;
      if (args.createReminderBeforeMinutes) {
        const mins = Number(args.createReminderBeforeMinutes);
        const remDate = new Date(new Date(startAt).getTime() - mins * 60 * 1000);
        await db.insert(reminders).values({
          userId: user.id,
          targetScope: scope === 'couple' ? 'couple' : 'self',
          text: `${title} às ${startAt.slice(11, 16)}`,
          remindAt: remDate.toISOString(),
          recurrence: 'none',
          status: 'pending',
          createdAt: nowIso,
        });
        autoReminderCreated = true;
      }

      // Busca os próximos compromissos do dia para exibir no Card Visual da Sofi
      const dayPrefix = startAt.slice(0, 10);
      const dayEvents = await db
        .select()
        .from(events)
        .where(
          and(
            gte(events.startAt, `${dayPrefix}T00:00:00`),
            lte(events.startAt, `${dayPrefix}T23:59:59`),
            or(eq(events.userId, user.id), eq(events.scope, 'couple'))
          )
        )
        .orderBy(asc(events.startAt));

      ctx.onVisualCard({
        type: 'agenda_event',
        advisor: 'Sofi',
        data: {
          newEvent: inserted[0],
          dayEvents,
          autoReminderCreated,
        },
      });

      return {
        status: 'success',
        advisor: 'Sofi',
        event: inserted[0],
        autoReminderCreated,
      };
    }

    case 'sofi_list_events': {
      ctx.onAdvisorActive('Sofi');
      const startDate = String(args.startDate);
      const endDate = String(args.endDate);

      const found = await db
        .select()
        .from(events)
        .where(
          and(
            gte(events.startAt, startDate),
            lte(events.startAt, endDate),
            or(eq(events.userId, user.id), eq(events.scope, 'couple'))
          )
        )
        .orderBy(asc(events.startAt));

      if (found.length > 0) {
        ctx.onVisualCard({
          type: 'agenda_event',
          advisor: 'Sofi',
          data: {
            newEvent: found[0],
            dayEvents: found,
            autoReminderCreated: false,
          },
        });
      }

      return {
        status: 'success',
        advisor: 'Sofi',
        count: found.length,
        events: found,
      };
    }

    case 'sofi_create_reminder': {
      ctx.onAdvisorActive('Sofi');
      const text = String(args.text);
      const remindAt = String(args.remindAt);
      const targetScope = String(args.targetScope || 'self');
      const recurrence = String(args.recurrence || 'none');

      const inserted = await db
        .insert(reminders)
        .values({
          userId: user.id,
          text,
          remindAt,
          targetScope,
          recurrence,
          status: 'pending',
          createdAt: nowIso,
        })
        .returning();

      return {
        status: 'success',
        advisor: 'Sofi',
        reminder: inserted[0],
      };
    }

    case 'sofi_manage_reminders': {
      ctx.onAdvisorActive('Sofi');
      const action = String(args.action || 'list');
      if (action === 'delete' && args.textHint) {
        const hint = String(args.textHint).toLowerCase();
        const allRem = await db.select().from(reminders);
        const matches = allRem.filter((r) => r.text.toLowerCase().includes(hint));
        for (const m of matches) {
          await db.delete(reminders).where(eq(reminders.id, m.id));
        }
        return {
          status: matches.length > 0 ? 'success' : 'not_found',
          advisor: 'Sofi',
          message:
            matches.length > 0
              ? `Removi ${matches.length} lembrete(s) com "${args.textHint}".`
              : `Não encontrei lembrete com "${args.textHint}".`,
        };
      }

      const pendingRem = await db
        .select()
        .from(reminders)
        .where(eq(reminders.status, 'pending'))
        .orderBy(asc(reminders.remindAt));

      return {
        status: 'success',
        advisor: 'Sofi',
        reminders: pendingRem,
      };
    }

    case 'sofi_delete_event': {
      ctx.onAdvisorActive('Sofi');
      const hint = String(args.titleHint || '').toLowerCase();
      const allEv = await db.select().from(events);
      const matches = allEv.filter((e) => e.title.toLowerCase().includes(hint));
      for (const m of matches) {
        await db.delete(events).where(eq(events.id, m.id));
      }
      return {
        status: matches.length > 0 ? 'success' : 'not_found',
        advisor: 'Sofi',
        message:
          matches.length > 0
            ? `Removi ${matches.length} compromisso(s) "${args.titleHint}" da agenda.`
            : `Não encontrei compromisso "${args.titleHint}" na agenda.`,
      };
    }

    // ======================== LUNA ========================
    case 'luna_manage_tasks': {
      ctx.onAdvisorActive('Luna');
      const action = String(args.action || 'list');

      if (action === 'add' && args.title) {
        const title = String(args.title);
        const project = String(args.project || 'Rotina');
        const priority = String(args.priority || 'normal');
        const dueDate = args.dueDate ? String(args.dueDate) : nowIso.slice(0, 10);
        const scope = String(args.scope || 'couple');

        await db.insert(tasks).values({
          userId: user.id,
          scope,
          title,
          project,
          priority,
          dueDate,
          done: false,
          createdAt: nowIso,
        });
      } else if (action === 'complete' && args.title) {
        const search = String(args.title).toLowerCase();
        const pending = await db.select().from(tasks).where(eq(tasks.done, false));
        const match = pending.find((t) => t.title.toLowerCase().includes(search));
        if (match) {
          await db.update(tasks).set({ done: true }).where(eq(tasks.id, match.id));
        }
      }

      const pendingTasks = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.done, false),
            or(eq(tasks.userId, user.id), eq(tasks.scope, 'couple'))
          )
        )
        .orderBy(asc(tasks.dueDate));

      ctx.onVisualCard({
        type: 'tasks_overview',
        advisor: 'Luna',
        data: {
          tasks: pendingTasks,
          latestTitle: args.title ? String(args.title) : undefined,
        },
      });

      return {
        status: 'success',
        advisor: 'Luna',
        pendingTasks,
      };
    }

    case 'luna_manage_shared_list': {
      ctx.onAdvisorActive('Luna');
      const action = String(args.action || 'list');
      const listName = String(args.listName || 'Compras');
      const itemText = args.itemText ? String(args.itemText) : '';

      if (action === 'add' && itemText) {
        await db.insert(sharedListItems).values({
          listName,
          itemText,
          addedByUserId: user.id,
          done: false,
          createdAt: nowIso,
        });
      } else if (action === 'complete' && itemText) {
        const items = await db
          .select()
          .from(sharedListItems)
          .where(and(eq(sharedListItems.listName, listName), eq(sharedListItems.done, false)));
        const match = items.find((i) => i.itemText.toLowerCase().includes(itemText.toLowerCase()));
        if (match) {
          await db
            .update(sharedListItems)
            .set({ done: true })
            .where(eq(sharedListItems.id, match.id));
        }
      }

      const pendingItems = await db
        .select()
        .from(sharedListItems)
        .where(and(eq(sharedListItems.listName, listName), eq(sharedListItems.done, false)));

      return {
        status: 'success',
        advisor: 'Luna',
        listName,
        pendingItems,
      };
    }

    case 'luna_save_to_drive': {
      ctx.onAdvisorActive('Luna');
      const title = String(args.title || 'Documento');
      const category = String(args.category || 'Contratos');
      const summary = String(args.summary || '');
      const tags = String(args.tags || '');
      const scope = String(args.scope || 'couple');

      const fileMeta = ctx.incomingFile || {
        fileName: `${title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.pdf`,
        mimeType: 'application/pdf',
        r2Key: `notes/${Date.now()}-${ crypto.randomUUID().slice(0, 8) }.txt`,
        fileSize: summary.length,
      };

      // Se não veio arquivo físico mas a pessoa pediu para arquivar uma informação/nota no Drive, salvamos no R2
      if (!ctx.incomingFile && ctx.env.DRIVE_BUCKET) {
        await ctx.env.DRIVE_BUCKET.put(
          fileMeta.r2Key,
          `TÍTULO: ${title}\nCATEGORIA: ${category}\nTAGS: ${tags}\n\nCONTEÚDO:\n${summary}`
        );
      }

      const inserted = await db
        .insert(documents)
        .values({
          userId: user.id,
          scope,
          title,
          category,
          summary,
          tags,
          fileName: fileMeta.fileName,
          mimeType: fileMeta.mimeType,
          r2Key: fileMeta.r2Key,
          whatsappMediaId: fileMeta.whatsappMediaId || null,
          fileSize: fileMeta.fileSize,
          createdAt: nowIso,
        })
        .returning();

      return {
        status: 'success',
        advisor: 'Luna',
        message: `Documento "${title}" arquivado e indexado no Drive Inteligente do casal.`,
        document: inserted[0],
      };
    }

    case 'luna_search_drive': {
      ctx.onAdvisorActive('Luna');
      const query = String(args.query || '').toLowerCase();
      const allDocs = await db
        .select()
        .from(documents)
        .where(or(eq(documents.userId, user.id), eq(documents.scope, 'couple')))
        .orderBy(desc(documents.createdAt));

      const terms = query.split(/\s+/).filter((t) => t.length > 2);
      const matched = allDocs.filter((doc) => {
        const haystack = `${doc.title} ${doc.category} ${doc.tags} ${doc.summary} ${doc.fileName}`.toLowerCase();
        return terms.length === 0 || terms.some((term) => haystack.includes(term));
      });

      if (matched[0]) {
        ctx.onDocumentSend({
          id: matched[0].id,
          title: matched[0].title,
          fileName: matched[0].fileName,
          mimeType: matched[0].mimeType,
          r2Key: matched[0].r2Key,
          summary: matched[0].summary,
        });
      }

      return {
        status: 'success',
        advisor: 'Luna',
        foundCount: matched.length,
        documents: matched.slice(0, 5),
      };
    }

    // ======================== RITA ========================
    case 'rita_issue_invoice': {
      ctx.onAdvisorActive('Rita');
      const clientName = String(args.clientName);
      const clientDocument = args.clientDocument ? String(args.clientDocument) : null;
      const clientEmail = args.clientEmail ? String(args.clientEmail) : null;
      const serviceDescription = String(args.serviceDescription);
      const amount = Number(args.amount || 0);
      const taxRatePct = Number(args.taxRatePct ?? 6.0);
      const taxAmount = Number(((amount * taxRatePct) / 100).toFixed(2));
      const issuedAt = nowIso.slice(0, 10);

      const countRes = await db.select().from(invoices);
      const nextNum = String(countRes.length + 1).padStart(4, '0');
      const invoiceNumber = `NFSE-${issuedAt.slice(0, 4)}-${nextNum}`;

      const inserted = await db
        .insert(invoices)
        .values({
          userId: user.id,
          invoiceNumber,
          clientName,
          clientDocument,
          clientEmail,
          serviceDescription,
          amount,
          taxRatePct,
          taxAmount,
          status: 'issued',
          issuedAt,
          createdAt: nowIso,
        })
        .returning();

      ctx.onVisualCard({
        type: 'invoice_nfse',
        advisor: 'Rita',
        data: {
          invoice: inserted[0],
        },
      });

      return {
        status: 'success',
        advisor: 'Rita',
        invoice: inserted[0],
      };
    }

    case 'rita_get_tax_summary': {
      ctx.onAdvisorActive('Rita');
      const yearMonth = String(args.yearMonth || nowIso.slice(0, 7));
      const monthInvoices = await db
        .select()
        .from(invoices)
        .where(
          and(
            gte(invoices.issuedAt, `${yearMonth}-01`),
            lte(invoices.issuedAt, `${yearMonth}-31`)
          )
        );

      const totalBilled = monthInvoices.reduce((acc, i) => acc + i.amount, 0);
      const totalTaxes = monthInvoices.reduce((acc, i) => acc + i.taxAmount, 0);

      return {
        status: 'success',
        advisor: 'Rita',
        yearMonth,
        invoicesCount: monthInvoices.length,
        totalBilled,
        totalTaxes,
        invoices: monthInvoices,
      };
    }

    default:
      return { status: 'error', message: `Ferramenta desconhecida: ${toolName}` };
  }
}
