import type { Env } from '../types';

const COOKIE_NAME = 'meu_assessor_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 dias

async function hmacSign(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getSigningSecret(env: Env): string {
  return `${env.DASHBOARD_PASSWORD || ''}:${env.WHATSAPP_VERIFY_TOKEN || 'assessor-salt'}`;
}

export function getCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export async function createSessionCookie(env: Env): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `auth.${exp}`;
  const sig = await hmacSign(getSigningSecret(env), payload);
  const token = `${payload}.${sig}`;
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function isDashboardAuthenticated(
  env: Env,
  cookieHeader: string | undefined
): Promise<boolean> {
  // Se nenhuma senha foi configurada ainda, bloqueia por segurança
  if (!env.DASHBOARD_PASSWORD) return false;
  const token = getCookieValue(cookieHeader, COOKIE_NAME);
  if (!token) return false;

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'auth') return false;

  const exp = Number(parts[1]);
  if (!exp || exp < Math.floor(Date.now() / 1000)) return false;

  const expectedSig = await hmacSign(getSigningSecret(env), `auth.${exp}`);
  return parts[2] === expectedSig;
}

export function renderLoginHtml(errorMessage?: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <title>Acesso Restrito • Meu Assessor</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif; background: #F4F5F8; }
  </style>
</head>
<body class="min-h-screen flex items-center justify-center p-4">
  <div class="bg-white rounded-3xl max-w-sm w-full p-8 shadow-xl space-y-6">
    <div class="text-center space-y-2">
      <div class="w-14 h-14 mx-auto rounded-2xl bg-[#F3EEFC] flex items-center justify-center text-[#7A5FA0] text-2xl font-bold">
        🔒
      </div>
      <h1 class="text-xl font-bold text-[#1F2024]">Meu Assessor</h1>
      <p class="text-xs text-[#6E6E77]">Painel privado de Rafaela &amp; Ahmed</p>
    </div>

    ${
      errorMessage
        ? `<div class="p-3 rounded-2xl bg-red-50 text-red-600 text-xs font-semibold text-center">${errorMessage}</div>`
        : ''
    }

    <form method="POST" action="/app/login" class="space-y-4">
      <div>
        <label class="text-xs font-semibold text-[#55565E]">Senha de acesso</label>
        <input
          type="password"
          name="password"
          required
          autofocus
          placeholder="Digite sua senha..."
          class="w-full mt-1.5 px-4 py-3 rounded-2xl border border-gray-200 text-sm focus:outline-none focus:border-[#7A5FA0]"
        />
      </div>
      <button
        type="submit"
        class="w-full py-3 rounded-2xl bg-[#7A5FA0] text-white text-sm font-semibold shadow-sm hover:opacity-95 transition"
      >
        Entrar no Painel
      </button>
    </form>
  </div>
</body>
</html>`;
}
