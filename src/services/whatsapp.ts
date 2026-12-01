import type { Env } from '../types';

const GRAPH_API_BASE = 'https://graph.facebook.com/v22.0';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Normaliza números de telefone brasileiros (adiciona o 9º dígito após o DDD caso a Meta envie o wa_id antigo de 12 dígitos: 55 + DDD + 8 dígitos)
 */
export function normalizeBrazilWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length === 12) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    return `55${ddd}9${rest}`;
  }
  return digits;
}

/**
 * Envia uma mensagem de texto:
 * - Se BRIDGE_HEALTH_URL estiver configurado (Render Baileys), envia direto pelo conector no grupo "Meu Assessor"
 * - Caso contrário, usa a API Oficial da Meta (WhatsApp Cloud API)
 */
export async function sendWhatsAppText(
  env: Env,
  toPhone: string,
  text: string
): Promise<void> {
  if (env.BRIDGE_HEALTH_URL) {
    const bridgeBase = env.BRIDGE_HEALTH_URL.replace(/\/health\/?$/, '');
    const secret = env.WHATSAPP_VERIFY_TOKEN || 'assessoria-casal-secret-token';
    const res = await fetch(`${bridgeBase}/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-bridge-secret': secret,
      },
      body: JSON.stringify({
        toPhone: normalizeBrazilWhatsAppPhone(toPhone),
        text,
        preferGroup: true,
      }),
    });
    if (!res.ok) {
      console.error('Erro ao enviar mensagem via Render Bridge:', await res.text());
    }
    return;
  }

  const targetPhone = normalizeBrazilWhatsAppPhone(toPhone);
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    console.log(`[DEV WhatsApp -> ${targetPhone}]:\n${text}`);
    return;
  }

  const res = await fetch(
    `${GRAPH_API_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: targetPhone,
        type: 'text',
        text: { preview_url: false, body: text },
      }),
    }
  );

  if (!res.ok) {
    console.error('Erro ao enviar texto WhatsApp:', await res.text());
  }
}

/**
 * Faz upload de um buffer PNG na API da Meta e envia a imagem na conversa
 */
export async function sendWhatsAppImageBuffer(
  env: Env,
  toPhone: string,
  pngBuffer: ArrayBuffer,
  caption?: string
): Promise<void> {
  const targetPhone = normalizeBrazilWhatsAppPhone(toPhone);
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    console.log(
      `[DEV WhatsApp Imagem -> ${targetPhone}] (${pngBuffer.byteLength} bytes) Legenda: ${caption || ''}`
    );
    return;
  }

  const formData = new FormData();
  formData.append('messaging_product', 'whatsapp');
  formData.append(
    'file',
    new Blob([pngBuffer], { type: 'image/png' }),
    'card-assessor.png'
  );

  const uploadRes = await fetch(
    `${GRAPH_API_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/media`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      body: formData,
    }
  );

  if (!uploadRes.ok) {
    console.error('Erro no upload de imagem WhatsApp:', await uploadRes.text());
    if (caption) await sendWhatsAppText(env, toPhone, caption);
    return;
  }

  const uploadJson = (await uploadRes.json()) as { id?: string };
  if (!uploadJson.id) return;

  await fetch(`${GRAPH_API_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: targetPhone,
      type: 'image',
      image: {
        id: uploadJson.id,
        ...(caption ? { caption } : {}),
      },
    }),
  });
}

/**
 * [LUNA - Drive Inteligente] Envia um arquivo PDF ou documento guardado no Cloudflare R2 direto no WhatsApp
 */
export async function sendWhatsAppDocumentBuffer(
  env: Env,
  toPhone: string,
  fileBuffer: ArrayBuffer,
  fileName: string,
  mimeType: string,
  caption?: string
): Promise<void> {
  const targetPhone = normalizeBrazilWhatsAppPhone(toPhone);
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    console.log(
      `[DEV WhatsApp Documento -> ${targetPhone}] ${fileName} (${fileBuffer.byteLength} bytes)`
    );
    return;
  }

  const formData = new FormData();
  formData.append('messaging_product', 'whatsapp');
  formData.append(
    'file',
    new Blob([fileBuffer], { type: mimeType || 'application/pdf' }),
    fileName
  );

  const uploadRes = await fetch(
    `${GRAPH_API_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/media`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
      body: formData,
    }
  );

  if (!uploadRes.ok) {
    console.error('Erro no upload de documento WhatsApp:', await uploadRes.text());
    return;
  }

  const uploadJson = (await uploadRes.json()) as { id?: string };
  if (!uploadJson.id) return;

  await fetch(`${GRAPH_API_BASE}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: targetPhone,
      type: 'document',
      document: {
        id: uploadJson.id,
        filename: fileName,
        ...(caption ? { caption } : {}),
      },
    }),
  });
}

/**
 * Baixa áudio (.ogg), imagem ou documento (PDF/planilha) enviado no WhatsApp
 */
export async function downloadWhatsAppMedia(
  env: Env,
  mediaId: string
): Promise<{ buffer: ArrayBuffer; base64: string; mimeType: string } | null> {
  if (!env.WHATSAPP_TOKEN) return null;

  const metaRes = await fetch(`${GRAPH_API_BASE}/${mediaId}`, {
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
  });
  if (!metaRes.ok) return null;

  const metaData = (await metaRes.json()) as { url?: string; mime_type?: string };
  if (!metaData.url) return null;

  const binRes = await fetch(metaData.url, {
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
  });
  if (!binRes.ok) return null;

  const buffer = await binRes.arrayBuffer();
  return {
    buffer,
    base64: arrayBufferToBase64(buffer),
    mimeType: (metaData.mime_type || 'application/octet-stream').split(';')[0].trim(),
  };
}
