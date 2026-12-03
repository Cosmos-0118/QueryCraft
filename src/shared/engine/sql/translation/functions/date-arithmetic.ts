import type { SqlJsDatabase } from '../../types';
import {
  type DateParts,
  formatDateParts,
  formatDatePartsDate,
  fromUtcMs,
  hasDatePart,
  parseDateParts,
  toUtcMs,
} from './date-core';
import { isNull, register, toNumber } from './function-types';

type SimpleUnit = 'MICROSECOND' | 'SECOND' | 'MINUTE' | 'HOUR' | 'DAY' | 'WEEK' | 'MONTH' | 'QUARTER' | 'YEAR';

const COMPOUND_UNITS: Record<string, SimpleUnit[]> = {
  YEAR_MONTH: ['YEAR', 'MONTH'],
  DAY_HOUR: ['DAY', 'HOUR'],
  DAY_MINUTE: ['DAY', 'HOUR', 'MINUTE'],
  DAY_SECOND: ['DAY', 'HOUR', 'MINUTE', 'SECOND'],
  HOUR_MINUTE: ['HOUR', 'MINUTE'],
  HOUR_SECOND: ['HOUR', 'MINUTE', 'SECOND'],
  MINUTE_SECOND: ['MINUTE', 'SECOND'],
};
const SIMPLE_UNITS = new Set<string>(['MICROSECOND', 'SECOND', 'MINUTE', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR']);
const DATE_ONLY_UNITS = new Set<string>(['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR']);
const SECONDS_PER_UNIT: Partial<Record<SimpleUnit, number>> = {
  MICROSECOND: 1e-6, SECOND: 1, MINUTE: 60, HOUR: 3600, DAY: 86400, WEEK: 604800,
};

type Interval = Array<[SimpleUnit, number]>;

/** Turn `(amount, unit)` into per-unit components; compound units parse strings such as '1:30'. */
function expandInterval(amount: unknown, unitValue: string): Interval {
  const unit = unitValue.toUpperCase();
  if (SIMPLE_UNITS.has(unit)) {
    const n = toNumber(amount);
    if (n === null) throw new Error('NULL_AMOUNT');
    return [[unit as SimpleUnit, Math.round(n)]];
  }
  const units = COMPOUND_UNITS[unit];
  if (!units) throw new Error(`Interval unit ${unitValue} is not supported`);
  const text = String(amount).trim();
  const numbers = (text.match(/\d+/g) ?? []).map(Number);
  const sign = text.startsWith('-') ? -1 : 1;
  // Missing leading components are zero: '30' for HOUR_MINUTE means 30 minutes.
  const aligned = [...Array<number>(Math.max(0, units.length - numbers.length)).fill(0), ...numbers].slice(-units.length);
  return units.map((u, i): [SimpleUnit, number] => [u, sign * aligned[i]]);
}

function addMonths(parts: DateParts, months: number): DateParts {
  const total = parts.year * 12 + (parts.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return { ...parts, year, month, day: Math.min(parts.day, daysIn(year, month)) };
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function lastOfFeb(year: number): number {
  return isLeap(year) ? 29 : 28;
}

function daysIn(year: number, month: number): number {
  if (month === 2) return lastOfFeb(year);
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** DATE_ADD / DATE_SUB semantics: month-end clamping, DATE result for date-only inputs and date units. */
export function shiftDate(base: unknown, amount: unknown, unit: unknown, sign: 1 | -1): string | null {
  if (isNull(base) || isNull(amount) || isNull(unit)) return null;
  const parts = parseDateParts(base);
  if (!parts) return null;
  let interval: Interval;
  try {
    interval = expandInterval(amount, String(unit));
  } catch (error) {
    if (error instanceof Error && error.message === 'NULL_AMOUNT') return null;
    throw error;
  }
  let months = 0;
  let seconds = 0;
  for (const [u, n] of interval) {
    const signed = sign * n;
    if (u === 'MONTH') months += signed;
    else if (u === 'QUARTER') months += signed * 3;
    else if (u === 'YEAR') months += signed * 12;
    else seconds += signed * (SECONDS_PER_UNIT[u] ?? 0);
  }
  const shifted = addMonths(parts, months);
  const result = fromUtcMs(toUtcMs(shifted) + Math.round(seconds) * 1000);
  const dateOnly = !hasTime(base) && interval.every(([u]) => DATE_ONLY_UNITS.has(u));
  return dateOnly ? formatDatePartsDate(result) : formatDateParts(result);
}

function hasTime(value: unknown): boolean {
  return hasDatePart(value) && /[ T]\d{2}:\d{2}/.test(String(value));
}

export function registerDateArithmetic(db: SqlJsDatabase): void {
  register(db, '__qc_date_add', (base, amount, unit) => shiftDate(base, amount, unit, 1));
  register(db, '__qc_date_sub', (base, amount, unit) => shiftDate(base, amount, unit, -1));
}
