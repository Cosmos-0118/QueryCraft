import type { SqlJsDatabase } from '../../types';
import {
  MONTHS,
  WEEKDAYS,
  type DateParts,
  formatDateParts,
  formatDatePartsDate,
  formatTimeSeconds,
  fromUtcMs,
  hasDatePart,
  parseDateParts,
  parseTimeSeconds,
  toUtcMs,
  weekdayIndex,
} from './date-core';
import { isNull, register, toNumber } from './function-types';

const EPOCH_DAYS = 719528; // TO_DAYS('1970-01-01')
const DAY_MS = 86400000;

function midnight(parts: DateParts): DateParts {
  return { ...parts, hour: 0, minute: 0, second: 0 };
}

function toDays(value: unknown): number | null {
  const parts = parseDateParts(value);
  if (!parts) return null;
  return Math.floor(toUtcMs(midnight(parts)) / DAY_MS) + EPOCH_DAYS;
}

function fromDays(value: unknown): string | null {
  const days = toNumber(value);
  if (days === null || days < 366) return days === null ? null : '0000-00-00';
  return formatDatePartsDate(fromUtcMs((Math.trunc(days) - EPOCH_DAYS) * DAY_MS));
}

function lastDay(value: unknown): string | null {
  const parts = parseDateParts(value);
  if (!parts) return null;
  const end = new Date(0);
  end.setUTCFullYear(parts.year, parts.month, 0);
  return formatDatePartsDate(fromUtcMs(end.getTime()));
}

function makeDate(yearValue: unknown, dayValue: unknown): string | null {
  const year = toNumber(yearValue);
  const day = toNumber(dayValue);
  if (year === null || day === null || day < 1 || year < 0) return null;
  const start = new Date(0);
  start.setUTCFullYear(Math.trunc(year), 0, 1);
  return formatDatePartsDate(fromUtcMs(start.getTime() + (Math.trunc(day) - 1) * DAY_MS));
}

function makeTime(hourValue: unknown, minuteValue: unknown, secondValue: unknown): string | null {
  const hours = toNumber(hourValue);
  const minutes = toNumber(minuteValue);
  const seconds = toNumber(secondValue);
  if (hours === null || minutes === null || seconds === null) return null;
  if (minutes < 0 || minutes > 59 || seconds < 0 || seconds >= 60) return null;
  const total = Math.abs(Math.trunc(hours)) * 3600 + Math.trunc(minutes) * 60 + Math.trunc(seconds);
  return formatTimeSeconds(hours < 0 ? -total : total);
}

/** ADDTIME/SUBTIME: datetime + time -> datetime, time + time -> time. */
function shiftTime(base: unknown, delta: unknown, sign: 1 | -1): string | null {
  const offset = parseTimeSeconds(delta);
  if (isNull(base) || offset === null) return null;
  if (hasDatePart(base)) {
    const parts = parseDateParts(base);
    if (!parts) return null;
    return formatDateParts(fromUtcMs(toUtcMs(parts) + sign * offset * 1000));
  }
  const seconds = parseTimeSeconds(base);
  return seconds === null ? null : formatTimeSeconds(seconds + sign * offset);
}

/** TIMEDIFF(a, b) in MySQL `[-]HH:MM:SS`; both operands must be the same kind (datetime or time). */
function timeDiff(a: unknown, b: unknown): string | null {
  if (isNull(a) || isNull(b)) return null;
  if (hasDatePart(a) !== hasDatePart(b)) return null;
  if (hasDatePart(a)) {
    const left = parseDateParts(a);
    const right = parseDateParts(b);
    if (!left || !right) return null;
    return formatTimeSeconds((toUtcMs(left) - toUtcMs(right)) / 1000);
  }
  const left = parseTimeSeconds(a);
  const right = parseTimeSeconds(b);
  return left === null || right === null ? null : formatTimeSeconds(left - right);
}

function monthsBetween(from: DateParts, to: DateParts): number {
  let months = (to.year - from.year) * 12 + (to.month - from.month);
  const fromRest = [from.day, from.hour, from.minute, from.second];
  const toRest = [to.day, to.hour, to.minute, to.second];
  const cmp = fromRest.reduce((acc, value, i) => (acc !== 0 ? acc : Math.sign(toRest[i] - value)), 0);
  if (months > 0 && cmp < 0) months -= 1;
  if (months < 0 && cmp > 0) months += 1;
  return months;
}

/** Backing function for `TIMESTAMPDIFF(unit, begin, end)` = end - begin, truncated toward zero. */
function timestampDiff(unitValue: unknown, begin: unknown, end: unknown): number | null {
  const from = parseDateParts(begin);
  const to = parseDateParts(end);
  if (isNull(unitValue) || !from || !to) return null;
  const unit = String(unitValue).toUpperCase();
  const seconds = (toUtcMs(to) - toUtcMs(from)) / 1000;
  switch (unit) {
    case 'MICROSECOND': return seconds * 1_000_000;
    case 'SECOND': return Math.trunc(seconds);
    case 'MINUTE': return Math.trunc(seconds / 60);
    case 'HOUR': return Math.trunc(seconds / 3600);
    case 'DAY': return Math.trunc(seconds / 86400);
    case 'WEEK': return Math.trunc(seconds / 604800);
    case 'MONTH': return monthsBetween(from, to);
    case 'QUARTER': return Math.trunc(monthsBetween(from, to) / 3);
    case 'YEAR': return Math.trunc(monthsBetween(from, to) / 12);
    default: throw new Error(`TIMESTAMPDIFF does not support unit ${String(unitValue)}`);
  }
}

export function registerCalendarFunctions(db: SqlJsDatabase): void {
  register(db, 'monthname', (d) => {
    const parts = parseDateParts(d);
    return parts ? (MONTHS[parts.month - 1] ?? null) : null;
  });
  register(db, 'dayname', (d) => {
    const parts = parseDateParts(d);
    return parts ? (WEEKDAYS[weekdayIndex(parts)] ?? null) : null;
  });
  register(db, 'last_day', (d) => lastDay(d));
  register(db, 'makedate', (y, d) => makeDate(y, d));
  register(db, 'maketime', (h, m, s) => makeTime(h, m, s));
  register(db, 'to_days', (d) => toDays(d));
  register(db, 'from_days', (n) => fromDays(n));
  register(db, 'time_to_sec', (t) => parseTimeSeconds(t));
  register(db, 'sec_to_time', (s) => {
    const seconds = toNumber(s);
    return seconds === null ? null : formatTimeSeconds(Math.round(seconds));
  });
  register(db, 'addtime', (a, b) => shiftTime(a, b, 1));
  register(db, 'subtime', (a, b) => shiftTime(a, b, -1));
  register(db, 'timediff', (a, b) => timeDiff(a, b));
  register(db, '__qc_timestampdiff', (unit, a, b) => timestampDiff(unit, a, b));
}
