import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import { eq } from 'drizzle-orm';
import { users, transactions, bills, reminders, events, tasks, invoices } from './db/schema';
import { processAssistantTurn, type IncomingMedia } from './ai/gemini';
import { renderVisualCardResponse } from './services/cards';
import { getDashboardData, renderPwaDashboardHtml } from './services/dashboard';
import {
  clearSessionCookie,
  createSessionCookie,
  isDashboardAuthenticated,
  renderLoginHtml,
} from './services/auth';
import { generateIosCalendarFeed } from './services/ical';
import { buildMorningBriefingForUser, processScheduledJobs } from './services/scheduler';
import {
  downloadWhatsAppMedia,
  sendWhatsAppDocumentBuffer,
  sendWhatsAppImageBuffer,
  sendWhatsAppText,
} from './services/whatsapp';
import type { Env } from './types';

const app = new Hono<{ Bindings: Env }>();

async function getOrCreateUser(
  dbBinding: D1Database,
  phone: string,
  nameHint?: string,
  defaultTimezone = 'America/Sao_Paulo'
) {
  const db = drizzle(dbBinding);
  const existing = await db.select().from(users).where(eq(users.phone, phone));
  if (existing[0]) return existing[0];

  const token = crypto.randomUUID().replace(/-/g, '');
  const created = await db
    .insert(users)
    .values({
      phone,
      name: nameHint || `Usuário ${phone.slice(-4)}`,
      role: 'partner',
      calendarToken: token,
      timezone: defaultTimezone,
      createdAt: new Date().toISOString(),
    })
    .returning();

  return created[0];
}

/**
 * Rota principal & Mapa da Equipe de Assessores
 */
app.get('/', (c) => {
  return c.json({
    service: 'Meu Assessor • Equipe de IA no WhatsApp (Martin, Sofi, Luna, Rita, Ítalo e Theo)',
    status: 'online',
    team: {
      Martin: 'Diretor Financeiro (Gastos, Entradas, Limites 80%, Contas e Cards Donut)',
      Sofi: 'Secretária Executiva (Agenda iOS .ics, Lembretes no WhatsApp)',
      Luna: 'Tarefas, Listas do Casal e Drive Inteligente (Cloudflare R2)',
      Rita: 'Fiscal & Faturamento (Emissão e Controle de NFS-e)',
      Ítalo: 'Pesquisa de Preços, Viagens e Comparativos',
      Theo: 'Coordenador da Operação & Resumo Matinal às 8h',
    },
    endpoints: {
      pwaApp: '/app (Painel Web & App PWA para iOS)',
      dashboardApi: '/api/dashboard (JSON em tempo real)',
      webhookMeta: '/webhook (GET & POST - Texto, Áudio, Foto e PDF)',
      iosCalendarFeed: '/calendar/:token.ics (Assinatura no Apple Calendar)',
      cardPreviews: {
        martinReceipt: '/cards/preview/receipt',
        martinSummary: '/cards/preview/summary',
        sofiAgenda: '/cards/preview/agenda',
        lunaTasks: '/cards/preview/tasks',
        ritaInvoice: '/cards/preview/invoice',
      },
      simulateChat: '/dev/chat (POST)',
      simulateMorningBrief: '/dev/morning-brief (GET)',
    },
  });
});

/**
 * Middleware de segurança: protege o Painel (/app) e todas as APIs manuais (/api/*)
 * (exceto /api/bridge/auth que usa x-bridge-secret próprio)
 */
app.use('/api/*', async (c, next) => {
  if (
    c.req.path === '/api/bridge/auth' ||
    c.req.path === '/api/bridge/render-card'
  ) {
    return await next();
  }
  const ok = await isDashboardAuthenticated(c.env, c.req.header('cookie'));
  if (!ok) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  return await next();
});

/**
 * Login / Logout e Painel Web & App PWA para iOS (/app e /manifest.json)
 */
app.get('/app/login', async (c) => {
  const ok = await isDashboardAuthenticated(c.env, c.req.header('cookie'));
  if (ok) return c.redirect('/app');
  return c.html(renderLoginHtml());
});

app.post('/app/login', async (c) => {
  const form = await c.req.parseBody();
  const provided = String(form.password || '');
  const expected = c.env.DASHBOARD_PASSWORD || '';

  if (!expected || provided !== expected) {
    return c.html(renderLoginHtml('Senha incorreta. Tente novamente.'), 401);
  }

  const cookie = await createSessionCookie(c.env);
  return new Response(null, {
    status: 302,
    headers: {
      Location: '/app',
      'Set-Cookie': cookie,
    },
  });
});

app.get('/app/logout', () => {
  return new Response(null, {
    status: 302,
    headers: {
      Location: '/app/login',
      'Set-Cookie': clearSessionCookie(),
    },
  });
});

app.get('/app', async (c) => {
  const ok = await isDashboardAuthenticated(c.env, c.req.header('cookie'));
  if (!ok) return c.redirect('/app/login');
  return new Response(renderPwaDashboardHtml(), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
});

app.get('/privacy', (c) => {
  return c.html(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><title>Política de Privacidade • Meu Assessor</title></head>
<body style="font-family: sans-serif; max-width: 720px; margin: 40px auto; line-height: 1.6; color: #222; padding: 0 20px;">
  <h1>Política de Privacidade e Termos de Uso • Meu Assessor</h1>
  <p>O <strong>Meu Assessor</strong> é um assistente pessoal privado via WhatsApp operado em conformidade com a LGPD (Lei Geral de Proteção de Dados - Lei nº 13.709/2018).</p>
  <h2>1. Coleta e Uso de Dados</h2>
  <p>Coletamos apenas as mensagens, lembretes, eventos de calendário e registros financeiros enviados voluntariamente pelos usuários autorizados via WhatsApp para organização pessoal e familiar.</p>
  <h2>2. Armazenamento e Segurança</h2>
  <p>Os dados são armazenados de forma criptografada na infraestrutura da Cloudflare (Cloudflare D1 e R2) e jamais são vendidos ou compartilhados com terceiros para fins publicitários.</p>
  <h2>3. Exclusão de Dados</h2>
  <p>O usuário pode solicitar a exclusão integral de seus registros a qualquer momento enviando o comando de exclusão pelo próprio WhatsApp ou entrando em contato pelo e-mail do administrador.</p>
</body>
</html>`);
});

app.get('/manifest.json', (c) => {
  return c.json({
    name: 'Meu Assessor • Equipe de IA',
    short_name: 'Meu Assessor',
    start_url: '/app',
    display: 'standalone',
    background_color: '#F4F5F8',
    theme_color: '#FFFFFF',
  });
});

app.get('/api/dashboard', async (c) => {
  const data = await getDashboardData(c.env);
  return c.json(data);
});

/**
 * Lançamento rápido direto pelo painel nas Contas Individuais (Banco da Rafaela ou Banco do Ahmed)
 */
app.post('/api/individual/entry', async (c) => {
  const body = (await c.req.json()) as {
    owner: 'Rafaela' | 'Ahmed';
    kind: 'expense' | 'income' | 'bill';
    description: string;
    amount: number;
    category?: string;
    paymentMethod?: string;
    date?: string;
  };

  const db = drizzle(c.env.DB);
  const allUsers = await db.select().from(users);
  let targetUser = allUsers.find(
    (u) => u.name.toLowerCase() === String(body.owner || '').toLowerCase()
  );

  if (!targetUser) {
    const defaultPhone = body.owner === 'Rafaela' ? '556791939487' : '554598238892';
    targetUser = await getOrCreateUser(
      c.env.DB,
      defaultPhone,
      body.owner,
      c.env.DEFAULT_TIMEZONE
    );
  }

  const nowIso = new Date().toISOString();
  const dateStr = body.date || nowIso.slice(0, 10);

  if (body.kind === 'bill') {
    const inserted = await db
      .insert(bills)
      .values({
        userId: targetUser.id,
        scope: 'personal',
        title: body.description || 'Conta individual',
        amount: Number(body.amount || 0),
        category: body.category || 'Outros',
        dueDate: dateStr,
        status: 'pending',
        createdAt: nowIso,
      })
      .returning();
    return c.json({ ok: true, kind: 'bill', item: inserted[0] });
  }

  const inserted = await db
    .insert(transactions)
    .values({
      userId: targetUser.id,
      scope: 'personal',
      type: body.kind === 'income' ? 'income' : 'expense',
      amount: Number(body.amount || 0),
      description: body.description || 'Lançamento individual',
      category: body.category || 'Outros',
      paymentMethod: body.paymentMethod || 'Pix',
      occurredAt: dateStr,
      createdAt: nowIso,
    })
    .returning();

  return c.json({ ok: true, kind: body.kind, item: inserted[0] });
});

app.post('/api/individual/bills/:id/pay', async (c) => {
  const id = Number(c.req.param('id'));
  if (!id) return c.json({ ok: false }, 400);
  const db = drizzle(c.env.DB);
  await db.update(bills).set({ status: 'paid' }).where(eq(bills.id, id));
  return c.json({ ok: true });
});

app.delete('/api/individual/bills/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!id) return c.json({ ok: false }, 400);
  const db = drizzle(c.env.DB);
  await db.delete(bills).where(eq(bills.id, id));
  return c.json({ ok: true });
});

/**
 * Endpoints manuais completos do Painel (/app) para editar, mover de dono e excluir qualquer item
 */
async function resolveOwnerIdByName(
  env: Env,
  owner?: string
): Promise<{ userId: number; scope: 'personal' | 'couple' }> {
  const db = drizzle(env.DB);
  const allUsers = await db.select().from(users);
  if (!owner || owner === 'Casal') {
    const first = allUsers[0] || (await getOrCreateUser(env.DB, '556791939487', 'Rafaela', env.DEFAULT_TIMEZONE));
    return { userId: first.id, scope: 'couple' };
  }
  const found = allUsers.find((u) => u.name.toLowerCase().includes(owner.toLowerCase()));
  if (found) return { userId: found.id, scope: 'personal' };
  const phone = owner.toLowerCase().includes('rafa') ? '556791939487' : '554598238892';
  const created = await getOrCreateUser(env.DB, phone, owner, env.DEFAULT_TIMEZONE);
  return { userId: created.id, scope: 'personal' };
}

app.put('/api/transactions/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const body = (await c.req.json()) as any;
  const db = drizzle(c.env.DB);
  const updates: Record<string, unknown> = {};
  if (body.description !== undefined) updates.description = String(body.description);
  if (body.amount !== undefined) updates.amount = Number(body.amount);
  if (body.category !== undefined) updates.category = String(body.category);
  if (body.paymentMethod !== undefined) updates.paymentMethod = String(body.paymentMethod);
  if (body.occurredAt !== undefined) updates.occurredAt = String(body.occurredAt);
  if (body.type !== undefined) updates.type = String(body.type);
  if (body.owner !== undefined) {
    const resolved = await resolveOwnerIdByName(c.env, body.owner);
    updates.userId = resolved.userId;
    updates.scope = resolved.scope;
  }
  await db.update(transactions).set(updates).where(eq(transactions.id, id));
  return c.json({ ok: true });
});

app.delete('/api/transactions/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = drizzle(c.env.DB);
  await db.delete(transactions).where(eq(transactions.id, id));
  return c.json({ ok: true });
});

app.put('/api/bills/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const body = (await c.req.json()) as any;
  const db = drizzle(c.env.DB);
  const updates: Record<string, unknown> = {};
  if (body.title !== undefined) updates.title = String(body.title);
  if (body.amount !== undefined) updates.amount = Number(body.amount);
  if (body.dueDate !== undefined) updates.dueDate = String(body.dueDate);
  if (body.category !== undefined) updates.category = String(body.category);
  if (body.status !== undefined) updates.status = String(body.status);
  if (body.owner !== undefined) {
    const resolved = await resolveOwnerIdByName(c.env, body.owner);
    updates.userId = resolved.userId;
    updates.scope = resolved.scope;
  }
  await db.update(bills).set(updates).where(eq(bills.id, id));
  return c.json({ ok: true });
});

app.post('/api/reminders', async (c) => {
  const body = (await c.req.json()) as any;
  const db = drizzle(c.env.DB);
  const resolved = await resolveOwnerIdByName(c.env, body.owner || 'Rafaela');
  await db.insert(reminders).values({
    userId: resolved.userId,
    targetScope: body.owner === 'Casal' ? 'couple' : 'self',
    text: String(body.text || 'Lembrete'),
    remindAt: String(body.remindAt),
    recurrence: String(body.recurrence || 'none'),
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
  return c.json({ ok: true });
});

app.put('/api/reminders/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const body = (await c.req.json()) as any;
  const db = drizzle(c.env.DB);
  const updates: Record<string, unknown> = {};
  if (body.text !== undefined) updates.text = String(body.text);
  if (body.remindAt !== undefined) updates.remindAt = String(body.remindAt);
  if (body.recurrence !== undefined) updates.recurrence = String(body.recurrence);
  if (body.status !== undefined) updates.status = String(body.status);
  await db.update(reminders).set(updates).where(eq(reminders.id, id));
  return c.json({ ok: true });
});

app.delete('/api/reminders/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = drizzle(c.env.DB);
  await db.delete(reminders).where(eq(reminders.id, id));
  return c.json({ ok: true });
});

app.post('/api/events', async (c) => {
  const body = (await c.req.json()) as any;
  const db = drizzle(c.env.DB);
  const resolved = await resolveOwnerIdByName(c.env, body.owner || 'Casal');
  await db.insert(events).values({
    userId: resolved.userId,
    scope: resolved.scope,
    title: String(body.title || 'Compromisso'),
    location: body.location ? String(body.location) : null,
    startAt: String(body.startAt),
    endAt: String(body.endAt || body.startAt),
    createdAt: new Date().toISOString(),
  });
  return c.json({ ok: true });
});

app.delete('/api/events/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = drizzle(c.env.DB);
  await db.delete(events).where(eq(events.id, id));
  return c.json({ ok: true });
});

app.post('/api/tasks', async (c) => {
  const body = (await c.req.json()) as any;
  const db = drizzle(c.env.DB);
  const resolved = await resolveOwnerIdByName(c.env, body.owner || 'Casal');
  await db.insert(tasks).values({
    userId: resolved.userId,
    scope: resolved.scope,
    title: String(body.title || 'Tarefa'),
    project: String(body.project || 'Rotina'),
    priority: String(body.priority || 'normal'),
    dueDate: body.dueDate || null,
    done: false,
    createdAt: new Date().toISOString(),
  });
  return c.json({ ok: true });
});

app.post('/api/tasks/:id/toggle', async (c) => {
  const id = Number(c.req.param('id'));
  const db = drizzle(c.env.DB);
  const found = await db.select().from(tasks).where(eq(tasks.id, id));
  if (found[0]) {
    await db.update(tasks).set({ done: !found[0].done }).where(eq(tasks.id, id));
  }
  return c.json({ ok: true });
});

app.delete('/api/tasks/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = drizzle(c.env.DB);
  await db.delete(tasks).where(eq(tasks.id, id));
  return c.json({ ok: true });
});

app.delete('/api/invoices/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = drizzle(c.env.DB);
  await db.delete(invoices).where(eq(invoices.id, id));
  return c.json({ ok: true });
});

/**
 * Persistência da sessão Baileys (.wa_auth) no Cloudflare R2
 * Protegida por header x-bridge-secret (usa WHATSAPP_VERIFY_TOKEN)
 */
const BRIDGE_AUTH_R2_KEY = 'bridge/wa_auth_snapshot.json';

function isBridgeAuthorized(c: { req: { header: (name: string) => string | undefined }; env: Env }): boolean {
  const expected = c.env.WHATSAPP_VERIFY_TOKEN || 'assessoria-casal-secret-token';
  const provided = c.req.header('x-bridge-secret');
  return Boolean(provided && provided === expected);
}

app.get('/api/bridge/auth', async (c) => {
  if (!isBridgeAuthorized(c)) return c.text('Unauthorized', 401);
  if (!c.env.DRIVE_BUCKET) return c.json({ files: {} });

  const obj = await c.env.DRIVE_BUCKET.get(BRIDGE_AUTH_R2_KEY);
  if (!obj) return c.json({ files: {} });

  const text = await obj.text();
  return new Response(text, {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});

app.put('/api/bridge/auth', async (c) => {
  if (!isBridgeAuthorized(c)) return c.text('Unauthorized', 401);
  if (!c.env.DRIVE_BUCKET) return c.json({ ok: false, reason: 'no_r2' }, 500);

  const bodyText = await c.req.text();
  await c.env.DRIVE_BUCKET.put(BRIDGE_AUTH_R2_KEY, bodyText, {
    httpMetadata: { contentType: 'application/json' },
  });
  return c.json({ ok: true });
});

/**
 * Rota dedicada para renderizar 1 Card Visual em PNG binário puro (evita estourar limite de CPU no /dev/chat)
 */
app.post('/api/bridge/render-card', async (c) => {
  if (!isBridgeAuthorized(c)) return c.text('Unauthorized', 401);
  try {
    const card = (await c.req.json()) as any;
    return await renderVisualCardResponse(card);
  } catch (err: any) {
    console.error('Erro em /api/bridge/render-card:', err);
    return c.json({ error: err?.message || String(err) }, 500);
  }
});

/**
 * 1. Verificação do Webhook Oficial da Meta (WhatsApp Cloud API)
 */
app.get('/webhook', (c) => {
  const mode = c.req.query('hub.mode');
  const token = c.req.query('hub.verify_token');
  const challenge = c.req.query('hub.challenge');

  if (mode === 'subscribe' && token === c.env.WHATSAPP_VERIFY_TOKEN) {
    return c.text(challenge || '', 200);
  }
  return c.text('Forbidden', 403);
});

/**
 * 2. Recebimento de Mensagens (Texto, Áudio, Fotos de Comprovantes e PDFs/Contratos para o Drive Inteligente)
 */
app.post('/webhook', async (c) => {
  const body = (await c.req.json()) as any;
  const entry = body?.entry?.[0];
  const change = entry?.changes?.[0]?.value;

  // Registra status de entrega/falha enviado pela Meta para diagnóstico
  if (change?.statuses?.[0]) {
    const st = change.statuses[0];
    console.log('META_MESSAGE_STATUS:', JSON.stringify(st));
    await c.env.DB.prepare('INSERT INTO webhook_logs (payload, created_at) VALUES (?, ?)')
      .bind(JSON.stringify(st), new Date().toISOString())
      .run();
  }

  const message = change?.messages?.[0];

  if (!message) {
    return c.json({ status: 'ignored' }, 200);
  }

  const fromPhone = String(message.from);
  const profileName = change?.contacts?.[0]?.profile?.name || undefined;
  const user = await getOrCreateUser(
    c.env.DB,
    fromPhone,
    profileName,
    c.env.DEFAULT_TIMEZONE
  );

  let textContent = '';
  let incomingMedia: IncomingMedia | undefined;

  if (message.type === 'text') {
    textContent = message.text?.body || '';
  } else if (message.type === 'audio' && message.audio?.id) {
    const media = await downloadWhatsAppMedia(c.env, message.audio.id);
    if (media) {
      incomingMedia = {
        type: 'audio',
        base64: media.base64,
        mimeType: media.mimeType,
        whatsappMediaId: message.audio.id,
      };
    }
  } else if (message.type === 'image' && message.image?.id) {
    textContent = message.image?.caption || '';
    const media = await downloadWhatsAppMedia(c.env, message.image.id);
    if (media) {
      const r2Key = `drive/${user.id}/${Date.now()}-image.jpg`;
      if (c.env.DRIVE_BUCKET) {
        await c.env.DRIVE_BUCKET.put(r2Key, media.buffer, {
          httpMetadata: { contentType: media.mimeType },
        });
      }
      incomingMedia = {
        type: 'image',
        base64: media.base64,
        mimeType: media.mimeType,
        fileName: 'imagem-whatsapp.jpg',
        r2Key,
        fileSize: media.buffer.byteLength,
        whatsappMediaId: message.image.id,
      };
    }
  } else if (message.type === 'document' && message.document?.id) {
    textContent = message.document?.caption || '';
    const fileName = message.document?.filename || 'documento.pdf';
    const media = await downloadWhatsAppMedia(c.env, message.document.id);
    if (media) {
      const r2Key = `drive/${user.id}/${Date.now()}-${fileName}`;
      if (c.env.DRIVE_BUCKET) {
        await c.env.DRIVE_BUCKET.put(r2Key, media.buffer, {
          httpMetadata: { contentType: media.mimeType },
        });
      }
      incomingMedia = {
        type: 'document',
        base64: media.base64,
        mimeType: media.mimeType,
        fileName,
        r2Key,
        fileSize: media.buffer.byteLength,
        whatsappMediaId: message.document.id,
      };
    }
  } else {
    await sendWhatsAppText(
      c.env,
      fromPhone,
      '*Theo*\nEu e a equipe entendemos *texto*, *áudio*, *fotos de comprovantes* e *arquivos PDF/documentos*! 😊'
    );
    return c.json({ status: 'unsupported_type' }, 200);
  }

  c.executionCtx.waitUntil(
    (async () => {
      try {
        const result = await processAssistantTurn(
          c.env,
          user,
          textContent,
          incomingMedia
        );

        // 1. Envia a resposta assinada pelo assessor (Martin, Sofi, Luna, Rita, Ítalo ou Theo)
        await sendWhatsAppText(c.env, fromPhone, result.replyText);

        // 2. Envia os Cards Visuais em PNG gerados pelos especialistas
        for (const card of result.visualCards) {
          const imgResponse = await renderVisualCardResponse(card);
          const pngBuffer = await imgResponse.arrayBuffer();
          await sendWhatsAppImageBuffer(c.env, fromPhone, pngBuffer);
        }

        // 3. Se a Luna resgatou um documento do Drive Inteligente (R2), envia o PDF direto no WhatsApp
        if (c.env.DRIVE_BUCKET && result.documentsToSend.length > 0) {
          for (const doc of result.documentsToSend) {
            const obj = await c.env.DRIVE_BUCKET.get(doc.r2Key);
            if (obj) {
              const buf = await obj.arrayBuffer();
              await sendWhatsAppDocumentBuffer(
                c.env,
                fromPhone,
                buf,
                doc.fileName,
                doc.mimeType,
                `📄 ${doc.title}`
              );
            }
          }
        }
      } catch (err) {
        console.error('Erro ao processar mensagem na equipe de IA:', err);
        await sendWhatsAppText(
          c.env,
          fromPhone,
          '*Theo*\nOps! Tivemos uma instabilidade rápida ao processar seu pedido. Pode tentar novamente?'
        );
      }
    })()
  );

  return c.json({ status: 'processing' }, 200);
});

/**
 * 3. Feed de Assinatura Nativa do Apple Calendar para iOS (.ics)
 */
app.get('/calendar/:filename', async (c) => {
  const filename = c.req.param('filename');
  const token = filename.replace(/\.ics$/i, '');

  const icsContent = await generateIosCalendarFeed(c.env.DB, token);
  if (!icsContent) {
    return c.text('Calendário não encontrado', 404);
  }

  return new Response(icsContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="meu-assessor.ics"',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
});

/**
 * 4. Previews dos 5 Cards Visuais em PNG (Martin, Sofi, Luna e Rita)
 */
app.get('/cards/preview/receipt', async () => {
  return await renderVisualCardResponse({
    type: 'receipt',
    advisor: 'Martin',
    data: {
      type: 'expense',
      amount: 84.9,
      description: 'Mercado',
      category: 'Alimentação',
      paymentMethod: 'Débito',
      scope: 'couple',
      occurredAt: new Date().toISOString().slice(0, 10),
    },
  });
});

app.get('/cards/preview/summary', async () => {
  return await renderVisualCardResponse({
    type: 'monthly_summary',
    advisor: 'Martin',
    data: {
      yearMonth: '2026-11',
      totalIncome: 6200.0,
      totalExpense: 2847.3,
      balance: 3352.7,
      byCategory: {
        Casa: 1470.0,
        Alimentação: 704.9,
        Transporte: 320.0,
        Outros: 352.4,
      },
      latestTransaction: {
        type: 'expense',
        amount: 84.9,
        description: 'Mercado',
        category: 'Alimentação',
      },
      scope: 'couple',
    },
  });
});

app.get('/cards/preview/agenda', async () => {
  return await renderVisualCardResponse({
    type: 'agenda_event',
    advisor: 'Sofi',
    data: {
      newEvent: {
        title: 'Consulta Dentista',
        startAt: `${new Date().toISOString().slice(0, 10)}T15:00:00`,
        location: 'Clínica Sorriso • Sala 402',
        scope: 'personal',
      },
      autoReminderCreated: true,
    },
  });
});

app.get('/cards/preview/tasks', async () => {
  return await renderVisualCardResponse({
    type: 'tasks_overview',
    advisor: 'Luna',
    data: {
      tasks: [
        { title: 'Revisar contrato do apartamento', project: 'Moradia', priority: 'high' },
        { title: 'Renovar seguro do carro', project: 'Rotina', priority: 'normal' },
        { title: 'Comprar passagens de férias', project: 'Viagem', priority: 'normal' },
      ],
    },
  });
});

app.get('/cards/preview/invoice', async () => {
  return await renderVisualCardResponse({
    type: 'invoice_nfse',
    advisor: 'Rita',
    data: {
      invoice: {
        invoiceNumber: 'NFSE-2026-0042',
        clientName: 'Tech Solutions Ltda',
        serviceDescription: 'Consultoria & Desenvolvimento',
        amount: 4500.0,
        taxAmount: 270.0,
        issuedAt: new Date().toISOString().slice(0, 10),
      },
    },
  });
});

/**
 * 5. Simulação Local de Conversa e Resumo Matinal
 */
app.post('/dev/chat', async (c) => {
  try {
    const body = (await c.req.json()) as {
      phone?: string;
      name?: string;
      text: string;
      media?: IncomingMedia;
      includeCardPngBase64?: boolean;
    };

    const phone = body.phone || '556791939487';
    const user = await getOrCreateUser(
      c.env.DB,
      phone,
      body.name || 'Rafaela',
      c.env.DEFAULT_TIMEZONE
    );

    // Se vier mídia de documento/imagem pela bridge QR Code, salva no R2 do Drive Inteligente
    let mediaToProcess = body.media;
    if (mediaToProcess && (mediaToProcess.type === 'document' || mediaToProcess.type === 'image')) {
      const ext = mediaToProcess.type === 'document' ? 'pdf' : 'jpg';
      const fileName = mediaToProcess.fileName || `arquivo-${Date.now()}.${ext}`;
      const r2Key = `drive/${user.id}/${Date.now()}-${fileName}`;
      const binStr = atob(mediaToProcess.base64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      if (c.env.DRIVE_BUCKET) {
        await c.env.DRIVE_BUCKET.put(r2Key, bytes.buffer, {
          httpMetadata: { contentType: mediaToProcess.mimeType },
        });
      }
      mediaToProcess = {
        ...mediaToProcess,
        fileName,
        r2Key,
        fileSize: bytes.byteLength,
      };
    }

    const result = await processAssistantTurn(c.env, user, body.text, mediaToProcess);

    // Se solicitado pela Bridge QR Code, renderiza os Cards Visuais com try/catch isolado
    // (assim uma falha no PNG NUNCA impede a mensagem de confirmação de chegar no WhatsApp!)
    const renderedCardsBase64: Array<{ type: string; advisor: string; pngBase64: string }> = [];
    if (body.includeCardPngBase64 && result.visualCards.length > 0) {
      for (const card of result.visualCards) {
        try {
          const imgRes = await renderVisualCardResponse(card);
          const buf = await imgRes.arrayBuffer();
          let binary = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          renderedCardsBase64.push({
            type: card.type,
            advisor: card.advisor,
            pngBase64: btoa(binary),
          });
        } catch (cardErr) {
          console.error(`Erro ao renderizar card ${card.type} (texto será enviado normalmente):`, cardErr);
        }
      }
    }

    const renderedDocumentsBase64: Array<{
      title: string;
      fileName: string;
      mimeType: string;
      base64: string;
    }> = [];
    if (body.includeCardPngBase64 && c.env.DRIVE_BUCKET && result.documentsToSend.length > 0) {
      for (const doc of result.documentsToSend) {
        const obj = await c.env.DRIVE_BUCKET.get(doc.r2Key);
        if (obj) {
          const buf = await obj.arrayBuffer();
          let binary = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          renderedDocumentsBase64.push({
            title: doc.title,
            fileName: doc.fileName,
            mimeType: doc.mimeType,
            base64: btoa(binary),
          });
        }
      }
    }

    return c.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        iosCalendarUrl: `/calendar/${user.calendarToken}.ics`,
      },
      ...result,
      renderedCardsBase64,
      renderedDocumentsBase64,
    });
  } catch (err: any) {
    console.error('Erro em /dev/chat:', err);
    return c.json(
      {
        error: true,
        message: err?.message || String(err),
        stack: err?.stack,
      },
      500
    );
  }
});

app.get('/dev/morning-brief', async (c) => {
  const user = await getOrCreateUser(
    c.env.DB,
    '5511999999999',
    'Você',
    c.env.DEFAULT_TIMEZONE
  );
  const briefing = await buildMorningBriefingForUser(c.env, user);
  return c.json({ briefing });
});

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ) {
    ctx.waitUntil(processScheduledJobs(env));
  },
};
