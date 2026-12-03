import type { SqlJsDatabase } from '../../types';
import { isNull, register, toNumber, toText, utf8Bytes } from './function-types';
import { crc32, md5Hex } from './hash';
import { radixString } from './radix';

const RAND_MAX = 0x3fffffff;

/** MySQL's seeded RAND(N): first value of the generator initialised from N. */
function seededRand(seedValue: unknown): number | null {
  const seed = toNumber(seedValue);
  if (seed === null) return null;
  const n = BigInt(Math.trunc(seed) >>> 0);
  const max = BigInt(RAND_MAX);
  const seed1 = (n * BigInt(0x10001) + BigInt(55555555)) % max;
  const seed2 = (n * BigInt(0x10000001)) % max;
  return Number((seed1 * BigInt(3) + seed2) % max) / RAND_MAX;
}

/** TRUNCATE(x, d): toward zero, a negative `d` truncates digits left of the decimal point. */
function truncate(xValue: unknown, dValue: unknown): number | null {
  const x = toNumber(xValue);
  const d = toNumber(dValue);
  if (x === null || d === null) return null;
  const digits = Math.trunc(d);
  const shifted = Math.trunc(Number(`${x}e${digits}`));
  const result = Number(`${shifted}e${-digits}`);
  return Number.isFinite(result) ? result : Math.trunc(x * 10 ** digits) / 10 ** digits;
}

function logBase(baseValue: unknown, xValue: unknown): number | null {
  const base = toNumber(baseValue);
  const x = toNumber(xValue);
  if (base === null || x === null || base <= 0 || base === 1 || x <= 0) return null;
  return Math.log(x) / Math.log(base);
}

function naturalLog(value: unknown): number | null {
  const x = toNumber(value);
  return x === null || x <= 0 ? null : Math.log(x);
}

function inetAton(value: unknown): number | null {
  const text = toText(value);
  if (text === null || !/^\d{1,3}(\.\d{1,3}){0,3}$/.test(text)) return null;
  const parts = text.split('.').map(Number);
  if (parts.some((part) => part > 255)) return null;
  const last = parts.pop() ?? 0;
  const head = parts.reduce((acc, part, i) => acc + part * 256 ** (3 - i), 0);
  if (last >= 256 ** (4 - parts.length)) return null;
  return head + last;
}

function inetNtoa(value: unknown): string | null {
  const n = toNumber(value);
  if (n === null || n < 0 || n > 0xffffffff) return null;
  const int = Math.trunc(n);
  return [24, 16, 8, 0].map((shift) => Math.floor(int / 2 ** shift) % 256).join('.');
}

function uuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function registerNumeric(db: SqlJsDatabase): void {
  const unary = (fn: (x: number) => number | null) => (v: unknown) => {
    const x = toNumber(v);
    return x === null ? null : fn(x);
  };
  register(db, 'pow', (x, y) => {
    const a = toNumber(x);
    const b = toNumber(y);
    if (a === null || b === null) return null;
    const out = a ** b;
    return Number.isFinite(out) ? out : null;
  });
  register(db, 'ceiling', unary((x) => Math.ceil(x)));
  register(db, 'ln', naturalLog);
  register(db, 'log', naturalLog);
  register(db, 'log', (b, x) => logBase(b, x));
  register(db, 'log2', unary((x) => (x <= 0 ? null : Math.log2(x))));
  register(db, 'truncate', (x, d) => truncate(x, d));
  register(db, 'mod', (a, b) => {
    const left = toNumber(a);
    const right = toNumber(b);
    return left === null || right === null || right === 0 ? null : left % right;
  });
  register(db, 'rand', () => Math.random());
  register(db, 'rand', (seed) => seededRand(seed));
}

function registerRadixAndHash(db: SqlJsDatabase): void {
  register(db, 'bin', (n) => radixString(n, 2));
  register(db, 'oct', (n) => radixString(n, 8));
  register(db, 'conv', (n, from, to) => {
    const base = toNumber(from);
    const target = toNumber(to);
    if (isNull(n) || base === null || target === null) return null;
    return radixString(n, target, base);
  });
  register(db, 'crc32', (s) => { const t = toText(s); return t === null ? null : crc32(utf8Bytes(t)); });
  register(db, 'md5', (s) => { const t = toText(s); return t === null ? null : md5Hex(utf8Bytes(t)); });
  register(db, 'uuid', () => uuid());
  register(db, 'inet_aton', (ip) => inetAton(ip));
  register(db, 'inet_ntoa', (n) => inetNtoa(n));
}

export function registerMathMiscFunctions(db: SqlJsDatabase): void {
  registerNumeric(db);
  registerRadixAndHash(db);
  register(db, 'isnull', (x) => (isNull(x) ? 1 : 0));
  register(db, 'nvl', (a, b) => (isNull(a) ? b : a));
}
