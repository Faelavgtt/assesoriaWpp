export interface Env {
  DB: D1Database;
  DRIVE_BUCKET?: R2Bucket;
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  DEFAULT_TIMEZONE?: string;
  WHATSAPP_TOKEN: string;
  WHATSAPP_PHONE_NUMBER_ID: string;
  WHATSAPP_VERIFY_TOKEN: string;
  BRIDGE_HEALTH_URL?: string;
  DASHBOARD_PASSWORD?: string;
}

export type AdvisorName = 'Martin' | 'Sofi' | 'Luna' | 'Rita' | 'Ítalo' | 'Theo';

export type VisualCardType =
  | 'receipt'
  | 'monthly_summary'
  | 'agenda_event'
  | 'tasks_overview'
  | 'invoice_nfse'
  | 'morning_briefing';

export interface VisualCardPayload {
  type: VisualCardType;
  advisor: AdvisorName;
  data: Record<string, unknown>;
}

export interface DocumentAttachment {
  id: number;
  title: string;
  fileName: string;
  mimeType: string;
  r2Key: string;
  summary: string;
}

export interface AssistantResponse {
  replyText: string;
  activeAdvisors: AdvisorName[];
  visualCards: VisualCardPayload[];
  documentsToSend: DocumentAttachment[];
}
