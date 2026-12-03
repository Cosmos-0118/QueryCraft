import type { SqlJsDatabase } from '../../types';
import {
  type DateParts,
  dayOfYear,
  formatDate,
  formatDateTime,
  formatTime,
  parseDateParts,
  toUtcMs,
  weekdayIndex,
} from './date-core';
import { formatMySqlDate, parseMySqlDate } from './date-format';
import { register } from './function-types';

function part(value: unknown, read: (parts: DateParts) => number): number | null {
  const parts = parseDateParts(value);
  return parts ? read(parts) : null;
}

function isoWeek(value: unknown): number | null {
  const parts = parseDateParts(value);
  if (!parts) return null;
  const date = new Date(toUtcMs(parts));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function dateDiff(a: unknown, b: unknown): number | null {
  const left = parseDateParts(a);
  const right = parseDateParts(b);
  if (!left || !right) return null;
  const leftDay = toUtcMs({ ...left, hour: 0, minute: 0, second: 0 });
  const rightDay = toUtcMs({ ...right, hour: 0, minute: 0, second: 0 });
  return Math.round((leftDay - rightDay) / 86400000);
}

/** Current-time functions (local and UTC flavours). */
function registerClockFunctions(db: SqlJsDatabase): void {
  const local = () => formatDateTime(new Date(), false);
  const utc = () => formatDateTime(new Date(), true);
  const time = () => formatTime(new Date());
  // The optional fractional-seconds precision argument is accepted and ignored (whole seconds only).
  const withPrecision = (fn: () => string) => (fsp: unknown) => {
    void fsp;
    return fn();
  };
  for (const name of ['now', 'sysdate', 'localtime', 'localtimestamp']) {
    register(db, name, local);
    register(db, name, withPrecision(local));
  }
  register(db, 'utc_timestamp', utc);
  register(db, 'utc_timestamp', withPrecision(utc));
  register(db, 'curtime', time);
  register(db, 'curtime', withPrecision(time));
  register(db, 'curdate', () => formatDate(new Date()));
  register(db, 'utc_date', () => formatDate(new Date(), true));
  register(db, 'utc_time', () => formatTime(new Date(), true));
}

/** Component extractors: YEAR, MONTH, DAY, ... */
function registerDatePartFunctions(db: SqlJsDatabase): void {
  register(db, 'year', (d) => part(d, (p) => p.year));
  register(db, 'month', (d) => part(d, (p) => p.month));
  register(db, 'day', (d) => part(d, (p) => p.day));
  register(db, 'dayofmonth', (d) => part(d, (p) => p.day));
  register(db, 'hour', (d) => part(d, (p) => p.hour));
  register(db, 'minute', (d) => part(d, (p) => p.minute));
  register(db, 'second', (d) => part(d, (p) => p.second));
  register(db, 'quarter', (d) => part(d, (p) => Math.floor((p.month + 2) / 3)));
  register(db, 'week', (d) => isoWeek(d));
  register(db, 'dayofweek', (d) => part(d, (p) => weekdayIndex(p) + 1));
  register(db, 'dayofyear', (d) => part(d, (p) => dayOfYear(p)));
  register(db, 'weekday', (d) => part(d, (p) => (weekdayIndex(p) + 6) % 7));
  register(db, 'datediff', (a, b) => dateDiff(a, b));
}

function registerUnixAndFormatFunctions(db: SqlJsDatabase): void {
  const fromUnixtime = (ts: unknown): string | null => {
    const n = Number(ts);
    if (ts === null || ts === undefined || !Number.isFinite(n)) return null;
    return formatDateTime(new Date(n * 1000), true);
  };
  register(db, 'unix_timestamp', () => Math.floor(Date.now() / 1000));
  register(db, 'unix_timestamp', (d) => {
    const parts = parseDateParts(d);
    return parts ? Math.floor(toUtcMs(parts) / 1000) : null;
  });
  register(db, 'from_unixtime', (ts) => fromUnixtime(ts));
  register(db, 'from_unixtime', (ts, fmt) => {
    const formatted = fromUnixtime(ts);
    if (formatted === null || fmt === null || fmt === undefined) return formatted;
    return formatMySqlDate(formatted, String(fmt));
  });
  register(db, 'date_format', (d, fmt) => {
    if (d === null || d === undefined || fmt === null || fmt === undefined) return null;
    return formatMySqlDate(d, String(fmt));
  });
  register(db, 'str_to_date', (s, fmt) => {
    if (s === null || s === undefined || fmt === null || fmt === undefined) return null;
    return parseMySqlDate(s, String(fmt));
  });
}

export function registerDateFunctions(db: SqlJsDatabase): void {
  registerClockFunctions(db);
  registerDatePartFunctions(db);
  registerUnixAndFormatFunctions(db);
}
