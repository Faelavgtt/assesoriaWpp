import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';

/**
 * Perfis dos usuários (você e seu namorado)
 */
export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  phone: text('phone').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull().default('partner'), // 'primary' | 'partner'
  calendarToken: text('calendar_token').notNull().unique(),
  timezone: text('timezone').notNull().default('America/Sao_Paulo'),
  lastInteractionId: text('last_interaction_id'),
  lastMorningBriefDate: text('last_morning_brief_date'), // YYYY-MM-DD para controle do resumo matinal das 8h
  createdAt: text('created_at').notNull(),
});

/**
 * [SOFI] Agenda & Compromissos (Sincronizados com o Apple Calendar do iOS via feed .ics)
 */
export const events = sqliteTable('events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  scope: text('scope').notNull().default('personal'), // 'personal' | 'couple'
  title: text('title').notNull(),
  description: text('description'),
  location: text('location'),
  startAt: text('start_at').notNull(),
  endAt: text('end_at').notNull(),
  createdAt: text('created_at').notNull(),
});

/**
 * [SOFI] Lembretes ativos disparados no WhatsApp pelo Cron Trigger
 */
export const reminders = sqliteTable('reminders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  targetScope: text('target_scope').notNull().default('self'), // 'self' | 'partner' | 'couple'
  text: text('text').notNull(),
  remindAt: text('remind_at').notNull(),
  recurrence: text('recurrence').notNull().default('none'), // 'none' | 'daily' | 'weekly' | 'monthly'
  status: text('status').notNull().default('pending'), // 'pending' | 'sent' | 'cancelled'
  createdAt: text('created_at').notNull(),
});

/**
 * [MARTIN] Controle Financeiro (Gastos e Entradas individuais ou do casal)
 */
export const transactions = sqliteTable('transactions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  scope: text('scope').notNull().default('personal'), // 'personal' | 'couple'
  type: text('type').notNull().default('expense'), // 'expense' | 'income'
  amount: real('amount').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull().default('Outros'),
  paymentMethod: text('payment_method').notNull().default('Pix'),
  occurredAt: text('occurred_at').notNull(),
  createdAt: text('created_at').notNull(),
});

/**
 * [MARTIN] Limites de Orçamento Mensal por Categoria (dispara alerta ao atingir 80% e 100%)
 */
export const categoryBudgets = sqliteTable('category_budgets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  category: text('category').notNull().unique(), // Ex: 'Alimentação', 'Casa', 'Lazer'
  monthlyLimit: real('monthly_limit').notNull(),
  scope: text('scope').notNull().default('couple'),
  updatedAt: text('updated_at').notNull(),
});

/**
 * [MARTIN] Contas a Pagar / Faturas & Boletos (monitorados no Resumo Matinal)
 */
export const bills = sqliteTable('bills', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  scope: text('scope').notNull().default('couple'), // 'personal' | 'couple'
  title: text('title').notNull(), // Ex: 'Conta de Luz', 'Fatura Nubank', 'Condomínio'
  amount: real('amount').notNull(),
  category: text('category').notNull().default('Casa'),
  dueDate: text('due_date').notNull(), // YYYY-MM-DD
  status: text('status').notNull().default('pending'), // 'pending' | 'paid'
  createdAt: text('created_at').notNull(),
});

/**
 * [LUNA] Gestão de Tarefas com Prazos e Prioridades (individuais ou do casal)
 */
export const tasks = sqliteTable('tasks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  scope: text('scope').notNull().default('couple'), // 'personal' | 'couple'
  title: text('title').notNull(),
  project: text('project').notNull().default('Rotina'), // Ex: 'Casa', 'Trabalho', 'Viagem'
  priority: text('priority').notNull().default('normal'), // 'low' | 'normal' | 'high'
  dueDate: text('due_date'), // YYYY-MM-DD opcional
  done: integer('done', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

/**
 * [LUNA] Listas Compartilhadas do Casal (Compras, Mercado, Filmes, etc.)
 */
export const sharedListItems = sqliteTable('shared_list_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  listName: text('list_name').notNull().default('Compras'),
  itemText: text('item_text').notNull(),
  addedByUserId: integer('added_by_user_id').notNull(),
  done: integer('done', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

/**
 * [LUNA] Drive Inteligente (Metadados e indexação semântica no D1 + Arquivo binário no Cloudflare R2)
 */
export const documents = sqliteTable('documents', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  scope: text('scope').notNull().default('couple'), // 'personal' | 'couple'
  title: text('title').notNull(), // Ex: 'Contrato de Aluguel Apartamento', 'Exame de Sangue Rafa'
  category: text('category').notNull().default('Contratos'), // 'Contratos', 'Saúde', 'Comprovantes', 'Viagem', 'Documentos Pessoais'
  summary: text('summary').notNull(), // Resumo gerado pelo Gemini ao receber o arquivo
  tags: text('tags').notNull(), // Palavras-chave para busca rápida por assunto
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  r2Key: text('r2_key').notNull(), // Chave no Cloudflare R2 (DRIVE_BUCKET)
  whatsappMediaId: text('whatsapp_media_id'), // ID opcional da mídia na Meta
  fileSize: integer('file_size').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

/**
 * [RITA] Fiscal & Faturamento (Notas Fiscais de Serviço NFS-e e Controle MEI/CNPJ)
 */
export const invoices = sqliteTable('invoices', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  invoiceNumber: text('invoice_number').notNull(), // Ex: 'NFSE-2026-0042'
  clientName: text('client_name').notNull(),
  clientDocument: text('client_document'), // CPF ou CNPJ do cliente
  clientEmail: text('client_email'),
  serviceDescription: text('service_description').notNull(),
  amount: real('amount').notNull(),
  taxRatePct: real('tax_rate_pct').notNull().default(6.0), // Alíquota estimada (ex: 6% Simples/MEI)
  taxAmount: real('tax_amount').notNull().default(0),
  status: text('status').notNull().default('issued'), // 'issued' | 'sent' | 'cancelled'
  issuedAt: text('issued_at').notNull(), // YYYY-MM-DD
  createdAt: text('created_at').notNull(),
});

/**
 * Histórico compartilhado do grupo (Rafaela + Ahmed + Assessores)
 * Substitui dependência frágil de previous_interaction_id que expira em 24h
 */
export const chatMessages = sqliteTable('chat_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  role: text('role').notNull(), // 'user' | 'assistant'
  senderName: text('sender_name').notNull(), // 'Rafaela' | 'Ahmed' | 'Equipe'
  content: text('content').notNull(),
  createdAt: text('created_at').notNull(),
});
