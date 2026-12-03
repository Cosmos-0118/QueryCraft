import type { SqlJsDatabase } from '../../types';
import { isNull, register, toNumber, toText, utf8Bytes } from './function-types';

const SOUNDEX_CODES = '01230120022455012623010202';

/** MySQL SOUNDEX: not truncated to four characters, vowels never reset the previous code. */
export function soundex(value: string): string {
  const letters = value.toUpperCase().replace(/[^A-Z]/g, '');
  if (!letters) return '';
  const code = (ch: string) => SOUNDEX_CODES[ch.charCodeAt(0) - 65];
  let out = letters[0];
  let last = code(letters[0]);
  for (const ch of letters.slice(1)) {
    const next = code(ch);
    if (next !== '0' && next !== last) {
      out += next;
      last = next;
    }
  }
  return out.padEnd(4, '0');
}

/** SET column validator: '' or a comma-separated list whose members are all allowed. */
function validSet(value: unknown, allowedJson: unknown): number | null {
  if (isNull(value)) return null;
  const allowed = new Set(JSON.parse(String(allowedJson)) as string[]);
  const text = String(value);
  if (text === '') return 1;
  return text.split(',').every((member) => allowed.has(member)) ? 1 : 0;
}

/** TRIM with a multi-character remstr: strips whole repeated occurrences, unlike SQLite's character-set trim. */
function trimBy(modeValue: unknown, strValue: unknown, remValue: unknown): string | null {
  const str = toText(strValue);
  const rem = toText(remValue);
  if (str === null || rem === null) return null;
  const mode = String(modeValue).toUpperCase();
  let out = str;
  if (rem === '') return out;
  if (mode !== 'TRAILING') while (out.startsWith(rem)) out = out.slice(rem.length);
  if (mode !== 'LEADING') while (out.endsWith(rem) && out.length > 0) out = out.slice(0, -rem.length);
  return out;
}

function chars(value: string): string[] {
  return Array.from(value);
}

/** MySQL SUBSTRING semantics: 1-based, negative positions count from the end, 0 yields ''. */
function mid(value: unknown, posValue: unknown, lenValue?: unknown): string | null {
  const text = toText(value);
  const pos = toNumber(posValue);
  if (text === null || pos === null) return null;
  const all = chars(text);
  const start = pos > 0 ? Math.trunc(pos) - 1 : pos < 0 ? all.length + Math.trunc(pos) : -1;
  if (start < 0 || start >= all.length) return '';
  if (lenValue === undefined) return all.slice(start).join('');
  const length = toNumber(lenValue);
  if (length === null) return null;
  return length < 1 ? '' : all.slice(start, start + Math.trunc(length)).join('');
}

function locate(subValue: unknown, strValue: unknown, posValue?: unknown): number | null {
  const sub = toText(subValue);
  const str = toText(strValue);
  const pos = posValue === undefined ? 1 : toNumber(posValue);
  if (sub === null || str === null || pos === null) return null;
  const all = chars(str.toLowerCase());
  const needle = chars(sub.toLowerCase()).join('');
  if (pos < 1) return 0;
  const from = Math.trunc(pos) - 1;
  if (from > all.length) return 0;
  const offset = all.slice(from).join('').indexOf(needle);
  if (offset < 0) return 0;
  return from + chars(all.slice(from).join('').slice(0, offset)).length + 1;
}

function substringIndex(strValue: unknown, delimValue: unknown, countValue: unknown): string | null {
  const str = toText(strValue);
  const delim = toText(delimValue);
  const count = toNumber(countValue);
  if (str === null || delim === null || count === null) return null;
  if (delim === '' || count === 0) return '';
  const parts = str.split(delim);
  const n = Math.trunc(count);
  if (Math.abs(n) >= parts.length) return str;
  return n > 0 ? parts.slice(0, n).join(delim) : parts.slice(n).join(delim);
}

function pad(strValue: unknown, lenValue: unknown, padValue: unknown, left: boolean): string | null {
  const str = toText(strValue);
  const len = toNumber(lenValue);
  const fill = toText(padValue);
  if (str === null || len === null || fill === null || len < 0) return null;
  const target = Math.trunc(len);
  const all = chars(str);
  if (all.length >= target) return all.slice(0, target).join('');
  if (fill === '') return null;
  const fillChars = chars(fill);
  const missing = target - all.length;
  const filler = Array.from({ length: missing }, (_, i) => fillChars[i % fillChars.length]).join('');
  return left ? filler + str : str + filler;
}

function findInSet(needleValue: unknown, listValue: unknown): number | null {
  const needle = toText(needleValue);
  const list = toText(listValue);
  if (needle === null || list === null) return null;
  if (needle.includes(',')) return 0;
  const index = list.split(',').findIndex((item) => item.toLowerCase() === needle.toLowerCase());
  return index + 1;
}

function formatNumber(value: unknown, decimalsValue: unknown): string | null {
  const x = toNumber(value);
  const decimalsRaw = toNumber(decimalsValue);
  if (x === null || decimalsRaw === null) return null;
  const decimals = Math.max(0, Math.min(30, Math.trunc(decimalsRaw)));
  const rounded = Number(`${Math.round(Number(`${Math.abs(x)}e${decimals}`))}e-${decimals}`);
  const fixed = Number.isFinite(rounded) ? rounded.toFixed(decimals) : Math.abs(x).toFixed(decimals);
  const [whole, fraction] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = x < 0 && Number(fixed) !== 0 ? '-' : '';
  return `${sign}${grouped}${fraction ? `.${fraction}` : ''}`;
}

function compareText(a: unknown, b: unknown): number | null {
  const left = toText(a);
  const right = toText(b);
  if (left === null || right === null) return null;
  return Math.sign(left.localeCompare(right, undefined, { sensitivity: 'base' }));
}

function registerLengthAndCase(db: SqlJsDatabase): void {
  const length = (s: unknown) => { const t = toText(s); return t === null ? null : chars(t).length; };
  register(db, 'char_length', length);
  register(db, 'character_length', length);
  register(db, 'bit_length', (s) => { const t = toText(s); return t === null ? null : utf8Bytes(t).length * 8; });
  register(db, 'lcase', (s) => { const t = toText(s); return t === null ? null : t.toLowerCase(); });
  register(db, 'ucase', (s) => { const t = toText(s); return t === null ? null : t.toUpperCase(); });
  register(db, 'ascii', (s) => {
    const t = toText(s);
    return t === null ? null : (t === '' ? 0 : utf8Bytes(t)[0]);
  });
  register(db, 'ord', (s) => {
    const t = toText(s);
    if (t === null) return null;
    if (t === '') return 0;
    return Array.from(utf8Bytes(chars(t)[0])).reduce((acc, byte) => acc * 256 + byte, 0);
  });
  register(db, 'soundex', (s) => { const t = toText(s); return t === null ? null : soundex(t); });
  register(db, '__qc_valid_set', (value, allowed) => validSet(value, allowed));
}

function registerSlicing(db: SqlJsDatabase): void {
  register(db, 'left', (s, n) => {
    const t = toText(s);
    const count = toNumber(n);
    if (t === null || count === null) return null;
    return count <= 0 ? '' : chars(t).slice(0, Math.trunc(count)).join('');
  });
  register(db, 'right', (s, n) => {
    const t = toText(s);
    const count = toNumber(n);
    if (t === null || count === null) return null;
    return count <= 0 ? '' : chars(t).slice(-Math.trunc(count)).join('');
  });
  register(db, 'mid', (s, p) => mid(s, p));
  register(db, 'mid', (s, p, l) => mid(s, p, l));
  register(db, 'substring_index', (s, d, c) => substringIndex(s, d, c));
  register(db, 'locate', (sub, s) => locate(sub, s));
  register(db, 'locate', (sub, s, p) => locate(sub, s, p));
}

function registerPaddingAndSearch(db: SqlJsDatabase): void {
  register(db, 'repeat', (s, n) => {
    const t = toText(s);
    const count = toNumber(n);
    if (t === null || count === null) return null;
    return count <= 0 ? '' : t.repeat(Math.min(Math.trunc(count), 1_000_000));
  });
  register(db, 'space', (n) => {
    const count = toNumber(n);
    return count === null ? null : ' '.repeat(Math.max(0, Math.min(Math.trunc(count), 1_000_000)));
  });
  register(db, 'lpad', (s, n, p) => pad(s, n, p, true));
  register(db, 'rpad', (s, n, p) => pad(s, n, p, false));
  register(db, 'find_in_set', (needle, list) => findInSet(needle, list));
  register(db, 'strcmp', (a, b) => compareText(a, b));
  register(db, 'format', (x, d) => formatNumber(x, d));
  register(db, '__qc_trim', (mode, s, rem) => trimBy(mode, s, rem));
}

export function registerStringFunctions(db: SqlJsDatabase): void {
  registerLengthAndCase(db);
  registerSlicing(db);
  registerPaddingAndSearch(db);
}
