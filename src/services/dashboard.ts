import { drizzle } from 'drizzle-orm/d1';
import { asc, desc, eq } from 'drizzle-orm';
import {
  bills,
  categoryBudgets,
  documents,
  events,
  invoices,
  reminders,
  sharedListItems,
  tasks,
  transactions,
  users,
} from '../db/schema';
import type { Env } from '../types';

/**
 * Retorna todos os dados consolidados do casal para o Painel Web / App PWA iOS
 */
export async function getDashboardData(env: Env) {
  const db = drizzle(env.DB);

  const [
    allUsers,
    allTx,
    allBudgets,
    allBills,
    allEvents,
    allReminders,
    allTasks,
    allListItems,
    allDocs,
    allInvoices,
  ] = await Promise.all([
    db.select().from(users),
    db.select().from(transactions).orderBy(desc(transactions.occurredAt)),
    db.select().from(categoryBudgets),
    db.select().from(bills).orderBy(asc(bills.dueDate)),
    db.select().from(events).orderBy(asc(events.startAt)),
    db.select().from(reminders).orderBy(asc(reminders.remindAt)),
    db.select().from(tasks).orderBy(asc(tasks.dueDate)),
    db.select().from(sharedListItems).where(eq(sharedListItems.done, false)),
    db.select().from(documents).orderBy(desc(documents.createdAt)),
    db.select().from(invoices).orderBy(desc(invoices.issuedAt)),
  ]);

  let totalIncome = 0;
  let totalExpense = 0;
  const byCategory: Record<string, number> = {};

  for (const tx of allTx) {
    if (tx.type === 'income') {
      totalIncome += tx.amount;
    } else {
      totalExpense += tx.amount;
      byCategory[tx.category] = (byCategory[tx.category] || 0) + tx.amount;
    }
  }

  // Separa os bancos individuais de Rafaela e Ahmed
  const rafaUser = allUsers.find((u) => u.name.toLowerCase().includes('rafa'));
  const ahmedUser = allUsers.find(
    (u) =>
      u.name.toLowerCase().includes('ahmed') ||
      u.name.toLowerCase().includes('mobem') ||
      (rafaUser && u.id !== rafaUser.id)
  );

  function buildIndividualLedger(targetUser: typeof users.$inferSelect | undefined, fallbackName: string) {
    const uid = targetUser?.id;
    const personTx = uid
      ? allTx.filter((t) => t.userId === uid && t.scope === 'personal')
      : [];
    const personBills = uid
      ? allBills.filter((b) => b.userId === uid && b.scope === 'personal')
      : [];

    let income = 0;
    let expense = 0;
    for (const tx of personTx) {
      if (tx.type === 'income') income += tx.amount;
      else expense += tx.amount;
    }

    return {
      name: targetUser?.name || fallbackName,
      userId: uid || null,
      totalIncome: income,
      totalExpense: expense,
      balance: income - expense,
      transactions: personTx.slice(0, 20),
      bills: personBills,
    };
  }

  return {
    users: allUsers,
    finance: {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      byCategory,
      transactions: allTx.slice(0, 25),
      budgets: allBudgets,
      bills: allBills,
    },
    individual: {
      rafaela: buildIndividualLedger(rafaUser, 'Rafaela'),
      ahmed: buildIndividualLedger(ahmedUser, 'Ahmed'),
    },
    agenda: {
      events: allEvents.slice(0, 20),
      reminders: allReminders,
    },
    luna: {
      tasks: allTasks,
      sharedList: allListItems,
      documents: allDocs,
    },
    rita: {
      invoices: allInvoices,
      totalBilled: allInvoices.reduce((acc, i) => acc + i.amount, 0),
      totalTaxes: allInvoices.reduce((acc, i) => acc + i.taxAmount, 0),
    },
  };
}

/**
 * Renderiza o Painel Web / App PWA para iOS com a identidade visual Plus Jakarta Sans + Lilás/Pastel
 */
export function renderPwaDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="apple-mobile-web-app-title" content="Meu Assessor" />
  <link rel="manifest" href="/manifest.json" />
  <title>Meu Assessor • Painel & App iOS</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      background-color: #F4F5F8;
      color: #1F2024;
      -webkit-tap-highlight-color: transparent;
    }
    .glass-card {
      background: #FFFFFF;
      border-radius: 28px;
      box-shadow: 0 12px 34px rgba(24, 27, 38, 0.04);
    }
  </style>
</head>
<body class="min-h-screen pb-24">

  <!-- Header Fixo Estilo iOS -->
  <header class="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-gray-100 px-5 py-4">
    <div class="max-w-5xl mx-auto flex items-center justify-between">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 rounded-2xl bg-[#F3EEFC] flex items-center justify-center text-[#7A5FA0] font-bold text-lg">
          M
        </div>
        <div>
          <h1 class="text-lg font-bold tracking-tight text-[#1F2024]">Meu Assessor</h1>
          <p class="text-xs text-[#6E6E77]">Equipe de IA no WhatsApp • Casal iOS</p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <a href="/app/logout" title="Sair do Painel" class="px-3.5 py-2 rounded-xl bg-gray-100 text-[#55565E] text-xs font-semibold hover:bg-gray-200 transition">
          🔒 Sair
        </a>
      </div>
    </div>
  </header>

  <!-- Barra de Assessores (Tabs) -->
  <main class="max-w-5xl mx-auto px-4 pt-6 space-y-6">

    <!-- Pílulas da Equipe de 6 Assessores -->
    <div class="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
      <button onclick="switchTab('all')" id="tab-all" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-[#1F2024] text-white whitespace-nowrap">
        ✨ Visão Geral (Theo)
      </button>
      <button onclick="switchTab('martin')" id="tab-martin" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap">
        💜 Martin (Casal / Geral)
      </button>
      <button onclick="switchTab('individual')" id="tab-individual" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap">
        👤 Contas Individuais
      </button>
      <button onclick="switchTab('sofi')" id="tab-sofi" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap">
        📅 Sofi (Agenda iOS)
      </button>
      <button onclick="switchTab('reminders')" id="tab-reminders" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap">
        ⏰ Lembretes
      </button>
      <button onclick="switchTab('luna')" id="tab-luna" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap">
        📁 Luna (Tarefas & Drive)
      </button>
      <button onclick="switchTab('rita')" id="tab-rita" class="tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap">
        🧾 Rita (Fiscal NFS-e)
      </button>
    </div>

    <!-- SEÇÃO MARTIN: FINANCEIRO & CARDS -->
    <section id="sec-martin" class="space-y-5">
      <div class="grid grid-cols-1 md:grid-cols-12 gap-5">
        
        <!-- Card Principal Disponível no Mês -->
        <div class="glass-card p-6 md:col-span-7 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between">
              <span class="text-sm font-medium text-[#6E6E77]">Disponível no mês</span>
              <span class="px-3 py-1 rounded-xl bg-[#F4F0FA] text-[#6E598C] text-xs font-semibold">Martin • Financeiro</span>
            </div>
            <div id="fin-balance" class="text-4xl font-bold tracking-tight text-[#1F2024] mt-2">R$ 0,00</div>
            <p class="text-xs text-[#7C7C85] mt-1">Entradas menos saídas consolidadas do casal</p>

            <div class="grid grid-cols-2 gap-3.5 mt-5">
              <div class="bg-[#EAECEF] rounded-2xl p-4">
                <span class="text-xs font-medium text-[#6E6E77]">Entradas</span>
                <div id="fin-income" class="text-xl font-bold text-[#1F2024] mt-1">R$ 0,00</div>
                <span class="text-[11px] text-[#7C7C85]">Receitas do mês</span>
              </div>
              <div class="bg-[#EAECEF] rounded-2xl p-4">
                <span class="text-xs font-medium text-[#6E6E77]">Saídas</span>
                <div id="fin-expense" class="text-xl font-bold text-[#1F2024] mt-1">R$ 0,00</div>
                <span class="text-[11px] text-[#7C7C85]">Despesas registradas</span>
              </div>
            </div>
          </div>

          <!-- Categorias -->
          <div class="mt-6 pt-5 border-t border-gray-100">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-3">Saídas por Categoria</h3>
            <div id="fin-categories" class="space-y-2.5"></div>
          </div>
        </div>

        <!-- Últimos Lançamentos & Contas a Vencer -->
        <div class="glass-card p-6 md:col-span-5 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between mb-4">
              <h2 class="text-base font-bold text-[#1F2024]">Últimos registros</h2>
              <a href="/cards/preview/summary" target="_blank" class="text-xs font-semibold text-[#7A5FA0] hover:underline">Ver Card PNG ↗</a>
            </div>
            <div id="fin-tx-list" class="divide-y divide-gray-100 max-h-56 overflow-y-auto"></div>
            <div class="mt-5 pt-4 border-t border-gray-100">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">Contas a Vencer</h3>
              <div id="fin-bills-list" class="divide-y divide-gray-100 max-h-40 overflow-y-auto"></div>
            </div>
          </div>
          <div class="mt-5 pt-4 border-t border-gray-100">
            <span class="text-xs text-[#7A5FA0] font-medium">✓ Sincronizado automaticamente via WhatsApp</span>
          </div>
        </div>

      </div>
    </section>

    <!-- SEÇÃO CONTAS INDIVIDUAIS: BANCO DA RAFAELA & BANCO DO AHMED -->
    <section id="sec-individual" class="space-y-4">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-5">

        <!-- BANCO DA RAFAELA -->
        <div class="glass-card p-6 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between">
              <div>
                <span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold">Banco Individual</span>
                <h2 class="text-lg font-bold text-[#1F2024] mt-1.5">💜 Rafaela</h2>
              </div>
              <button onclick="openIndividualModal('Rafaela')" class="px-3.5 py-2 rounded-xl bg-[#7A5FA0] text-white text-xs font-semibold hover:opacity-95 transition">
                + Anotar conta
              </button>
            </div>

            <div id="ind-rafa-balance" class="text-3xl font-bold tracking-tight text-[#1F2024] mt-3">R$ 0,00</div>
            <div class="grid grid-cols-2 gap-3 mt-4">
              <div class="bg-[#F4F5F8] rounded-2xl p-3">
                <span class="text-[11px] text-[#6E6E77] font-medium">Entradas</span>
                <div id="ind-rafa-income" class="text-base font-bold text-emerald-700 mt-0.5">R$ 0,00</div>
              </div>
              <div class="bg-[#F4F5F8] rounded-2xl p-3">
                <span class="text-[11px] text-[#6E6E77] font-medium">Saídas</span>
                <div id="ind-rafa-expense" class="text-base font-bold text-[#1F2024] mt-0.5">R$ 0,00</div>
              </div>
            </div>

            <div class="mt-5 pt-4 border-t border-gray-100">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">Contas Individuais a Vencer</h3>
              <div id="ind-rafa-bills" class="divide-y divide-gray-100"></div>
            </div>

            <div class="mt-4 pt-4 border-t border-gray-100">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">Últimos Lançamentos</h3>
              <div id="ind-rafa-tx" class="divide-y divide-gray-100 max-h-52 overflow-y-auto"></div>
            </div>
          </div>
        </div>

        <!-- BANCO DO AHMED -->
        <div class="glass-card p-6 flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between">
              <div>
                <span class="px-2.5 py-1 rounded-lg bg-[#EEF2FA] text-[#3B5B9D] text-[11px] font-semibold">Banco Individual</span>
                <h2 class="text-lg font-bold text-[#1F2024] mt-1.5">💙 Ahmed</h2>
              </div>
              <button onclick="openIndividualModal('Ahmed')" class="px-3.5 py-2 rounded-xl bg-[#3B5B9D] text-white text-xs font-semibold hover:opacity-95 transition">
                + Anotar conta
              </button>
            </div>

            <div id="ind-ahmed-balance" class="text-3xl font-bold tracking-tight text-[#1F2024] mt-3">R$ 0,00</div>
            <div class="grid grid-cols-2 gap-3 mt-4">
              <div class="bg-[#F4F5F8] rounded-2xl p-3">
                <span class="text-[11px] text-[#6E6E77] font-medium">Entradas</span>
                <div id="ind-ahmed-income" class="text-base font-bold text-emerald-700 mt-0.5">R$ 0,00</div>
              </div>
              <div class="bg-[#F4F5F8] rounded-2xl p-3">
                <span class="text-[11px] text-[#6E6E77] font-medium">Saídas</span>
                <div id="ind-ahmed-expense" class="text-base font-bold text-[#1F2024] mt-0.5">R$ 0,00</div>
              </div>
            </div>

            <div class="mt-5 pt-4 border-t border-gray-100">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">Contas Individuais a Vencer</h3>
              <div id="ind-ahmed-bills" class="divide-y divide-gray-100"></div>
            </div>

            <div class="mt-4 pt-4 border-t border-gray-100">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">Últimos Lançamentos</h3>
              <div id="ind-ahmed-tx" class="divide-y divide-gray-100 max-h-52 overflow-y-auto"></div>
            </div>
          </div>
        </div>

      </div>
    </section>

    <!-- SEÇÃO LEMBRETES PROGRAMADOS (SOFI) -->
    <section id="sec-reminders" class="glass-card p-6">
      <div class="flex items-center justify-between mb-4">
        <div>
          <span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold">Sofi • Avisos Automáticos no WhatsApp</span>
          <h2 class="text-lg font-bold text-[#1F2024] mt-1.5">⏰ Lembretes Programados</h2>
        </div>
        <div class="flex items-center gap-2">
          <span id="reminders-count" class="px-3 py-1 rounded-xl bg-[#F4F5F8] text-xs font-semibold text-[#55565E]">0 pendentes</span>
          <button onclick="openQuickAddModal('reminder')" class="px-3 py-1.5 rounded-xl bg-[#7A5FA0] text-white text-xs font-semibold">+ Lembrete</button>
        </div>
      </div>
      <div id="sofi-reminders-list" class="divide-y divide-gray-100"></div>
      <div class="mt-4 pt-3 border-t border-gray-100">
        <span class="text-xs text-[#7A5FA0] font-medium">✓ A Sofi envia cada lembrete automaticamente no grupo Meu Assessor no WhatsApp na hora marcada.</span>
      </div>
    </section>

    <!-- SEÇÃO SOFI & LUNA -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
      
      <!-- SOFI: AGENDA iOS -->
      <section id="sec-sofi" class="glass-card p-6">
        <div class="flex items-center justify-between mb-4">
          <div>
            <span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold">Sofi • Secretária Executiva</span>
            <h2 class="text-lg font-bold text-[#1F2024] mt-1.5">Agenda & Calendário iOS</h2>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="openQuickAddModal('event')" class="px-3 py-1.5 rounded-xl bg-[#7A5FA0] text-white text-xs font-semibold">+ Evento</button>
            <a href="/cards/preview/agenda" target="_blank" class="text-xs font-semibold text-[#7A5FA0] hover:underline">Card ↗</a>
          </div>
        </div>
        <div id="sofi-events-list" class="divide-y divide-gray-100"></div>
        <div id="sofi-ical-box" class="mt-5 p-3.5 rounded-2xl bg-[#F4F5F8] text-xs text-[#55565E]"></div>
      </section>

      <!-- LUNA: TAREFAS, LISTAS & DRIVE INTELIGENTE -->
      <section id="sec-luna" class="glass-card p-6 space-y-5">
        <div class="flex items-center justify-between">
          <div>
            <span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold">Luna • Organização & Arquivos</span>
            <h2 class="text-lg font-bold text-[#1F2024] mt-1.5">Tarefas & Drive Inteligente</h2>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="openQuickAddModal('task')" class="px-3 py-1.5 rounded-xl bg-[#7A5FA0] text-white text-xs font-semibold">+ Tarefa</button>
            <a href="/cards/preview/tasks" target="_blank" class="text-xs font-semibold text-[#7A5FA0] hover:underline">Card ↗</a>
          </div>
        </div>

        <div>
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">Pendências & Prazos</h3>
          <div id="luna-tasks-list" class="divide-y divide-gray-100"></div>
        </div>

        <div class="pt-3 border-t border-gray-100">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-[#7C7C85] mb-2">📁 Drive Inteligente (Cloudflare R2)</h3>
          <div id="luna-docs-list" class="space-y-2"></div>
        </div>
      </section>

    </div>

    <!-- SEÇÃO RITA: FISCAL & NFS-E -->
    <section id="sec-rita" class="glass-card p-6">
      <div class="flex items-center justify-between mb-4">
        <div>
          <span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold">Rita • Faturamento & Fiscal</span>
          <h2 class="text-lg font-bold text-[#1F2024] mt-1.5">Notas Fiscais de Serviço (NFS-e)</h2>
        </div>
        <a href="/cards/preview/invoice" target="_blank" class="text-xs font-semibold text-[#7A5FA0] hover:underline">Card NFS-e PNG ↗</a>
      </div>
      <div id="rita-invoices-list" class="divide-y divide-gray-100"></div>
    </section>

  </main>

  <!-- Modal Universal de Edição Manual (Transações, Contas e Lembretes) -->
  <div id="edit-modal" class="fixed inset-0 z-50 hidden bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
    <div class="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h3 id="edit-modal-title" class="text-base font-bold text-[#1F2024]">Editar Registro</h3>
          <p class="text-xs text-[#6E6E77]">Altere valores, datas ou transfira entre Rafaela, Ahmed e Casal</p>
        </div>
        <button onclick="closeEditModal()" class="text-gray-400 hover:text-gray-600 text-lg font-bold">✕</button>
      </div>
      <input type="hidden" id="edit-entity" />
      <input type="hidden" id="edit-id" />
      <div class="space-y-3">
        <div>
          <label class="text-xs font-semibold text-[#55565E]">Descrição / Título</label>
          <input id="edit-text" type="text" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
        </div>
        <div id="edit-amount-row" class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Valor (R$)</label>
            <input id="edit-amount" type="number" step="0.01" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
          </div>
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Data</label>
            <input id="edit-date" type="date" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
          </div>
        </div>
        <div id="edit-datetime-row" class="hidden">
          <label class="text-xs font-semibold text-[#55565E]">Data e Hora</label>
          <input id="edit-datetime" type="datetime-local" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
        </div>
        <div id="edit-owner-row" class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Conta / Banco</label>
            <select id="edit-owner" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm">
              <option value="Rafaela">💜 Rafaela (Individual)</option>
              <option value="Ahmed">💙 Ahmed (Individual)</option>
              <option value="Casal">💑 Casal (Compartilhado)</option>
            </select>
          </div>
          <div id="edit-cat-wrap">
            <label class="text-xs font-semibold text-[#55565E]">Categoria</label>
            <select id="edit-cat" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm">
              <option>Outros</option><option>Alimentação</option><option>Casa</option>
              <option>Transporte</option><option>Saúde</option><option>Lazer</option>
              <option>Assinaturas</option><option>Salário</option>
            </select>
          </div>
        </div>
      </div>
      <button onclick="submitEditModal()" id="edit-save-btn" class="w-full py-3 rounded-2xl bg-[#7A5FA0] text-white text-sm font-semibold hover:opacity-95 transition">
        Salvar Alterações
      </button>
    </div>
  </div>

  <!-- Modal Anotar Conta Individual (Rafaela ou Ahmed) -->
  <div id="ind-modal" class="fixed inset-0 z-50 hidden bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
    <div class="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h3 id="ind-modal-title" class="text-base font-bold text-[#1F2024]">Anotar Conta Individual</h3>
          <p class="text-xs text-[#6E6E77]">Salvo direto no banco individual no Cloudflare D1</p>
        </div>
        <button onclick="closeIndividualModal()" class="text-gray-400 hover:text-gray-600 text-lg font-bold">✕</button>
      </div>

      <input type="hidden" id="ind-owner" value="Rafaela" />

      <div class="space-y-3">
        <div>
          <label class="text-xs font-semibold text-[#55565E]">Tipo</label>
          <select id="ind-kind" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm">
            <option value="expense">💸 Gasto individual (já pago)</option>
            <option value="bill">📅 Conta a vencer (fatura / boleto)</option>
            <option value="income">💰 Entrada / Receita</option>
          </select>
        </div>

        <div>
          <label class="text-xs font-semibold text-[#55565E]">Descrição</label>
          <input id="ind-desc" type="text" placeholder="Ex: Academia, Fatura Nubank, Salário..." class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Valor (R$)</label>
            <input id="ind-amount" type="number" step="0.01" placeholder="150.00" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
          </div>
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Data / Vencimento</label>
            <input id="ind-date" type="date" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm" />
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Categoria</label>
            <select id="ind-cat" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm">
              <option>Outros</option>
              <option>Alimentação</option>
              <option>Casa</option>
              <option>Transporte</option>
              <option>Saúde</option>
              <option>Lazer</option>
              <option>Assinaturas</option>
              <option>Salário</option>
            </select>
          </div>
          <div>
            <label class="text-xs font-semibold text-[#55565E]">Forma</label>
            <select id="ind-pay" class="w-full mt-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm">
              <option>Pix</option>
              <option>Débito</option>
              <option>Cartão de Crédito</option>
              <option>Boleto</option>
            </select>
          </div>
        </div>
      </div>

      <button onclick="saveIndividualEntry()" id="ind-save-btn" class="w-full py-3 rounded-2xl bg-[#7A5FA0] text-white text-sm font-semibold hover:opacity-95 transition">
        Salvar no Banco Individual
      </button>
    </div>
  </div>

  <!-- Modal Simulador de WhatsApp para Testar a Equipe de IA -->
  <div id="sim-modal" class="fixed inset-0 z-50 hidden bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
    <div class="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h3 class="text-base font-bold text-[#1F2024]">Conversar com a Equipe no WhatsApp</h3>
          <p class="text-xs text-[#6E6E77]">Martin, Sofi, Luna, Rita, Ítalo e Theo</p>
        </div>
        <button onclick="closeSimulatorModal()" class="text-gray-400 hover:text-gray-600 text-lg font-bold">✕</button>
      </div>

      <div id="sim-output" class="bg-[#F4F5F8] rounded-2xl p-4 text-sm space-y-3 max-h-80 overflow-y-auto whitespace-pre-wrap">
        Envie um comando como faria no WhatsApp (ex: "Gastei R$ 84,90 no mercado no débito", "Marca dentista amanhã às 15h e me lembra 1h antes" ou "Emite nota fiscal de R$ 2.500 para a Clínica Vida").
      </div>

      <div class="flex gap-2">
        <input id="sim-input" type="text" placeholder="Digite sua mensagem para os assessores..." class="flex-1 px-4 py-3 rounded-2xl border border-gray-200 text-sm focus:outline-none focus:border-[#7A5FA0]" />
        <button onclick="sendSimulatedMessage()" id="sim-btn" class="px-5 py-3 rounded-2xl bg-[#7A5FA0] text-white text-sm font-semibold">
          Enviar
        </button>
      </div>
    </div>
  </div>

  <script>
    const COLORS = {
      Casa: '#B589F7',
      Alimentação: '#E99EC4',
      Transporte: '#574669',
      Lazer: '#8B95F6',
      Saúde: '#F29985',
      Outros: '#CABCE4'
    };

    function brl(v) {
      return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    let LAST_DATA = null;

    function ownerBadge(item, users) {
      if (item.scope === 'couple') return '<span class="px-1.5 py-0.5 rounded bg-gray-100 text-[#55565E] text-[10px] font-semibold">💑 Casal</span>';
      const u = (users || []).find(x => x.id === item.userId);
      const name = u ? u.name : 'Individual';
      const cls = name.toLowerCase().includes('rafa') ? 'bg-[#F4F0FA] text-[#6E598C]' : 'bg-[#EEF2FA] text-[#3B5B9D]';
      return '<span class="px-1.5 py-0.5 rounded ' + cls + ' text-[10px] font-semibold">' + name + '</span>';
    }

    function ownerNameOf(item, users) {
      if (item.scope === 'couple') return 'Casal';
      const u = (users || []).find(x => x.id === item.userId);
      return u ? (u.name.toLowerCase().includes('rafa') ? 'Rafaela' : 'Ahmed') : 'Rafaela';
    }

    async function loadDashboard() {
      const res = await fetch('/api/dashboard', { credentials: 'same-origin' });
      if (res.status === 401) {
        window.location.href = '/app/login';
        return;
      }
      const data = await res.json();
      LAST_DATA = data;

      document.getElementById('fin-balance').textContent = 'R$ ' + brl(data.finance.balance);
      document.getElementById('fin-income').textContent = 'R$ ' + brl(data.finance.totalIncome);
      document.getElementById('fin-expense').textContent = 'R$ ' + brl(data.finance.totalExpense);

      // Categorias
      const catBox = document.getElementById('fin-categories');
      const cats = Object.entries(data.finance.byCategory).sort((a, b) => b[1] - a[1]);
      catBox.innerHTML = cats.length === 0
        ? '<p class="text-xs text-gray-400">Nenhuma despesa registrada ainda.</p>'
        : cats.map(([name, val]) => {
            const color = COLORS[name] || '#B589F7';
            return '<div class="flex items-center justify-between text-sm">' +
              '<div class="flex items-center gap-2.5"><span class="w-3 h-3 rounded-full" style="background:' + color + '"></span><span class="text-[#55565E]">' + name + '</span></div>' +
              '<span class="font-semibold text-[#1F2024]">R$ ' + brl(val) + '</span></div>';
          }).join('');

      // Transações (com badge de quem é + botões Editar e Excluir)
      const txBox = document.getElementById('fin-tx-list');
      txBox.innerHTML = data.finance.transactions.length === 0
        ? '<p class="text-xs text-gray-400 py-3">Envie um gasto no WhatsApp para o Martin registrar.</p>'
        : data.finance.transactions.map(tx => (
          '<div class="py-3 flex items-center justify-between gap-2">' +
            '<div><div class="text-sm font-semibold text-[#1F2024] flex items-center gap-1.5">' + tx.description + ' ' + ownerBadge(tx, data.users) + '</div>' +
            '<div class="text-xs text-[#7C7C85]">' + tx.category + ' · ' + tx.paymentMethod + ' · ' + tx.occurredAt + '</div></div>' +
            '<div class="flex items-center gap-1.5">' +
              '<span class="text-sm font-bold ' + (tx.type === 'income' ? 'text-emerald-600' : 'text-[#1F2024]') + '">' + (tx.type === 'income' ? '+ ' : '') + 'R$ ' + brl(tx.amount) + '</span>' +
              '<button onclick="openEditTx(' + tx.id + ')" title="Editar" class="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px] hover:bg-gray-200">✏️</button>' +
              '<button onclick="deleteTx(' + tx.id + ')" title="Excluir" class="px-2 py-1 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold hover:bg-red-100">✕</button>' +
            '</div></div>'
        )).join('');

      // Contas Individuais (Banco da Rafaela e Banco do Ahmed)
      function renderIndividualBank(prefix, ledger) {
        if (!ledger) return;
        document.getElementById('ind-' + prefix + '-balance').textContent = 'R$ ' + brl(ledger.balance);
        document.getElementById('ind-' + prefix + '-income').textContent = 'R$ ' + brl(ledger.totalIncome);
        document.getElementById('ind-' + prefix + '-expense').textContent = 'R$ ' + brl(ledger.totalExpense);

        const bBox = document.getElementById('ind-' + prefix + '-bills');
        bBox.innerHTML = !ledger.bills || ledger.bills.length === 0
          ? '<p class="text-xs text-gray-400 py-2">Nenhuma conta individual a vencer.</p>'
          : ledger.bills.map(b => (
            '<div class="py-2.5 flex items-center justify-between gap-2">' +
              '<div><div class="text-sm font-semibold text-[#1F2024]">' + b.title + '</div>' +
              '<div class="text-xs text-[#7C7C85]">Vence ' + b.dueDate.split('-').reverse().join('/') + '</div></div>' +
              '<div class="flex items-center gap-1.5">' +
                '<span class="text-sm font-bold text-[#1F2024]">R$ ' + brl(b.amount) + '</span>' +
                (b.status === 'paid'
                  ? '<span class="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-semibold">Pago ✓</span>'
                  : '<button onclick="payIndividualBill(' + b.id + ')" class="px-2 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold hover:bg-[#E7DDF7]">Pagar</button>') +
                '<button onclick="openEditBill(' + b.id + ')" title="Editar ou mover conta" class="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px] hover:bg-gray-200">✏️</button>' +
                '<button onclick="deleteIndividualBill(' + b.id + ')" title="Excluir conta" class="px-2 py-1 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold hover:bg-red-100">✕</button>' +
              '</div></div>'
          )).join('');

        const tBox = document.getElementById('ind-' + prefix + '-tx');
        tBox.innerHTML = !ledger.transactions || ledger.transactions.length === 0
          ? '<p class="text-xs text-gray-400 py-2">Nenhum lançamento individual ainda.</p>'
          : ledger.transactions.map(tx => (
            '<div class="py-2.5 flex items-center justify-between gap-2">' +
              '<div><div class="text-sm font-semibold text-[#1F2024]">' + tx.description + '</div>' +
              '<div class="text-xs text-[#7C7C85]">' + tx.category + ' · ' + tx.paymentMethod + ' · ' + tx.occurredAt + '</div></div>' +
              '<div class="flex items-center gap-1.5">' +
                '<span class="text-sm font-bold ' + (tx.type === 'income' ? 'text-emerald-600' : 'text-[#1F2024]') + '">' + (tx.type === 'income' ? '+ ' : '') + 'R$ ' + brl(tx.amount) + '</span>' +
                '<button onclick="openEditTx(' + tx.id + ')" title="Editar" class="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px]">✏️</button>' +
                '<button onclick="deleteTx(' + tx.id + ')" title="Excluir" class="px-2 py-1 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold">✕</button>' +
              '</div></div>'
          )).join('');
      }

      if (data.individual) {
        renderIndividualBank('rafa', data.individual.rafaela);
        renderIndividualBank('ahmed', data.individual.ahmed);
      }

      // Contas a Vencer (Martin — mostra badge de quem é + Editar + Excluir)
      const billsBox = document.getElementById('fin-bills-list');
      billsBox.innerHTML = !data.finance.bills || data.finance.bills.length === 0
        ? '<p class="text-xs text-gray-400 py-2">Nenhuma conta a vencer cadastrada.</p>'
        : data.finance.bills.map(b => (
          '<div class="py-2.5 flex items-center justify-between gap-2">' +
            '<div><div class="text-sm font-semibold text-[#1F2024] flex items-center gap-1.5">' + b.title + ' ' + ownerBadge(b, data.users) + '</div>' +
            '<div class="text-xs text-[#7C7C85]">Vence ' + b.dueDate.split('-').reverse().join('/') + ' · ' + (b.status === 'paid' ? 'Pago ✅' : 'Pendente') + '</div></div>' +
            '<div class="flex items-center gap-1.5">' +
              '<span class="text-sm font-bold text-[#1F2024]">R$ ' + brl(b.amount) + '</span>' +
              '<button onclick="openEditBill(' + b.id + ')" title="Editar" class="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px]">✏️</button>' +
              '<button onclick="deleteIndividualBill(' + b.id + ')" title="Excluir" class="px-2 py-1 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold">✕</button>' +
            '</div></div>'
        )).join('');

      // Lembretes (Sofi — com Editar e Excluir)
      const remBox = document.getElementById('sofi-reminders-list');
      const remList = (data.agenda && data.agenda.reminders) || [];
      const pendingRemCount = remList.filter(r => r.status === 'pending').length;
      document.getElementById('reminders-count').textContent = pendingRemCount + ' pendente(s)';
      const recMap = { none: 'Único', daily: 'Diário', weekly: 'Semanal', monthly: 'Mensal' };
      remBox.innerHTML = remList.length === 0
        ? '<p class="text-xs text-gray-400 py-3">Nenhum lembrete programado ainda. Diga no WhatsApp: "Me lembra de..."</p>'
        : remList.map(r => {
            const dt = r.remindAt ? new Date(r.remindAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
            const badge = r.status === 'sent'
              ? '<span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-semibold">Enviado ✓</span>'
              : '<span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-[11px] font-semibold">Programado</span>';
            return '<div class="py-3 flex items-center justify-between gap-2">' +
              '<div><div class="text-sm font-semibold text-[#1F2024]">⏰ ' + r.text + '</div>' +
              '<div class="text-xs text-[#7C7C85] mt-0.5">' + dt + ' · ' + (recMap[r.recurrence] || 'Único') + '</div></div>' +
              '<div class="flex items-center gap-1.5">' + badge +
                '<button onclick="openEditReminder(' + r.id + ')" title="Editar" class="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[11px]">✏️</button>' +
                '<button onclick="deleteRem(' + r.id + ')" title="Excluir" class="px-2 py-1 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold">✕</button>' +
              '</div></div>';
          }).join('');

      // Agenda Sofi (com botão Excluir)
      const evBox = document.getElementById('sofi-events-list');
      evBox.innerHTML = data.agenda.events.length === 0
        ? '<p class="text-xs text-gray-400 py-3">Nenhum compromisso agendado com a Sofi.</p>'
        : data.agenda.events.map(ev => (
          '<div class="py-3 flex items-center justify-between gap-2">' +
            '<div><div class="text-sm font-semibold text-[#1F2024]">' + (ev.scope === 'couple' ? '💑 ' : '') + ev.title + '</div>' +
            '<div class="text-xs text-[#7C7C85]">' + (ev.location || 'Calendário iOS') + '</div></div>' +
            '<div class="flex items-center gap-1.5">' +
              '<span class="px-2.5 py-1 rounded-lg bg-[#F4F0FA] text-[#6E598C] text-xs font-semibold">' + ev.startAt.slice(0, 16).replace('T', ' ') + '</span>' +
              '<button onclick="deleteEv(' + ev.id + ')" title="Excluir" class="px-2 py-1 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold">✕</button>' +
            '</div></div>'
        )).join('');

      const icalBox = document.getElementById('sofi-ical-box');
      if (data.users && data.users[0]) {
        const url = window.location.origin + '/calendar/' + data.users[0].calendarToken + '.ics';
        icalBox.innerHTML = '🍎 <b>Assinar no iPhone:</b> <a href="' + url + '" class="text-[#7A5FA0] underline break-all">' + url + '</a>';
      } else {
        icalBox.textContent = '🍎 Envie a primeira mensagem para gerar seu link de assinatura .ics do iPhone.';
      }

      // Luna Tarefas (com Concluir e Excluir)
      const taskBox = document.getElementById('luna-tasks-list');
      taskBox.innerHTML = data.luna.tasks.length === 0
        ? '<p class="text-xs text-gray-400 py-2">Nenhuma tarefa pendente.</p>'
        : data.luna.tasks.map(t => (
          '<div class="py-2.5 flex items-center justify-between gap-2">' +
            '<div class="flex items-center gap-2">' +
              '<button onclick="toggleTask(' + t.id + ')" class="w-5 h-5 rounded-md border border-[#7A5FA0] flex items-center justify-center text-[11px] ' + (t.done ? 'bg-[#7A5FA0] text-white' : 'text-transparent') + '">✓</button>' +
              '<span class="text-sm font-medium ' + (t.done ? 'line-through text-gray-400' : 'text-[#1F2024]') + '">' + t.title + '</span>' +
            '</div>' +
            '<div class="flex items-center gap-1.5">' +
              '<span class="text-xs text-[#6E6E77]">' + t.project + '</span>' +
              '<button onclick="deleteTask(' + t.id + ')" class="px-2 py-0.5 rounded-lg bg-red-50 text-red-500 text-[11px] font-semibold">✕</button>' +
            '</div></div>'
        )).join('');

      const docBox = document.getElementById('luna-docs-list');
      docBox.innerHTML = data.luna.documents.length === 0
        ? '<p class="text-xs text-gray-400">Nenhum PDF ou contrato arquivado ainda.</p>'
        : data.luna.documents.map(d => (
          '<div class="p-3 rounded-2xl bg-[#F4F5F8] flex items-center justify-between">' +
            '<div><div class="text-xs font-bold text-[#1F2024]">📄 ' + d.title + '</div>' +
            '<div class="text-[11px] text-[#6E6E77]">' + d.category + ' · ' + d.tags + '</div></div>' +
            '<span class="text-[11px] font-semibold text-[#7A5FA0]">Guardado</span></div>'
        )).join('');

      // Rita NFS-e
      const ritaBox = document.getElementById('rita-invoices-list');
      ritaBox.innerHTML = data.rita.invoices.length === 0
        ? '<p class="text-xs text-gray-400 py-2">Nenhuma Nota Fiscal emitida pela Rita neste mês.</p>'
        : data.rita.invoices.map(inv => (
          '<div class="py-3 flex items-center justify-between">' +
            '<div><div class="text-sm font-semibold text-[#1F2024]">' + inv.invoiceNumber + ' · ' + inv.clientName + '</div>' +
            '<div class="text-xs text-[#7C7C85]">' + inv.serviceDescription + ' (Imposto est.: R$ ' + brl(inv.taxAmount) + ')</div></div>' +
            '<div class="text-sm font-bold text-[#1F2024]">R$ ' + brl(inv.amount) + '</div></div>'
        )).join('');
    }

    function switchTab(tab) {
      ['martin', 'individual', 'reminders', 'sofi', 'luna', 'rita'].forEach(id => {
        const el = document.getElementById('sec-' + id);
        if (el) el.style.display = (tab === 'all' || tab === id) ? '' : 'none';
      });
      ['all', 'martin', 'individual', 'sofi', 'reminders', 'luna', 'rita'].forEach(id => {
        const btn = document.getElementById('tab-' + id);
        if (!btn) return;
        if (id === tab) {
          btn.className = 'tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-[#1F2024] text-white whitespace-nowrap';
        } else {
          btn.className = 'tab-btn px-4 py-2.5 rounded-2xl text-xs font-semibold bg-white text-[#55565E] whitespace-nowrap';
        }
      });
    }

    function openIndividualModal(owner) {
      document.getElementById('ind-owner').value = owner;
      document.getElementById('ind-modal-title').textContent = 'Anotar no Banco de ' + owner;
      document.getElementById('ind-date').value = new Date().toISOString().slice(0, 10);
      document.getElementById('ind-desc').value = '';
      document.getElementById('ind-amount').value = '';
      document.getElementById('ind-modal').classList.remove('hidden');
    }

    function closeIndividualModal() {
      document.getElementById('ind-modal').classList.add('hidden');
    }

    async function saveIndividualEntry() {
      const owner = document.getElementById('ind-owner').value;
      const kind = document.getElementById('ind-kind').value;
      const description = document.getElementById('ind-desc').value.trim();
      const amount = parseFloat(document.getElementById('ind-amount').value);
      const date = document.getElementById('ind-date').value;
      const category = document.getElementById('ind-cat').value;
      const paymentMethod = document.getElementById('ind-pay').value;
      if (!description || isNaN(amount) || amount <= 0) {
        alert('Preencha a descrição e um valor válido.');
        return;
      }
      const btn = document.getElementById('ind-save-btn');
      btn.disabled = true;
      btn.textContent = 'Salvando...';
      try {
        await fetch('/api/individual/entry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner, kind, description, amount, date, category, paymentMethod })
        });
        closeIndividualModal();
        await loadDashboard();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Salvar no Banco Individual';
      }
    }

    async function payIndividualBill(id) {
      await fetch('/api/individual/bills/' + id + '/pay', { method: 'POST' });
      await loadDashboard();
    }

    async function deleteIndividualBill(id) {
      if (!confirm('Deseja excluir esta conta?')) return;
      await fetch('/api/individual/bills/' + id, { method: 'DELETE' });
      await loadDashboard();
    }

    async function deleteItem(resource, id) {
      if (!confirm('Deseja excluir este item?')) return;
      await fetch('/api/' + resource + '/' + id, { method: 'DELETE' });
      await loadDashboard();
    }

    function deleteTx(id) { return deleteItem('transactions', id); }
    function deleteRem(id) { return deleteItem('reminders', id); }
    function deleteEv(id) { return deleteItem('events', id); }
    function deleteTask(id) { return deleteItem('tasks', id); }

    async function toggleTask(id) {
      await fetch('/api/tasks/' + id + '/toggle', { method: 'POST' });
      await loadDashboard();
    }

    function closeEditModal() {
      document.getElementById('edit-modal').classList.add('hidden');
    }

    function openEditTx(id) {
      const tx = (LAST_DATA?.finance?.transactions || []).find(t => t.id === id);
      if (!tx) return;
      document.getElementById('edit-entity').value = 'transactions';
      document.getElementById('edit-id').value = id;
      document.getElementById('edit-modal-title').textContent = 'Editar Lançamento';
      document.getElementById('edit-text').value = tx.description || '';
      document.getElementById('edit-amount').value = tx.amount || 0;
      document.getElementById('edit-date').value = (tx.occurredAt || '').slice(0, 10);
      document.getElementById('edit-owner').value = ownerNameOf(tx, LAST_DATA.users);
      document.getElementById('edit-cat').value = tx.category || 'Outros';
      document.getElementById('edit-amount-row').classList.remove('hidden');
      document.getElementById('edit-datetime-row').classList.add('hidden');
      document.getElementById('edit-owner-row').classList.remove('hidden');
      document.getElementById('edit-cat-wrap').classList.remove('hidden');
      document.getElementById('edit-modal').classList.remove('hidden');
    }

    function openEditBill(id) {
      const b = (LAST_DATA?.finance?.bills || []).find(x => x.id === id);
      if (!b) return;
      document.getElementById('edit-entity').value = 'bills';
      document.getElementById('edit-id').value = id;
      document.getElementById('edit-modal-title').textContent = 'Editar / Mover Conta a Vencer';
      document.getElementById('edit-text').value = b.title || '';
      document.getElementById('edit-amount').value = b.amount || 0;
      document.getElementById('edit-date').value = (b.dueDate || '').slice(0, 10);
      document.getElementById('edit-owner').value = ownerNameOf(b, LAST_DATA.users);
      document.getElementById('edit-cat').value = b.category || 'Outros';
      document.getElementById('edit-amount-row').classList.remove('hidden');
      document.getElementById('edit-datetime-row').classList.add('hidden');
      document.getElementById('edit-owner-row').classList.remove('hidden');
      document.getElementById('edit-cat-wrap').classList.remove('hidden');
      document.getElementById('edit-modal').classList.remove('hidden');
    }

    function openEditReminder(id) {
      const r = (LAST_DATA?.agenda?.reminders || []).find(x => x.id === id);
      if (!r) return;
      document.getElementById('edit-entity').value = 'reminders';
      document.getElementById('edit-id').value = id;
      document.getElementById('edit-modal-title').textContent = 'Editar Lembrete';
      document.getElementById('edit-text').value = r.text || '';
      document.getElementById('edit-datetime').value = (r.remindAt || '').slice(0, 16);
      document.getElementById('edit-amount-row').classList.add('hidden');
      document.getElementById('edit-datetime-row').classList.remove('hidden');
      document.getElementById('edit-owner-row').classList.add('hidden');
      document.getElementById('edit-modal').classList.remove('hidden');
    }

    function openQuickAddModal(kind) {
      document.getElementById('edit-entity').value = 'new-' + kind;
      document.getElementById('edit-id').value = '';
      document.getElementById('edit-text').value = '';
      document.getElementById('edit-amount-row').classList.add('hidden');
      document.getElementById('edit-cat-wrap').classList.add('hidden');
      if (kind === 'reminder' || kind === 'event') {
        document.getElementById('edit-modal-title').textContent = kind === 'reminder' ? 'Novo Lembrete (Sofi)' : 'Novo Compromisso (Agenda iOS)';
        document.getElementById('edit-datetime').value = new Date().toISOString().slice(0, 16);
        document.getElementById('edit-datetime-row').classList.remove('hidden');
        document.getElementById('edit-owner-row').classList.remove('hidden');
      } else {
        document.getElementById('edit-modal-title').textContent = 'Nova Tarefa (Luna)';
        document.getElementById('edit-datetime-row').classList.add('hidden');
        document.getElementById('edit-owner-row').classList.remove('hidden');
      }
      document.getElementById('edit-modal').classList.remove('hidden');
    }

    async function submitEditModal() {
      const entity = document.getElementById('edit-entity').value;
      const id = document.getElementById('edit-id').value;
      const text = document.getElementById('edit-text').value.trim();
      const owner = document.getElementById('edit-owner').value;
      if (!text) { alert('Preencha a descrição.'); return; }

      if (entity === 'transactions') {
        await fetch('/api/transactions/' + id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            description: text,
            amount: parseFloat(document.getElementById('edit-amount').value),
            occurredAt: document.getElementById('edit-date').value,
            category: document.getElementById('edit-cat').value,
            owner
          })
        });
      } else if (entity === 'bills') {
        await fetch('/api/bills/' + id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: text,
            amount: parseFloat(document.getElementById('edit-amount').value),
            dueDate: document.getElementById('edit-date').value,
            category: document.getElementById('edit-cat').value,
            owner
          })
        });
      } else if (entity === 'reminders') {
        const dt = document.getElementById('edit-datetime').value;
        await fetch('/api/reminders/' + id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, remindAt: dt ? dt + ':00-04:00' : undefined })
        });
      } else if (entity === 'new-reminder') {
        const dt = document.getElementById('edit-datetime').value;
        await fetch('/api/reminders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, remindAt: dt + ':00-04:00', owner })
        });
      } else if (entity === 'new-event') {
        const dt = document.getElementById('edit-datetime').value;
        await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: text, startAt: dt + ':00-04:00', endAt: dt + ':00-04:00', owner })
        });
      } else if (entity === 'new-task') {
        await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: text, owner })
        });
      }
      closeEditModal();
      await loadDashboard();
    }

    function openSimulatorModal() {
      document.getElementById('sim-modal').classList.remove('hidden');
    }
    function closeSimulatorModal() {
      document.getElementById('sim-modal').classList.add('hidden');
    }

    async function sendSimulatedMessage() {
      const input = document.getElementById('sim-input');
      const out = document.getElementById('sim-output');
      const btn = document.getElementById('sim-btn');
      const text = input.value.trim();
      if (!text) return;

      out.textContent = '⏳ Equipe processando...';
      btn.disabled = true;

      try {
        const res = await fetch('/dev/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text })
        });
        const data = await res.json();
        out.textContent = data.replyText || JSON.stringify(data, null, 2);
        input.value = '';
        await loadDashboard();
      } catch (e) {
        out.textContent = 'Erro ao simular: ' + e.message;
      } finally {
        btn.disabled = false;
      }
    }

    loadDashboard();
  </script>
</body>
</html>`;
}
