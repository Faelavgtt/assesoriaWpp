import { drizzle } from 'drizzle-orm/d1';
import { and, asc, eq, gte, lte, or } from 'drizzle-orm';
import {
  bills,
  categoryBudgets,
  events,
  reminders,
  tasks,
  transactions,
  users,
} from '../db/schema';
import { sendWhatsAppText } from './whatsapp';
import type { Env } from '../types';

function computeNextOccurrence(isoString: string, recurrence: string): string {
  const date = new Date(isoString);
  if (recurrence === 'daily') {
    date.setUTCDate(date.getUTCDate() + 1);
  } else if (recurrence === 'weekly') {
    date.setUTCDate(date.getUTCDate() + 7);
  } else if (recurrence === 'monthly') {
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return date.toISOString();
}

/**
 * Gera o Resumo Matinal Proativo da Equipe (Martin + Sofi + Luna) para um usuário
 */
export async function buildMorningBriefingForUser(
  env: Env,
  user: typeof users.$inferSelect
): Promise<string> {
  const db = drizzle(env.DB);
  const todayIso = new Date().toISOString().slice(0, 10);
  const yearMonth = todayIso.slice(0, 7);

  // 1. [MARTIN] Contas vencendo hoje e alertas de 80% do orçamento
  const dueBills = await db
    .select()
    .from(bills)
    .where(and(eq(bills.status, 'pending'), lte(bills.dueDate, todayIso)));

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

  const byCategory: Record<string, number> = {};
  for (const tx of monthTx) {
    if (tx.type === 'expense') {
      byCategory[tx.category] = (byCategory[tx.category] || 0) + tx.amount;
    }
  }

  const budgets = await db.select().from(categoryBudgets);
  const budgetWarnings: string[] = [];
  for (const b of budgets) {
    const spent = byCategory[b.category] || 0;
    const pct = Math.round((spent / b.monthlyLimit) * 100);
    if (pct >= 80) {
      budgetWarnings.push(
        `• Seus gastos com *${b.category}* já bateram *${pct}%* do orçamento do mês (R$ ${spent.toFixed(2)} de R$ ${b.monthlyLimit.toFixed(2)}).`
      );
    }
  }

  // 2. [SOFI] Compromissos da agenda de hoje
  const todayEvents = await db
    .select()
    .from(events)
    .where(
      and(
        gte(events.startAt, `${todayIso}T00:00:00`),
        lte(events.startAt, `${todayIso}T23:59:59`),
        or(eq(events.userId, user.id), eq(events.scope, 'couple'))
      )
    )
    .orderBy(asc(events.startAt));

  // 3. [LUNA] Tarefas pendentes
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

  const sections: string[] = [
    `*Theo*\nBom dia, ${user.name}! ☀️ Aqui está o resumo matinal preparado pela sua equipe:`,
  ];

  // Bloco Martin
  const martinLines: string[] = ['*Martin* (Financeiro)'];
  if (dueBills.length > 0) {
    for (const bill of dueBills) {
      martinLines.push(`• ⚠️ *${bill.title}* (R$ ${bill.amount.toFixed(2)}) vence hoje (${bill.dueDate}).`);
    }
  } else {
    martinLines.push('• Nenhuma conta ou fatura vencendo hoje.');
  }
  if (budgetWarnings.length > 0) {
    martinLines.push(...budgetWarnings);
  }
  sections.push(martinLines.join('\n'));

  // Bloco Sofi
  const sofiLines: string[] = ['*Sofi* (Agenda iOS)'];
  if (todayEvents.length > 0) {
    for (const ev of todayEvents) {
      const time = ev.startAt.includes('T') ? ev.startAt.slice(11, 16) : 'Dia todo';
      sofiLines.push(`• *${time}* — ${ev.title}${ev.scope === 'couple' ? ' 💑' : ''}`);
    }
  } else {
    sofiLines.push('• Sua agenda está livre hoje.');
  }
  sections.push(sofiLines.join('\n'));

  // Bloco Luna
  if (pendingTasks.length > 0) {
    const lunaLines: string[] = ['*Luna* (Tarefas & Prazos)'];
    for (const t of pendingTasks.slice(0, 4)) {
      lunaLines.push(`• ${t.title} _(${t.project})_`);
    }
    sections.push(lunaLines.join('\n'));
  }

  return sections.join('\n\n');
}

/**
 * Executado a cada minuto pelo Cloudflare Cron Trigger:
 * 1. Dispara lembretes vencidos da Sofi
 * 2. Às 08:00 da manhã (horário de Brasília, 11:00 UTC), envia o Resumo Matinal Proativo!
 */
export async function processScheduledJobs(env: Env): Promise<{
  remindersSent: number;
  morningBriefsSent: number;
}> {
  const db = drizzle(env.DB);
  const now = new Date();
  const nowIso = now.toISOString();
  const todayDate = nowIso.slice(0, 10);

  // 1. Lembretes vencidos
  const dueReminders = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.status, 'pending'), lte(reminders.remindAt, nowIso)));

  const allUsers = await db.select().from(users);

  for (const rem of dueReminders) {
    const creator = allUsers.find((u) => u.id === rem.userId);
    const partner = allUsers.find((u) => u.id !== rem.userId);

    const targets: Array<typeof users.$inferSelect> = [];
    if (rem.targetScope === 'self' && creator) {
      targets.push(creator);
    } else if (rem.targetScope === 'partner' && partner) {
      targets.push(partner);
    } else if (rem.targetScope === 'couple') {
      targets.push(...allUsers);
    } else if (creator) {
      targets.push(creator);
    }

    for (const target of targets) {
      const msg =
        rem.targetScope === 'partner' && creator
          ? `*Sofi*\n⏰ Lembrete enviado por ${creator.name}:\n• *${rem.text}*`
          : rem.targetScope === 'couple'
          ? `*Sofi*\n💑 Lembrete do Casal:\n• *${rem.text}*`
          : `*Sofi*\n⏰ Lembrete agendado:\n• *${rem.text}*`;

      await sendWhatsAppText(env, target.phone, msg);
    }

    if (rem.recurrence !== 'none') {
      const nextRemindAt = computeNextOccurrence(rem.remindAt, rem.recurrence);
      await db
        .update(reminders)
        .set({ remindAt: nextRemindAt })
        .where(eq(reminders.id, rem.id));
    } else {
      await db
        .update(reminders)
        .set({ status: 'sent' })
        .where(eq(reminders.id, rem.id));
    }
  }

  // 2. Resumo Matinal Proativo às 08h BRT (11h UTC)
  let morningBriefsSent = 0;
  const utcHour = now.getUTCHours();
  if (utcHour === 11) {
    for (const user of allUsers) {
      if (user.lastMorningBriefDate !== todayDate) {
        const briefText = await buildMorningBriefingForUser(env, user);
        await sendWhatsAppText(env, user.phone, briefText);
        await db
          .update(users)
          .set({ lastMorningBriefDate: todayDate })
          .where(eq(users.id, user.id));
        morningBriefsSent++;
      }
    }
  }

  // 3. Mantém o conector Render acordado (ping a cada 5 minutos)
  if (env.BRIDGE_HEALTH_URL && now.getUTCMinutes() % 5 === 0) {
    try {
      await fetch(env.BRIDGE_HEALTH_URL, { method: 'GET' });
    } catch (err) {
      console.warn('Ping keep-alive no Render falhou:', err);
    }
  }

  return {
    remindersSent: dueReminders.length,
    morningBriefsSent,
  };
}
