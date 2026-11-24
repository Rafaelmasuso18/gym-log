/**
 * Fechas de calendario como texto "YYYY-MM-DD" (zona horaria LOCAL del usuario).
 * Nunca se usa toISOString() para el día: en UTC+1/+2 daría el día equivocado por la noche.
 */

const pad = (n: number) => String(n).padStart(2, "0");

export function dateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(now: Date = new Date()): string {
  return dateStr(now);
}

export function isDateStr(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toUtc(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const t = new Date(toUtc(s) + n * 86_400_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function diffDays(a: string, b: string): number {
  return Math.round((toUtc(a) - toUtc(b)) / 86_400_000);
}

/** 0 = lunes … 6 = domingo */
export function weekdayIndex(s: string): number {
  const dow = new Date(toUtc(s)).getUTCDay(); // 0 domingo
  return (dow + 6) % 7;
}

export function weekStart(s: string): string {
  return addDays(s, -weekdayIndex(s));
}

export function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01`;
}

export function addMonths(s: string, n: number): string {
  const [y, m] = s.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-01`;
}

export function daysInMonth(s: string): number {
  const [y, m] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Date local al mediodía (evita saltos por cambio de hora) para usar con Intl. */
export function toLocalDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

export function formatDate(s: string, locale: string, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  return new Intl.DateTimeFormat(locale, opts).format(toLocalDate(s));
}

export function formatWeekday(s: string, locale: string, style: "long" | "short" = "long"): string {
  return new Intl.DateTimeFormat(locale, { weekday: style }).format(toLocalDate(s));
}

export function capFirst(s: string): string {
  return s ? s[0].toLocaleUpperCase() + s.slice(1) : s;
}

export function formatMonth(s: string, locale: string): string {
  return capFirst(new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(toLocalDate(s)));
}

/** Una sesión que cruza la medianoche pertenece al día en que EMPEZÓ. */
export function sessionDateFromStart(start: Date): string {
  return dateStr(start);
}

export function nowIso(): string {
  return new Date().toISOString();
}
