import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const WORKER_BASE_URL = (
  process.env.WORKER_BASE_URL ||
  'https://assessoria-wpp.rafavergottii.workers.dev'
).replace(/\/$/, '');

const WORKER_API_URL = `${WORKER_BASE_URL}/dev/chat`;
const BRIDGE_RENDER_CARD_URL = `${WORKER_BASE_URL}/api/bridge/render-card`;
const BRIDGE_AUTH_URL = `${WORKER_BASE_URL}/api/bridge/auth`;
const BRIDGE_SECRET =
  process.env.BRIDGE_SECRET || 'assessoria-casal-secret-token';

const PORT = Number(process.env.PORT || 3000);
const AUTH_DIR = path.resolve('./.wa_auth');

const groupSubjectCache = new Map();
const sentByBotMessageIds = new Set();

let currentQrDataUrl = null;
let isConnected = false;
let connectedPhone = null;
let activeSock = null;
let assessorGroupJid = null;
let syncTimer = null;

/**
 * Desembrulha mensagens encapsuladas pelo WhatsApp (mensagens temporárias, visualização única, editadas, etc.)
 */
function unwrapMessageContent(message) {
  let m = message;
  for (let depth = 0; depth < 5 && m; depth++) {
    if (m.ephemeralMessage?.message) {
      m = m.ephemeralMessage.message;
    } else if (m.viewOnceMessage?.message) {
      m = m.viewOnceMessage.message;
    } else if (m.viewOnceMessageV2?.message) {
      m = m.viewOnceMessageV2.message;
    } else if (m.viewOnceMessageV2Extension?.message) {
      m = m.viewOnceMessageV2Extension.message;
    } else if (m.documentWithCaptionMessage?.message) {
      m = m.documentWithCaptionMessage.message;
    } else if (m.editedMessage?.message) {
      m = m.editedMessage.message;
    } else {
      break;
    }
  }
  return m || null;
}

function extractTextFromMessage(msg) {
  const m = unwrapMessageContent(msg.message);
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.documentMessage?.caption ||
    m.videoMessage?.caption ||
    ''
  ).trim();
}

/**
 * Restaura a pasta .wa_auth a partir do Cloudflare R2 antes de conectar ao WhatsApp
 */
async function restoreAuthFromR2() {
  try {
    const res = await fetch(BRIDGE_AUTH_URL, {
      headers: { 'x-bridge-secret': BRIDGE_SECRET },
    });
    if (!res.ok) {
      console.warn('Não foi possível restaurar sessão do R2:', res.status);
      return;
    }
    const data = await res.json();
    const files = data?.files || {};
    const names = Object.keys(files);
    if (names.length === 0) {
      console.log('ℹ️ Nenhuma sessão salva no R2 ainda. Aguardando leitura do QR Code.');
      return;
    }
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    for (const name of names) {
      // Proteção contra path traversal
      if (name.includes('/') || name.includes('\\') || name.includes('..')) continue;
      fs.writeFileSync(path.join(AUTH_DIR, name), files[name], 'utf8');
    }
    console.log(`☁️ Sessão restaurada do Cloudflare R2 (${names.length} arquivos).`);
  } catch (err) {
    console.warn('Erro ao restaurar sessão do R2:', err);
  }
}

/**
 * Salva os arquivos da pasta .wa_auth no Cloudflare R2 (com debounce para não sobrecarregar)
 */
function scheduleSyncAuthToR2() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      if (!fs.existsSync(AUTH_DIR)) return;
      const entries = fs.readdirSync(AUTH_DIR);
      const files = {};
      for (const name of entries) {
        const fullPath = path.join(AUTH_DIR, name);
        if (fs.statSync(fullPath).isFile()) {
          files[name] = fs.readFileSync(fullPath, 'utf8');
        }
      }
      if (Object.keys(files).length === 0) return;

      const res = await fetch(BRIDGE_AUTH_URL, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-bridge-secret': BRIDGE_SECRET,
        },
        body: JSON.stringify({
          updatedAt: new Date().toISOString(),
          files,
        }),
      });
      if (res.ok) {
        console.log(`☁️ Sessão sincronizada com Cloudflare R2 (${Object.keys(files).length} arquivos).`);
      }
    } catch (err) {
      console.warn('Erro ao salvar sessão no R2:', err);
    }
  }, 15000);
}

/**
 * Servidor HTTP leve para o Render (/health para keep-alive e /qr para escanear no navegador)
 */
function startHttpServer() {
  const server = http.createServer((req, res) => {
    const url = req.url || '/';

    if (url.startsWith('/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          connected: isConnected,
          phone: connectedPhone,
          groupLinked: Boolean(assessorGroupJid),
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    if (url.startsWith('/send') && req.method === 'POST') {
      const providedSecret = req.headers['x-bridge-secret'];
      if (providedSecret !== BRIDGE_SECRET) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      let rawBody = '';
      req.on('data', (chunk) => {
        rawBody += chunk;
      });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(rawBody || '{}');
          if (!activeSock || !isConnected) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'WhatsApp não conectado' }));
            return;
          }

          // Procura o grupo "Meu Assessor" se ainda não estiver em cache
          if (!assessorGroupJid && payload.preferGroup !== false) {
            try {
              const allGroups = await activeSock.groupFetchAllParticipating();
              for (const [jid, meta] of Object.entries(allGroups || {})) {
                if ((meta?.subject || '').toLowerCase().includes('assessor')) {
                  assessorGroupJid = jid;
                  break;
                }
              }
            } catch (e) {
              console.warn('Não foi possível listar grupos:', e);
            }
          }

          const targetJid =
            (payload.preferGroup !== false && assessorGroupJid) ||
            (payload.toPhone
              ? `${String(payload.toPhone).replace(/\D/g, '')}@s.whatsapp.net`
              : null);

          if (!targetJid || !payload.text) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Destino ou texto ausente' }));
            return;
          }

          const sent = await activeSock.sendMessage(targetJid, {
            text: payload.text,
          });
          if (sent?.key?.id) sentByBotMessageIds.add(sent.key.id);

          console.log(`⏰ [Lembrete/Proativo enviado -> ${targetJid}]`);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, targetJid }));
        } catch (err) {
          console.error('Erro em POST /send:', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
      return;
    }

    if (url === '/' || url.startsWith('/qr')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (isConnected) {
        res.end(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Meu Assessor • WhatsApp Conectado</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #F4F5F8; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px;">
  <div style="background: #fff; border-radius: 28px; padding: 36px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 12px 32px rgba(0,0,0,0.06);">
    <div style="font-size: 48px;">✅</div>
    <h1 style="margin: 12px 0 8px; color: #1F2024; font-size: 22px;">WhatsApp Conectado!</h1>
    <p style="color: #6E6E77; font-size: 14px; line-height: 1.5;">
      O conector do <strong>Meu Assessor</strong> está online 24h e sincronizado com o seu Cloudflare D1 e R2.
    </p>
    <p style="color: #7A5FA0; font-size: 13px; margin-top: 16px;">
      Mande mensagens no grupo <strong>Meu Assessor</strong> ou na conversa <strong>Você</strong>.
    </p>
    <a href="${WORKER_BASE_URL}/app" style="display: inline-block; margin-top: 18px; padding: 12px 22px; background: #7A5FA0; color: #fff; text-decoration: none; border-radius: 14px; font-weight: 600; font-size: 14px;">
      Abrir Painel do Casal
    </a>
  </div>
</body>
</html>`);
        return;
      }

      const qrBlock = currentQrDataUrl
        ? `<img src="${currentQrDataUrl}" alt="QR Code WhatsApp" style="width: 280px; height: 280px; border-radius: 16px; border: 1px solid #EFEFF4;" />`
        : `<p style="color: #7A5FA0; font-weight: 600; padding: 40px 0;">⏳ Gerando QR Code... a página atualiza sozinha.</p>`;

      res.end(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="12" />
  <title>Meu Assessor • Conectar WhatsApp</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #F4F5F8; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px;">
  <div style="background: #fff; border-radius: 28px; padding: 32px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 12px 32px rgba(0,0,0,0.06);">
    <h1 style="margin: 0 0 8px; color: #1F2024; font-size: 22px;">Conectar WhatsApp</h1>
    <p style="color: #6E6E77; font-size: 14px; margin-bottom: 20px; line-height: 1.5;">
      No iPhone: <strong>WhatsApp → Configurações → Aparelhos conectados → Conectar aparelho</strong>
    </p>
    ${qrBlock}
    <p style="color: #95A5A6; font-size: 12px; margin-top: 16px;">
      Atualiza automaticamente a cada 12 segundos.
    </p>
  </div>
</body>
</html>`);
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🌐 Servidor HTTP do conector ativo na porta ${PORT} (rotas: /qr e /health)`);
  });
}

async function startWhatsAppQrBridge() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Meu Assessor (Grupo Casal)', 'Safari', '1.0.0'],
    markOnlineOnConnect: false,
  });
  activeSock = sock;

  sock.ev.on('creds.update', async () => {
    await saveCreds();
    scheduleSyncAuthToR2();
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      isConnected = false;
      currentQrDataUrl = await QRCode.toDataURL(qr, {
        width: 420,
        margin: 2,
      });
      console.log('📱 Novo QR Code pronto! Abra /qr no navegador para escanear.');
    }

    if (connection === 'open') {
      isConnected = true;
      currentQrDataUrl = null;
      connectedPhone = (sock.user?.id || '').split('@')[0].split(':')[0] || null;
      console.log('✅ WHATSAPP CONECTADO! (Modo Exclusivo: Grupo "Meu Assessor" & Conversa "Você")');
      scheduleSyncAuthToR2();
    }

    if (connection === 'close') {
      isConnected = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log('Conexão fechada. Código:', statusCode, '| Reconectando:', shouldReconnect);
      if (statusCode === DisconnectReason.loggedOut) {
        // Limpa sessão local se o usuário desconectou o aparelho no iPhone
        try {
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        } catch {}
        setTimeout(startWhatsAppQrBridge, 3000);
      } else if (shouldReconnect) {
        setTimeout(startWhatsAppQrBridge, 3000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      try {
        if (!msg.message || !msg.key?.remoteJid) continue;
        if (msg.key.remoteJid === 'status@broadcast') continue;
        if (sentByBotMessageIds.has(msg.key.id)) continue;

        const remoteJid = msg.key.remoteJid;
        const isGroup = remoteJid.endsWith('@g.us');
        const text = extractTextFromMessage(msg);

        if (
          text.startsWith('*Martin*') ||
          text.startsWith('*Sofi*') ||
          text.startsWith('*Luna*') ||
          text.startsWith('*Rita*') ||
          text.startsWith('*Ítalo*') ||
          text.startsWith('*Theo*')
        ) {
          continue;
        }

        const myOwnPhone = (sock.user?.id || '').split('@')[0].split(':')[0].replace(/\D/g, '');
        const myOwnLid = (sock.user?.lid || '').split('@')[0].split(':')[0];

        const isSelfChat =
          !isGroup &&
          ((myOwnPhone && remoteJid.startsWith(myOwnPhone)) ||
            (myOwnLid && remoteJid.startsWith(myOwnLid)));

        let isAssessorGroup = false;
        if (isGroup) {
          let subject = groupSubjectCache.get(remoteJid);
          if (!subject) {
            try {
              const meta = await sock.groupMetadata(remoteJid);
              subject = (meta?.subject || '').toLowerCase();
              groupSubjectCache.set(remoteJid, subject);
            } catch {
              subject = '';
            }
          }
          if (subject.includes('assessor')) {
            isAssessorGroup = true;
            assessorGroupJid = remoteJid;
          }
        }

        // TRAVA DE PRIVACIDADE TOTAL: só responde no grupo com "assessor" no nome ou na conversa "Você"
        if (!isAssessorGroup && !isSelfChat) {
          continue;
        }

        const senderRaw = isGroup
          ? msg.key.participant || remoteJid
          : remoteJid;
        const senderPhone = senderRaw.split('@')[0].split(':')[0].replace(/\D/g, '');

        let incomingMedia = undefined;
        const m = unwrapMessageContent(msg.message);
        if (!m) continue;

        if (m.audioMessage) {
          const buffer = await downloadMediaMessage(msg, 'buffer', {});
          incomingMedia = {
            type: 'audio',
            base64: Buffer.from(buffer).toString('base64'),
            mimeType: (m.audioMessage.mimetype || 'audio/ogg').split(';')[0].trim(),
          };
        } else if (m.imageMessage) {
          const buffer = await downloadMediaMessage(msg, 'buffer', {});
          incomingMedia = {
            type: 'image',
            base64: Buffer.from(buffer).toString('base64'),
            mimeType: (m.imageMessage.mimetype || 'image/jpeg').split(';')[0].trim(),
            fileName: 'foto-whatsapp.jpg',
          };
        } else if (m.documentMessage) {
          const docMsg = m.documentMessage;
          const buffer = await downloadMediaMessage(msg, 'buffer', {});
          incomingMedia = {
            type: 'document',
            base64: Buffer.from(buffer).toString('base64'),
            mimeType: (docMsg.mimetype || 'application/pdf').split(';')[0].trim(),
            fileName: docMsg.fileName || 'documento.pdf',
          };
        }

        if (!text && !incomingMedia) continue;

        const userName = msg.key.fromMe
          ? 'Rafaela'
          : msg.pushName && !msg.pushName.toLowerCase().includes('mobem')
          ? msg.pushName
          : 'Ahmed';

        console.log(
          `📩 [Meu Assessor] Mensagem de ${userName}: ${text || `[Mídia: ${incomingMedia?.type}]`}`
        );

        // Mostra "digitando..." no WhatsApp enquanto a equipe processa
        try {
          await sock.sendPresenceUpdate('composing', remoteJid);
        } catch {}

        // Chama o Cloudflare Worker sem PNG embutido (rápido e nunca estoura limite de CPU!)
        let data = null;
        let lastErr = '';
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const res = await fetch(WORKER_API_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                phone: msg.key.fromMe ? '556791939487' : senderPhone || '554598238892',
                name: userName,
                text,
                media: incomingMedia,
                includeCardPngBase64: false,
              }),
            });

            if (res.ok) {
              data = await res.json();
              break;
            }
            lastErr = await res.text();
            console.warn(`Tentativa ${attempt} falhou (${res.status}):`, lastErr);
          } catch (fetchErr) {
            lastErr = String(fetchErr);
            console.warn(`Tentativa ${attempt} erro de rede:`, lastErr);
          }
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }

        try {
          await sock.sendPresenceUpdate('paused', remoteJid);
        } catch {}

        if (!data) {
          console.error('Todas as tentativas falharam:', lastErr);
          const errSent = await sock.sendMessage(remoteJid, {
            text: '*Theo*\nTivemos uma oscilação rápida na conexão agora. Pode mandar novamente? Já estou de olho! 🔄',
          });
          if (errSent?.key?.id) sentByBotMessageIds.add(errSent.key.id);
          continue;
        }

        // 1. Envia a resposta em texto IMEDIATAMENTE (garantido!)
        if (data.replyText) {
          const sentTxt = await sock.sendMessage(remoteJid, {
            text: data.replyText,
          });
          if (sentTxt?.key?.id) sentByBotMessageIds.add(sentTxt.key.id);
        }

        // 2. Renderiza cada Card Visual em sua própria requisição isolada (PNG binário puro)
        if (Array.isArray(data.visualCards) && data.visualCards.length > 0) {
          for (const card of data.visualCards) {
            try {
              const cardRes = await fetch(BRIDGE_RENDER_CARD_URL, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-bridge-secret': BRIDGE_SECRET,
                },
                body: JSON.stringify(card),
              });
              if (cardRes.ok) {
                const imgBuffer = Buffer.from(await cardRes.arrayBuffer());
                const sentImg = await sock.sendMessage(remoteJid, {
                  image: imgBuffer,
                });
                if (sentImg?.key?.id) sentByBotMessageIds.add(sentImg.key.id);
              } else {
                console.warn('Card PNG falhou:', card.type, cardRes.status);
              }
            } catch (cardErr) {
              console.warn('Erro ao buscar card PNG:', cardErr);
            }
          }
        }

        if (Array.isArray(data.renderedDocumentsBase64)) {
          for (const doc of data.renderedDocumentsBase64) {
            const docBuffer = Buffer.from(doc.base64, 'base64');
            const sentDoc = await sock.sendMessage(remoteJid, {
              document: docBuffer,
              mimetype: doc.mimeType || 'application/pdf',
              fileName: doc.fileName || 'documento.pdf',
              caption: `📄 ${doc.title}`,
            });
            if (sentDoc?.key?.id) sentByBotMessageIds.add(sentDoc.key.id);
          }
        }
      } catch (err) {
        console.error('Erro ao processar mensagem no Baileys:', err);
      }
    }
  });
}

async function main() {
  startHttpServer();
  await restoreAuthFromR2();
  await startWhatsAppQrBridge();
}

main();
