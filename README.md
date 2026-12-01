# Nosso Assessor • Assistente IA de WhatsApp para Casal (iOS + Cloudflare + Gemini)

Assistente inteligente no WhatsApp construído com **Cloudflare Workers**, **Cloudflare D1 (SQLite)**, **Hono**, **Drizzle ORM**, **Google Gemini (`@google/genai` — `gemini-3.8-flash`)** e **Cards Visuais em PNG (`workers-og`)**.

## ✨ Funcionalidades Prontas

1. **Agenda & Compromissos sincronizados com o Apple Calendar (iPhone):**
   - Eventos individuais (`personal`) ou do casal (`couple`).
   - Cada um tem um link `.ics` exclusivo (`/calendar/<token>.ics`) para adicionar em **Ajustes > Apps > Calendário > Contas > Adicionar Calendário Assinado** no iPhone.
2. **Lembretes Ativos no WhatsApp (Cron Trigger a cada minuto):**
   - Dispara lembretes para você mesma (`self`), para o seu namorado (`partner`) ou para os dois (`couple`), com suporte a recorrência (`daily`, `weekly`, `monthly`).
3. **Controle Financeiro + Cards Visuais em PNG no WhatsApp:**
   - Registra gastos e entradas por texto, áudio ou foto de comprovante/Pix.
   - Gera e envia automaticamente na conversa do WhatsApp o **Card Visual de Comprovante** e o **Card Visual de Resumo do Mês por Categoria**.
4. **Listas Compartilhadas do Casal:**
   - Mercado/Compras, Tarefas, Filmes, etc.

---

## 🚀 Como Rodar Localmente

1. **Configure suas chaves locais:**
   Copie o arquivo `.dev.vars.example` para `.dev.vars` e coloque sua chave gratuita do [Google AI Studio](https://aistudio.google.com/apikey):
   ```bash
   cp .dev.vars.example .dev.vars
   ```

2. **Aplique as tabelas no banco Cloudflare D1 local:**
   ```bash
   npm run db:migrate:local
   ```

3. **Inicie o servidor local da Cloudflare:**
   ```bash
   npm run dev
   ```

4. **Teste no navegador ou terminal:**
   - **Ver Card Visual de Comprovante (PNG):** `http://localhost:8787/cards/preview/receipt`
   - **Ver Card Visual de Resumo do Mês (PNG):** `http://localhost:8787/cards/preview/summary`
   - **Simular conversa com a IA sem precisar do WhatsApp:**
     ```bash
     curl -X POST http://localhost:8787/dev/chat \
       -H "Content-Type: application/json" \
       -d '{"phone":"5511999999999","name":"Rafa","text":"Amor, paguei 139,90 da internet de casa no Pix hoje e marca jantar do casal sábado às 20h"}'
     ```
