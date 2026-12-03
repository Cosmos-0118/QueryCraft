export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

export function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length === 0 ? null : text;
}

/** Parse a MySQL-ish datetime without shifting the calendar day across timezones. */
export function parseDateParts(value: unknown): DateParts | null {
  const text = asText(value);
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/.exec(text);
  if (match) {
    return {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: Number(match[4] ?? 0),
      minute: Number(match[5] ?? 0),
      second: Number(match[6] ?? 0),
    };
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
    hour: parsed.getUTCHours(),
    minute: parsed.getUTCMinutes(),
    second: parsed.getUTCSeconds(),
  };
}

export function toUtcMs(parts: DateParts): number {
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  return date.getTime();
}

export function fromUtcMs(ms: number): DateParts {
  const date = new Date(ms);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
  };
}

export function formatDateParts(parts: DateParts): string {
  return `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)} ${pad(parts.hour, 2)}:${pad(parts.minute, 2)}:${pad(parts.second, 2)}`;
}

export function formatDatePartsDate(parts: DateParts): string {
  return `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}`;
}

export function formatDateTime(date: Date, utc: boolean): string {
  const y = utc ? date.getUTCFullYear() : date.getFullYear();
  const m = (utc ? date.getUTCMonth() : date.getMonth()) + 1;
  const d = utc ? date.getUTCDate() : date.getDate();
  const h = utc ? date.getUTCHours() : date.getHours();
  const mi = utc ? date.getUTCMinutes() : date.getMinutes();
  const s = utc ? date.getUTCSeconds() : date.getSeconds();
  return `${y}-${pad(m, 2)}-${pad(d, 2)} ${pad(h, 2)}:${pad(mi, 2)}:${pad(s, 2)}`;
}

export function formatDate(date: Date, utc = false): string {
  const y = utc ? date.getUTCFullYear() : date.getFullYear();
  const m = (utc ? date.getUTCMonth() : date.getMonth()) + 1;
  const d = utc ? date.getUTCDate() : date.getDate();
  return `${y}-${pad(m, 2)}-${pad(d, 2)}`;
}

export function formatTime(date: Date, utc = false): string {
  const h = utc ? date.getUTCHours() : date.getHours();
  const m = utc ? date.getUTCMinutes() : date.getMinutes();
  const s = utc ? date.getUTCSeconds() : date.getSeconds();
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}`;
}

export function dayOfYear(parts: DateParts): number {
  const start = toUtcMs({ year: parts.year, month: 1, day: 1, hour: 0, minute: 0, second: 0 });
  return Math.floor((toUtcMs(parts) - start) / 86400000) + 1;
}

export function weekdayIndex(parts: DateParts): number {
  return new Date(toUtcMs(parts)).getUTCDay();
}

/** True when the text carries a calendar date (as opposed to a bare TIME value). */
export function hasDatePart(value: unknown): boolean {
  return /^\d{4}-\d{2}-\d{2}/.test(String(value ?? '').trim());
}

/** Parse `[-]HH:MM[:SS[.ffff]]` (or the time part of a datetime) into whole seconds. */
export function parseTimeSeconds(value: unknown): number | null {
  const text = asText(value);
  if (!text) return null;
  const source = hasDatePart(text) ? (/[ T](.+)$/.exec(text)?.[1] ?? '00:00:00') : text;
  const match = /^(-)?(\d+):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?$/.exec(source);
  if (!match) return null;
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return match[1] ? -seconds : seconds;
}

/** Format whole seconds as MySQL `[-]HH:MM:SS` (hours are not wrapped at 24). */
export function formatTimeSeconds(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(totalSeconds));
  return `${sign}${pad(Math.floor(abs / 3600), 2)}:${pad(Math.floor((abs % 3600) / 60), 2)}:${pad(abs % 60, 2)}`;
}
