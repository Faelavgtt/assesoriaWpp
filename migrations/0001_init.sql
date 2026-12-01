-- Migração Completa: Equipe Meu Assessor (Martin, Sofi, Luna, Rita, Ítalo, Theo)

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'partner',
  calendar_token TEXT NOT NULL UNIQUE,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  last_interaction_id TEXT,
  last_morning_brief_date TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'personal',
  title TEXT NOT NULL,
  description TEXT,
  location TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  target_scope TEXT NOT NULL DEFAULT 'self',
  text TEXT NOT NULL,
  remind_at TEXT NOT NULL,
  recurrence TEXT NOT NULL DEFAULT 'none',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'personal',
  type TEXT NOT NULL DEFAULT 'expense',
  amount REAL NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Outros',
  payment_method TEXT NOT NULL DEFAULT 'Pix',
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS category_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL UNIQUE,
  monthly_limit REAL NOT NULL,
  scope TEXT NOT NULL DEFAULT 'couple',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'couple',
  title TEXT NOT NULL,
  amount REAL NOT NULL,
  category TEXT NOT NULL DEFAULT 'Casa',
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'couple',
  title TEXT NOT NULL,
  project TEXT NOT NULL DEFAULT 'Rotina',
  priority TEXT NOT NULL DEFAULT 'normal',
  due_date TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shared_list_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  list_name TEXT NOT NULL DEFAULT 'Compras',
  item_text TEXT NOT NULL,
  added_by_user_id INTEGER NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL DEFAULT 'couple',
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Contratos',
  summary TEXT NOT NULL,
  tags TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  whatsapp_media_id TEXT,
  file_size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  invoice_number TEXT NOT NULL,
  client_name TEXT NOT NULL,
  client_document TEXT,
  client_email TEXT,
  service_description TEXT NOT NULL,
  amount REAL NOT NULL,
  tax_rate_pct REAL NOT NULL DEFAULT 6.0,
  tax_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reminders_status_remind_at ON reminders(status, remind_at);
CREATE INDEX IF NOT EXISTS idx_events_start_at ON events(start_at);
CREATE INDEX IF NOT EXISTS idx_transactions_occurred_at ON transactions(occurred_at);
CREATE INDEX IF NOT EXISTS idx_bills_due_date ON bills(status, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_done_due ON tasks(done, due_date);
CREATE INDEX IF NOT EXISTS idx_documents_tags ON documents(title, tags);
CREATE INDEX IF NOT EXISTS idx_invoices_issued_at ON invoices(issued_at);
