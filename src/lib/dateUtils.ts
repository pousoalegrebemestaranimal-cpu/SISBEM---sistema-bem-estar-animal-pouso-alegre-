import { format, getWeek, startOfWeek, endOfWeek } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export const INSTITUTIONAL_TIMEZONE = 'America/Sao_Paulo';

export type ReportPeriodType = 'DIARIO' | 'SEMANAL' | 'MENSAL' | 'ANUAL' | 'PERSONALIZADO';

export interface PeriodBounds {
  startDateStr: string; // YYYY-MM-DD em America/Sao_Paulo
  endDateStr: string;   // YYYY-MM-DD em America/Sao_Paulo
  startUtcIso: string;  // ISO UTC equivalente a 00:00:00.000 em America/Sao_Paulo
  endUtcIso: string;    // ISO UTC equivalente a 23:59:59.999 em America/Sao_Paulo
  bufferedStartStr: string; // 1 dia antes para consultas seguras em colunas mistas
  bufferedEndStr: string;   // 2 dias depois para consultas seguras em colunas mistas
  periodDescription: string;
  periodBadge: string;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const spDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: INSTITUTIONAL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const spDateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: INSTITUTIONAL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const spDateDisplayFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: INSTITUTIONAL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Retorna a data de hoje (YYYY-MM-DD) no fuso oficial America/Sao_Paulo.
 */
export function getSpTodayStr(now: Date = new Date()): string {
  return spDateFormatter.format(now);
}

/**
 * Retorna { year, month (0..11), day } atuais em America/Sao_Paulo.
 */
export function getSpTodayParts(now: Date = new Date()): { year: number; month: number; day: number } {
  const [y, m, d] = getSpTodayStr(now).split('-').map(Number);
  return { year: y, month: m - 1, day: d };
}

/**
 * Converte uma string de data ('YYYY-MM-DD' ou ISO timestamp) ou Date
 * para 'YYYY-MM-DD' no fuso horário institucional America/Sao_Paulo,
 * sem sofrer deslocamento de UTC-3 em datas puras ('YYYY-MM-DD').
 */
export function toSpDateKey(val?: string | Date | null): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    return spDateFormatter.format(val);
  }
  const trimmed = String(val).trim();
  if (!trimmed) return null;

  // Data pura YYYY-MM-DD: preserva o dia civil exato sem conversão UTC
  if (DATE_ONLY_REGEX.test(trimmed)) {
    return trimmed;
  }

  // Timestamp ISO ou data com horário
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) {
    // Fallback para prefixo YYYY-MM-DD caso venha em formato parcial
    const prefix = trimmed.slice(0, 10);
    return DATE_ONLY_REGEX.test(prefix) ? prefix : null;
  }
  return spDateFormatter.format(parsed);
}

/**
 * Verifica se uma data ('YYYY-MM-DD' ou ISO) pertence ao intervalo inclusivo [startDateStr, endDateStr]
 * em America/Sao_Paulo.
 */
export function isDateInSpPeriod(
  val: string | Date | null | undefined,
  startDateStr: string,
  endDateStr: string
): boolean {
  const key = toSpDateKey(val);
  if (!key) return false;
  return key >= startDateStr && key <= endDateStr;
}

/**
 * Obtém o offset (em minutos, ex: -180 para UTC-3) do fuso America/Sao_Paulo para uma data civil.
 */
function getSpOffsetMinutes(dateStr: string): number {
  try {
    const probe = new Date(`${dateStr}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: INSTITUTIONAL_TIMEZONE,
      timeZoneName: 'shortOffset',
    }).formatToParts(probe);
    const tzPart = parts.find(p => p.type === 'timeZoneName')?.value || 'GMT-3';
    const match = tzPart.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
    if (match) {
      const sign = match[1] === '-' ? -1 : 1;
      const hours = Number(match[2] || 0);
      const mins = Number(match[3] || 0);
      return sign * (hours * 60 + mins);
    }
  } catch {
    // fallback padrão BRT (-03:00)
  }
  return -180;
}

/**
 * Converte início (00:00:00.000) ou fim (23:59:59.999) de um dia civil em America/Sao_Paulo
 * para seu instante exato em UTC ISO.
 */
export function spDayBoundaryToUtcIso(dateStr: string, endOfDay = false): string {
  const match = dateStr.match(DATE_ONLY_REGEX);
  if (!match) {
    const fallback = new Date();
    return fallback.toISOString();
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const offsetMinutes = getSpOffsetMinutes(dateStr);
  const utcMs = Date.UTC(
    y,
    m - 1,
    d,
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0
  ) - offsetMinutes * 60_000;
  return new Date(utcMs).toISOString();
}

/**
 * Soma/subtrai dias de uma string YYYY-MM-DD de forma segura (sem dependência de TZ local).
 */
export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const match = dateStr.match(DATE_ONLY_REGEX);
  if (!match) return dateStr;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Cria um Date ao meio-dia local para uso seguro em formatadores de calendário (evita shift de TZ).
 */
export function dateStrToNoonLocalDate(dateStr: string): Date {
  const match = dateStr.match(DATE_ONLY_REGEX);
  if (!match) return new Date();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

/**
 * Formata uma data ('YYYY-MM-DD' ou ISO) como DD/MM/YYYY no fuso America/Sao_Paulo.
 */
export function formatSpDate(val?: string | Date | null, fallback = '-'): string {
  if (!val) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    const m = trimmed.match(DATE_ONLY_REGEX);
    if (m) {
      return `${m[3]}/${m[2]}/${m[1]}`;
    }
  }
  const parsed = val instanceof Date ? val : new Date(val);
  if (isNaN(parsed.getTime())) return fallback;
  return spDateDisplayFormatter.format(parsed);
}

/**
 * Formata uma data/hora ('YYYY-MM-DD' ou ISO) como DD/MM/YYYY HH:mm (ou DD/MM/YYYY se não houver hora)
 * no fuso America/Sao_Paulo.
 */
export function formatSpDateTime(val?: string | Date | null, fallback = '-'): string {
  if (!val) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    const m = trimmed.match(DATE_ONLY_REGEX);
    if (m) {
      return `${m[3]}/${m[2]}/${m[1]}`;
    }
  }
  const parsed = val instanceof Date ? val : new Date(val);
  if (isNaN(parsed.getTime())) return fallback;
  return spDateTimeFormatter.format(parsed).replace(',', '');
}

/**
 * Calcula limites exatos de período no fuso institucional America/Sao_Paulo.
 */
export function computePeriodBounds(params: {
  periodType: ReportPeriodType;
  selectedDate: string;
  selectedMonth: number; // 0..11
  selectedYear: number;
  customStartDate: string;
  customEndDate: string;
}): PeriodBounds {
  const { periodType, selectedDate, selectedMonth, selectedYear, customStartDate, customEndDate } = params;
  const todayStr = getSpTodayStr();

  let startDateStr = todayStr;
  let endDateStr = todayStr;
  let periodDescription = '';
  let periodBadge = '';

  if (periodType === 'DIARIO') {
    const refStr = DATE_ONLY_REGEX.test(selectedDate) ? selectedDate : todayStr;
    startDateStr = refStr;
    endDateStr = refStr;
    const noon = dateStrToNoonLocalDate(refStr);
    periodDescription = `Relatório Diário - ${format(noon, "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}`;
    periodBadge = `Diário (${formatSpDate(refStr)})`;
  } else if (periodType === 'SEMANAL') {
    const refStr = DATE_ONLY_REGEX.test(selectedDate) ? selectedDate : todayStr;
    const noon = dateStrToNoonLocalDate(refStr);
    const weekStart = startOfWeek(noon, { weekStartsOn: 1 });
    const weekEnd = endOfWeek(noon, { weekStartsOn: 1 });
    startDateStr = format(weekStart, 'yyyy-MM-dd');
    endDateStr = format(weekEnd, 'yyyy-MM-dd');
    const weekNum = getWeek(noon, { weekStartsOn: 1 });
    periodDescription = `Relatório Semanal (Semana ${weekNum}) - De ${formatSpDate(startDateStr)} a ${formatSpDate(endDateStr)}`;
    periodBadge = `Semana ${weekNum} (${formatSpDate(startDateStr).slice(0, 5)} a ${formatSpDate(endDateStr).slice(0, 5)})`;
  } else if (periodType === 'MENSAL') {
    const monthPadded = String(selectedMonth + 1).padStart(2, '0');
    const lastDayNum = new Date(Date.UTC(selectedYear, selectedMonth + 1, 0)).getUTCDate();
    startDateStr = `${selectedYear}-${monthPadded}-01`;
    endDateStr = `${selectedYear}-${monthPadded}-${String(lastDayNum).padStart(2, '0')}`;
    const noon = dateStrToNoonLocalDate(startDateStr);
    const monthName = format(noon, 'MMMM', { locale: ptBR });
    const capitalizedMonth = monthName.charAt(0).toUpperCase() + monthName.slice(1);
    periodDescription = `Relatório Mensal - ${capitalizedMonth} de ${selectedYear}`;
    periodBadge = `${capitalizedMonth}/${selectedYear}`;
  } else if (periodType === 'ANUAL') {
    startDateStr = `${selectedYear}-01-01`;
    endDateStr = `${selectedYear}-12-31`;
    periodDescription = `Relatório Anual - Exercício de ${selectedYear}`;
    periodBadge = `Ano ${selectedYear}`;
  } else {
    const rawStart = DATE_ONLY_REGEX.test(customStartDate) ? customStartDate : todayStr;
    const rawEnd = DATE_ONLY_REGEX.test(customEndDate) ? customEndDate : todayStr;
    if (rawStart <= rawEnd) {
      startDateStr = rawStart;
      endDateStr = rawEnd;
    } else {
      startDateStr = rawEnd;
      endDateStr = rawStart;
    }
    periodDescription = `Relatório Personalizado - De ${formatSpDate(startDateStr)} a ${formatSpDate(endDateStr)}`;
    periodBadge = `Personalizado (${formatSpDate(startDateStr).slice(0, 6)}${startDateStr.slice(2, 4)} - ${formatSpDate(endDateStr).slice(0, 6)}${endDateStr.slice(2, 4)})`;
  }

  return {
    startDateStr,
    endDateStr,
    startUtcIso: spDayBoundaryToUtcIso(startDateStr, false),
    endUtcIso: spDayBoundaryToUtcIso(endDateStr, true),
    bufferedStartStr: addDaysToDateStr(startDateStr, -1),
    bufferedEndStr: addDaysToDateStr(endDateStr, 2),
    periodDescription,
    periodBadge,
  };
}
