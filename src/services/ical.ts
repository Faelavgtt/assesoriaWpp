import { drizzle } from 'drizzle-orm/d1';
import { eq, or, asc } from 'drizzle-orm';
import { users, events } from '../db/schema';

function toICalDate(isoString: string): string {
  const d = new Date(isoString);
  return d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

function escapeICalText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Gera o feed .ics para assinatura direta no Apple Calendar (iCloud / iOS)
 * No iPhone: Ajustes > Apps > Calendário > Contas > Adicionar Conta > Outra > Adicionar Calendário Assinado
 */
export async function generateIosCalendarFeed(
  dbBinding: D1Database,
  calendarToken: string
): Promise<string | null> {
  const db = drizzle(dbBinding);

  const foundUsers = await db
    .select()
    .from(users)
    .where(eq(users.calendarToken, calendarToken));

  const user = foundUsers[0];
  if (!user) return null;

  // Busca todos os eventos individuais do usuário + eventos marcados como 'couple' (do casal)
  const userEvents = await db
    .select()
    .from(events)
    .where(or(eq(events.userId, user.id), eq(events.scope, 'couple')))
    .orderBy(asc(events.startAt));

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nosso Assessor WhatsApp AI//iOS Calendar//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:Assessor • ${escapeICalText(user.name)} & Casal`,
    `X-WR-TIMEZONE:${user.timezone}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT5M',
    'X-PUBLISHED-TTL:PT5M',
  ];

  for (const ev of userEvents) {
    const prefix = ev.scope === 'couple' ? '💑 ' : '';
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:event-${ev.id}@nosso-assessor.workers.dev`);
    lines.push(`DTSTAMP:${toICalDate(ev.createdAt)}`);
    lines.push(`DTSTART:${toICalDate(ev.startAt)}`);
    lines.push(`DTEND:${toICalDate(ev.endAt)}`);
    lines.push(`SUMMARY:${escapeICalText(prefix + ev.title)}`);
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeICalText(ev.description)}`);
    }
    if (ev.location) {
      lines.push(`LOCATION:${escapeICalText(ev.location)}`);
    }
    // Alarme nativo no iPhone 15 minutos antes do evento
    lines.push('BEGIN:VALARM');
    lines.push('TRIGGER:-PT15M');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:Lembrete: ${escapeICalText(ev.title)}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
