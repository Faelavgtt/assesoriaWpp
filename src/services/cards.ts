import { ImageResponse, loadGoogleFont } from 'workers-og';
import type { VisualCardPayload } from '../types';

/**
 * Paleta de cores idêntica à referência visual (lilás, rosa pastel, ameixa escuro, lavanda)
 */
const CATEGORY_COLORS: Record<string, string> = {
  Casa: '#B589F7',
  Moradia: '#B589F7',
  Alimentação: '#E99EC4',
  Transporte: '#574669',
  Lazer: '#8B95F6',
  Saúde: '#F29985',
  Assinaturas: '#7CC6C4',
  Outros: '#CABCE4',
};

const MONTH_NAMES: Record<string, string> = {
  '01': 'Janeiro',
  '02': 'Fevereiro',
  '03': 'Março',
  '04': 'Abril',
  '05': 'Maio',
  '06': 'Junho',
  '07': 'Julho',
  '08': 'Agosto',
  '09': 'Setembro',
  '10': 'Outubro',
  '11': 'Novembro',
  '12': 'Dezembro',
};

let cachedFonts:
  | Array<{ name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700; style: 'normal' }>
  | null = null;

async function getPlusJakartaFonts() {
  if (cachedFonts) return cachedFonts;
  try {
    const [regular, medium, semibold, bold] = await Promise.all([
      loadGoogleFont({ family: 'Plus Jakarta Sans', weight: 400 }),
      loadGoogleFont({ family: 'Plus Jakarta Sans', weight: 500 }),
      loadGoogleFont({ family: 'Plus Jakarta Sans', weight: 600 }),
      loadGoogleFont({ family: 'Plus Jakarta Sans', weight: 700 }),
    ]);

    cachedFonts = [
      { name: 'Plus Jakarta Sans', data: regular, weight: 400, style: 'normal' },
      { name: 'Plus Jakarta Sans', data: medium, weight: 500, style: 'normal' },
      { name: 'Plus Jakarta Sans', data: semibold, weight: 600, style: 'normal' },
      { name: 'Plus Jakarta Sans', data: bold, weight: 700, style: 'normal' },
    ];
    return cachedFonts;
  } catch (err) {
    console.warn('Fallback para fonte padrão caso Google Fonts falhe:', err);
    return undefined;
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatFriendlyDate(isoDate: string): string {
  if (!isoDate) return 'Hoje';
  const todayIso = new Date().toISOString().slice(0, 10);
  if (isoDate.slice(0, 10) === todayIso) {
    return 'Hoje';
  }
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

function getMonthLabel(yearMonth: string): string {
  const parts = yearMonth.split('-');
  const m = parts[1] || '11';
  return MONTH_NAMES[m] || 'Mês atual';
}

function svgToDataUri(svgString: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svgString.trim())}`;
}

function polarToCartesian(cx: number, cy: number, r: number, angleInDegrees: number) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: Number((cx + r * Math.cos(angleInRadians)).toFixed(2)),
    y: Number((cy + r * Math.sin(angleInRadians)).toFixed(2)),
  };
}

function createDonutSegmentPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const clampedEnd = Math.min(endAngle, startAngle + 359.5);
  const startOuter = polarToCartesian(cx, cy, outerR, clampedEnd);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, clampedEnd);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);

  const largeArcFlag = clampedEnd - startAngle <= 180 ? '0' : '1';

  return [
    'M', startOuter.x, startOuter.y,
    'A', outerR, outerR, 0, largeArcFlag, 0, endOuter.x, endOuter.y,
    'L', endInner.x, endInner.y,
    'A', innerR, innerR, 0, largeArcFlag, 1, startInner.x, startInner.y,
    'Z',
  ].join(' ');
}

function buildDonutChartDataUri(
  categories: Array<{ name: string; amount: number; color: string }>,
  totalExpense: number
): string {
  const cx = 105;
  const cy = 105;
  const outerR = 98;
  const innerR = 68;

  if (totalExpense <= 0 || categories.length === 0) {
    const emptyPath = createDonutSegmentPath(cx, cy, outerR, innerR, 0, 359.5);
    return svgToDataUri(`
      <svg xmlns="http://www.w3.org/2000/svg" width="210" height="210" viewBox="0 0 210 210">
        <path d="${emptyPath}" fill="#EDEFF3" />
      </svg>
    `);
  }

  const gapDegrees = categories.length > 1 ? 3.5 : 0;
  let currentAngle = 0;
  const paths: string[] = [];

  for (const cat of categories) {
    const rawSweep = (cat.amount / totalExpense) * 360;
    const sweep = Math.max(rawSweep - gapDegrees, 4);
    const startAngle = currentAngle + gapDegrees / 2;
    const endAngle = startAngle + sweep;

    if (endAngle > startAngle) {
      const d = createDonutSegmentPath(cx, cy, outerR, innerR, startAngle, endAngle);
      paths.push(`<path d="${d}" fill="${cat.color}" />`);
    }
    currentAngle += rawSweep;
  }

  return svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" width="210" height="210" viewBox="0 0 210 210">
      ${paths.join('')}
    </svg>
  `);
}

const CHECK_ICON_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none">
    <path d="M5 13L9 17L19 7" stroke="#7A5FA0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
`);

const CALENDAR_ICON_URI = svgToDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none">
    <rect x="3" y="4" width="18" height="18" rx="3" stroke="#6E598C" stroke-width="2"/>
    <path d="M16 2V6" stroke="#6E598C" stroke-width="2" stroke-linecap="round"/>
    <path d="M8 2V6" stroke="#6E598C" stroke-width="2" stroke-linecap="round"/>
    <path d="M3 10H21" stroke="#6E598C" stroke-width="2"/>
  </svg>
`);

/**
 * [MARTIN] Card 1: "Gasto registrado"
 */
function buildReceiptHtml(data: Record<string, unknown>): string {
  const isIncome = data.type === 'income';
  const amount = Number(data.amount || 0);
  const description = escapeHtml(data.description || 'Mercado');
  const category = escapeHtml(data.category || 'Alimentação');
  const paymentMethod = escapeHtml(data.paymentMethod || 'Débito');
  const friendlyDate = escapeHtml(formatFriendlyDate(String(data.occurredAt || '')));
  const headerTitle = isIncome ? 'Entrada registrada' : 'Gasto registrado';

  return `
    <div style="display: flex; flex-direction: column; width: 720px; height: 860px; background-color: #F4F5F8; padding: 36px; font-family: 'Plus Jakarta Sans', sans-serif; color: #1F2024;">
      <div style="display: flex; flex-direction: column; width: 648px; height: 788px; background-color: #FFFFFF; border-radius: 44px; padding: 54px; box-shadow: 0 20px 50px rgba(24, 27, 38, 0.05); justify-content: space-between;">
        
        <div style="display: flex; flex-direction: column; width: 540px; align-items: flex-start;">
          <span style="font-size: 25px; font-weight: 500; color: #6E6E77; letter-spacing: -0.3px;">${headerTitle}</span>
          <span style="font-size: 74px; font-weight: 700; color: #1F2024; margin-top: 22px; letter-spacing: -2.2px;">R$ ${formatBRL(amount)}</span>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 25px; padding-bottom: 25px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Descrição</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${description}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 25px; padding-bottom: 25px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Categoria</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${category}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 25px; padding-bottom: 25px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Data</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${friendlyDate}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 25px; padding-bottom: 25px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Forma</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${paymentMethod}</span>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; width: 540px; height: 1.5px; background-color: #EFEFF4; margin-bottom: 30px;"></div>
          <div style="display: flex; flex-direction: row; align-items: center; width: 540px;">
            <img src="${CHECK_ICON_URI}" width="24" height="24" style="margin-right: 14px;" />
            <span style="font-size: 22px; font-weight: 500; color: #7A5FA0;">Já aparece no seu mês e no painel e no app.</span>
          </div>
        </div>

      </div>
    </div>
  `;
}

/**
 * [MARTIN] Card 2: "Disponível no mês" com Donut Chart SVG
 */
function buildMonthlySummaryHtml(data: Record<string, unknown>): string {
  const yearMonth = String(data.yearMonth || new Date().toISOString().slice(0, 7));
  const monthName = getMonthLabel(yearMonth);
  const monthNameLower = monthName.toLowerCase();
  const totalIncome = Number(data.totalIncome || 0);
  const totalExpense = Number(data.totalExpense || 0);
  const balance = Number(data.balance ?? totalIncome - totalExpense);
  const byCategory = (data.byCategory || {}) as Record<string, number>;

  const latestTransaction = data.latestTransaction as
    | { amount: number; description: string; category: string; type?: string }
    | undefined;

  const sortedCategories = Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, amount], idx) => {
      const fallbackPalette = ['#B589F7', '#E99EC4', '#574669', '#CABCE4'];
      return {
        name,
        amount,
        color: CATEGORY_COLORS[name] || fallbackPalette[idx % fallbackPalette.length],
      };
    });

  const donutDataUri = buildDonutChartDataUri(sortedCategories, totalExpense);

  const legendRowsHtml =
    sortedCategories.length === 0
      ? `<span style="font-size: 20px; color: #7C7C85;">Nenhum gasto registrado no mês.</span>`
      : sortedCategories
          .map(
            (cat) => `
            <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 356px; margin-bottom: 18px;">
              <div style="display: flex; flex-direction: row; align-items: center;">
                <div style="display: flex; width: 13px; height: 13px; border-radius: 7px; background-color: ${cat.color}; margin-right: 14px;"></div>
                <span style="font-size: 20px; font-weight: 400; color: #55565E;">${cat.name}</span>
              </div>
              <span style="font-size: 20px; font-weight: 600; color: #2C2D32;">R$ ${formatBRL(cat.amount)}</span>
            </div>
          `
          )
          .join('');

  const bottomBannerHtml = latestTransaction
    ? `
      <div style="display: flex; flex-direction: column; width: 604px;">
        <div style="display: flex; width: 604px; height: 1.5px; background-color: #EFEFF4; margin-bottom: 26px;"></div>
        <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 604px;">
          <div style="display: flex; flex-direction: row; align-items: center;">
            <div style="display: flex; width: 56px; height: 56px; border-radius: 18px; background-color: #F3EEFC; align-items: center; justify-content: center; margin-right: 18px;">
              <img src="${CHECK_ICON_URI}" width="25" height="25" />
            </div>
            <div style="display: flex; flex-direction: column; align-items: flex-start;">
              <span style="font-size: 21px; font-weight: 600; color: #1F2024;">${
                latestTransaction.type === 'income' ? 'Nova entrada registrada' : 'Novo gasto registrado'
              }</span>
              <span style="font-size: 18px; font-weight: 400; color: #7C7C85; margin-top: 3px;">${escapeHtml(latestTransaction.description)} · ${escapeHtml(latestTransaction.category)}</span>
            </div>
          </div>
          <span style="font-size: 25px; font-weight: 700; color: #1F2024;">R$ ${formatBRL(latestTransaction.amount)}</span>
        </div>
      </div>
    `
    : `
      <div style="display: flex; flex-direction: column; width: 604px;">
        <div style="display: flex; width: 604px; height: 1.5px; background-color: #EFEFF4; margin-bottom: 26px;"></div>
        <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 604px;">
          <div style="display: flex; flex-direction: row; align-items: center;">
            <div style="display: flex; width: 52px; height: 52px; border-radius: 16px; background-color: #F3EEFC; align-items: center; justify-content: center; margin-right: 18px;">
              <img src="${CHECK_ICON_URI}" width="24" height="24" />
            </div>
            <div style="display: flex; flex-direction: column; align-items: flex-start;">
              <span style="font-size: 21px; font-weight: 600; color: #1F2024;">Balanço atualizado</span>
              <span style="font-size: 18px; font-weight: 400; color: #7C7C85; margin-top: 2px;">Sincronizado no mês de ${monthNameLower}</span>
            </div>
          </div>
          <span style="font-size: 21px; font-weight: 600; color: #7A5FA0;">Martin • IA</span>
        </div>
      </div>
    `;

  return `
    <div style="display: flex; flex-direction: column; width: 780px; height: 920px; background-color: #F4F5F8; padding: 36px; font-family: 'Plus Jakarta Sans', sans-serif; color: #1F2024;">
      <div style="display: flex; flex-direction: column; width: 708px; height: 848px; background-color: #FFFFFF; border-radius: 44px; padding: 48px 52px; box-shadow: 0 20px 50px rgba(24, 27, 38, 0.05); justify-content: space-between;">
        
        <div style="display: flex; flex-direction: column; width: 604px; align-items: flex-start;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 604px;">
            <span style="font-size: 22px; font-weight: 500; color: #6E6E77;">Disponível no mês</span>
            <div style="display: flex; flex-direction: row; align-items: center; background-color: #F4F0FA; padding: 9px 18px; border-radius: 14px;">
              <span style="font-size: 18px; font-weight: 600; color: #6E598C; margin-right: 10px;">${monthName}</span>
              <img src="${CALENDAR_ICON_URI}" width="19" height="19" />
            </div>
          </div>
          <span style="font-size: 64px; font-weight: 700; color: #1F2024; margin-top: 6px; letter-spacing: -2px;">R$ ${formatBRL(balance)}</span>
          <span style="font-size: 19px; font-weight: 400; color: #7C7C85; margin-top: 6px;">Entradas menos saídas de ${monthNameLower}</span>
        </div>

        <div style="display: flex; flex-direction: row; justify-content: space-between; width: 604px;">
          <div style="display: flex; flex-direction: column; width: 290px; background-color: #EAECEF; border-radius: 24px; padding: 24px 26px; align-items: flex-start;">
            <span style="font-size: 19px; font-weight: 500; color: #6E6E77;">Entradas</span>
            <span style="font-size: 31px; font-weight: 700; color: #1F2024; margin-top: 10px; margin-bottom: 8px; letter-spacing: -0.8px;">R$ ${formatBRL(totalIncome)}</span>
            <span style="font-size: 17px; font-weight: 400; color: #7C7C85;">Receitas do mês</span>
          </div>

          <div style="display: flex; flex-direction: column; width: 290px; background-color: #EAECEF; border-radius: 24px; padding: 24px 26px; align-items: flex-start;">
            <span style="font-size: 19px; font-weight: 500; color: #6E6E77;">Saídas</span>
            <span style="font-size: 31px; font-weight: 700; color: #1F2024; margin-top: 10px; margin-bottom: 8px; letter-spacing: -0.8px;">R$ ${formatBRL(totalExpense)}</span>
            <span style="font-size: 17px; font-weight: 400; color: #7C7C85;">${latestTransaction ? 'Com o novo registro' : 'Despesas do mês'}</span>
          </div>
        </div>

        <div style="display: flex; flex-direction: row; align-items: center; justify-content: space-between; width: 604px;">
          <div style="display: flex; position: relative; width: 210px; height: 210px; align-items: center; justify-content: center;">
            <img src="${donutDataUri}" width="210" height="210" />
            <div style="display: flex; position: absolute; top: 0; left: 0; width: 210px; height: 210px; flex-direction: column; align-items: center; justify-content: center;">
              <span style="font-size: 19px; font-weight: 500; color: #6E6E77; line-height: 1.25;">Seu mês</span>
              <span style="font-size: 20px; font-weight: 700; color: #4A4B53; line-height: 1.25;">em ordem</span>
            </div>
          </div>

          <div style="display: flex; flex-direction: column; width: 356px; justify-content: center;">
            ${legendRowsHtml}
          </div>
        </div>

        ${bottomBannerHtml}

      </div>
    </div>
  `;
}

/**
 * [SOFI] Card 3: "Compromisso agendado" + Linha do tempo do dia (sincronizado com iOS)
 */
function buildAgendaCardHtml(data: Record<string, unknown>): string {
  const newEvent = (data.newEvent || {}) as {
    title?: string;
    startAt?: string;
    endAt?: string;
    location?: string;
    scope?: string;
  };
  const title = escapeHtml(newEvent.title || 'Consulta Dentista');
  const startAt = String(newEvent.startAt || new Date().toISOString());
  const timeStr = escapeHtml(startAt.includes('T') ? startAt.slice(11, 16) : '15:00');
  const dateStr = escapeHtml(formatFriendlyDate(startAt.slice(0, 10)));
  const location = escapeHtml(newEvent.location || 'Calendário iOS');
  const scopeLabel = newEvent.scope === 'couple' ? 'Casal (Ambos iPhones)' : 'Individual';
  const autoReminder = Boolean(data.autoReminderCreated);

  return `
    <div style="display: flex; flex-direction: column; width: 720px; height: 860px; background-color: #F4F5F8; padding: 36px; font-family: 'Plus Jakarta Sans', sans-serif; color: #1F2024;">
      <div style="display: flex; flex-direction: column; width: 648px; height: 788px; background-color: #FFFFFF; border-radius: 44px; padding: 54px; box-shadow: 0 20px 50px rgba(24, 27, 38, 0.05); justify-content: space-between;">
        
        <div style="display: flex; flex-direction: column; width: 540px; align-items: flex-start;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px;">
            <span style="font-size: 24px; font-weight: 500; color: #6E6E77;">Compromisso agendado</span>
            <div style="display: flex; flex-direction: row; align-items: center; background-color: #F4F0FA; padding: 8px 18px; border-radius: 14px;">
              <span style="font-size: 18px; font-weight: 600; color: #6E598C; margin-right: 10px;">Sofi • Agenda</span>
              <img src="${CALENDAR_ICON_URI}" width="18" height="18" />
            </div>
          </div>
          <span style="font-size: 56px; font-weight: 700; color: #1F2024; margin-top: 22px; letter-spacing: -1.5px;">${title}</span>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 24px; padding-bottom: 24px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Data</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${dateStr}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 24px; padding-bottom: 24px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Horário</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${timeStr}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 24px; padding-bottom: 24px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Local</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${location}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 24px; padding-bottom: 24px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 24px; font-weight: 400; color: #3A3A42;">Agenda</span>
            <span style="font-size: 24px; font-weight: 600; color: #1F2024;">${scopeLabel}</span>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; width: 540px; height: 1.5px; background-color: #EFEFF4; margin-bottom: 28px;"></div>
          <div style="display: flex; flex-direction: row; align-items: center; width: 540px;">
            <img src="${CHECK_ICON_URI}" width="24" height="24" style="margin-right: 14px;" />
            <span style="font-size: 21px; font-weight: 500; color: #7A5FA0;">${
              autoReminder
                ? 'Sincronizado no iPhone e lembrete ativado no WhatsApp.'
                : 'Sincronizado automaticamente com seu Calendário iOS.'
            }</span>
          </div>
        </div>

      </div>
    </div>
  `;
}

/**
 * [LUNA] Card 4: "Tarefas & Pendências"
 */
function buildTasksCardHtml(data: Record<string, unknown>): string {
  const taskList = ((data.tasks || []) as Array<{
    title: string;
    project: string;
    priority: string;
    dueDate?: string;
  }>).slice(0, 4);

  const rowsHtml =
    taskList.length === 0
      ? `<span style="font-size: 23px; color: #7C7C85;">Tudo em dia! Nenhuma pendência aberta.</span>`
      : taskList
          .map((t) => {
            const dotColor =
              t.priority === 'high' ? '#E99EC4' : t.priority === 'low' ? '#CABCE4' : '#B589F7';
            return `
              <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 22px; padding-bottom: 22px; border-bottom: 1.5px solid #EFEFF4;">
                <div style="display: flex; flex-direction: row; align-items: center;">
                  <div style="display: flex; width: 14px; height: 14px; border-radius: 7px; background-color: ${dotColor}; margin-right: 16px;"></div>
                  <span style="font-size: 23px; font-weight: 600; color: #1F2024;">${escapeHtml(t.title)}</span>
                </div>
                <span style="font-size: 20px; font-weight: 500; color: #6E6E77;">${escapeHtml(t.project)}</span>
              </div>
            `;
          })
          .join('');

  return `
    <div style="display: flex; flex-direction: column; width: 720px; height: 860px; background-color: #F4F5F8; padding: 36px; font-family: 'Plus Jakarta Sans', sans-serif; color: #1F2024;">
      <div style="display: flex; flex-direction: column; width: 648px; height: 788px; background-color: #FFFFFF; border-radius: 44px; padding: 54px; box-shadow: 0 20px 50px rgba(24, 27, 38, 0.05); justify-content: space-between;">
        
        <div style="display: flex; flex-direction: column; width: 540px; align-items: flex-start;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px;">
            <span style="font-size: 24px; font-weight: 500; color: #6E6E77;">Organização & Prazos</span>
            <div style="display: flex; flex-direction: row; align-items: center; background-color: #F4F0FA; padding: 8px 18px; border-radius: 14px;">
              <span style="font-size: 18px; font-weight: 600; color: #6E598C;">Luna • Tarefas</span>
            </div>
          </div>
          <span style="font-size: 58px; font-weight: 700; color: #1F2024; margin-top: 18px; letter-spacing: -1.5px;">${taskList.length} pendência(s)</span>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          ${rowsHtml}
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; width: 540px; height: 1.5px; background-color: #EFEFF4; margin-bottom: 28px;"></div>
          <div style="display: flex; flex-direction: row; align-items: center; width: 540px;">
            <img src="${CHECK_ICON_URI}" width="24" height="24" style="margin-right: 14px;" />
            <span style="font-size: 21px; font-weight: 500; color: #7A5FA0;">Organizado pela Luna no painel e no Drive Inteligente.</span>
          </div>
        </div>

      </div>
    </div>
  `;
}

/**
 * [RITA] Card 5: "Nota Fiscal Emitida (NFS-e)"
 */
function buildInvoiceCardHtml(data: Record<string, unknown>): string {
  const inv = (data.invoice || {}) as {
    invoiceNumber?: string;
    clientName?: string;
    serviceDescription?: string;
    amount?: number;
    taxAmount?: number;
    issuedAt?: string;
  };

  const amount = Number(inv.amount || 0);
  const taxAmount = Number(inv.taxAmount || 0);
  const invoiceNumber = escapeHtml(inv.invoiceNumber || 'NFSE-2026-0001');
  const clientName = escapeHtml(inv.clientName || 'Cliente');
  const serviceDescription = escapeHtml(inv.serviceDescription || 'Serviços prestados');
  const issuedAt = escapeHtml(formatFriendlyDate(String(inv.issuedAt || '')));

  return `
    <div style="display: flex; flex-direction: column; width: 720px; height: 860px; background-color: #F4F5F8; padding: 36px; font-family: 'Plus Jakarta Sans', sans-serif; color: #1F2024;">
      <div style="display: flex; flex-direction: column; width: 648px; height: 788px; background-color: #FFFFFF; border-radius: 44px; padding: 54px; box-shadow: 0 20px 50px rgba(24, 27, 38, 0.05); justify-content: space-between;">
        
        <div style="display: flex; flex-direction: column; width: 540px; align-items: flex-start;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px;">
            <span style="font-size: 24px; font-weight: 500; color: #6E6E77;">Nota Fiscal de Serviço</span>
            <div style="display: flex; flex-direction: row; align-items: center; background-color: #F4F0FA; padding: 8px 18px; border-radius: 14px;">
              <span style="font-size: 18px; font-weight: 600; color: #6E598C;">Rita • Fiscal</span>
            </div>
          </div>
          <span style="font-size: 70px; font-weight: 700; color: #1F2024; margin-top: 20px; letter-spacing: -2px;">R$ ${formatBRL(amount)}</span>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 23px; padding-bottom: 23px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 23px; font-weight: 400; color: #3A3A42;">Número NFS-e</span>
            <span style="font-size: 23px; font-weight: 600; color: #1F2024;">${invoiceNumber}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 23px; padding-bottom: 23px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 23px; font-weight: 400; color: #3A3A42;">Cliente</span>
            <span style="font-size: 23px; font-weight: 600; color: #1F2024;">${clientName}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 23px; padding-bottom: 23px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 23px; font-weight: 400; color: #3A3A42;">Serviço</span>
            <span style="font-size: 23px; font-weight: 600; color: #1F2024;">${serviceDescription}</span>
          </div>

          <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; width: 540px; padding-top: 23px; padding-bottom: 23px; border-bottom: 1.5px solid #EFEFF4;">
            <span style="font-size: 23px; font-weight: 400; color: #3A3A42;">Imposto est. / Emissão</span>
            <span style="font-size: 23px; font-weight: 600; color: #1F2024;">R$ ${formatBRL(taxAmount)} · ${issuedAt}</span>
          </div>
        </div>

        <div style="display: flex; flex-direction: column; width: 540px;">
          <div style="display: flex; width: 540px; height: 1.5px; background-color: #EFEFF4; margin-bottom: 28px;"></div>
          <div style="display: flex; flex-direction: row; align-items: center; width: 540px;">
            <img src="${CHECK_ICON_URI}" width="24" height="24" style="margin-right: 14px;" />
            <span style="font-size: 21px; font-weight: 500; color: #7A5FA0;">NFS-e registrada no resumo fiscal mensal da Rita.</span>
          </div>
        </div>

      </div>
    </div>
  `;
}

function stripWhitespaceBetweenTags(html: string): string {
  return html.replace(/>\s+</g, '><').trim();
}

export async function renderVisualCardResponse(card: VisualCardPayload): Promise<ImageResponse> {
  const fonts = await getPlusJakartaFonts();

  if (card.type === 'monthly_summary') {
    return new ImageResponse(stripWhitespaceBetweenTags(buildMonthlySummaryHtml(card.data)), {
      width: 780,
      height: 920,
      ...(fonts ? { fonts } : {}),
    });
  }

  if (card.type === 'agenda_event') {
    return new ImageResponse(stripWhitespaceBetweenTags(buildAgendaCardHtml(card.data)), {
      width: 720,
      height: 860,
      ...(fonts ? { fonts } : {}),
    });
  }

  if (card.type === 'tasks_overview') {
    return new ImageResponse(stripWhitespaceBetweenTags(buildTasksCardHtml(card.data)), {
      width: 720,
      height: 860,
      ...(fonts ? { fonts } : {}),
    });
  }

  if (card.type === 'invoice_nfse') {
    return new ImageResponse(stripWhitespaceBetweenTags(buildInvoiceCardHtml(card.data)), {
      width: 720,
      height: 860,
      ...(fonts ? { fonts } : {}),
    });
  }

  return new ImageResponse(stripWhitespaceBetweenTags(buildReceiptHtml(card.data)), {
    width: 720,
    height: 860,
    ...(fonts ? { fonts } : {}),
  });
}
