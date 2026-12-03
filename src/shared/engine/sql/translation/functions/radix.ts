import { toNumber } from './function-types';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ZERO = BigInt(0);
const UINT64 = BigInt('18446744073709551616');

function parseInBase(text: string, base: number): bigint {
  const source = text.trim().toUpperCase();
  const negative = source.startsWith('-');
  let value = ZERO;
  for (const ch of negative ? source.slice(1) : source) {
    const digit = DIGITS.indexOf(ch);
    if (digit < 0 || digit >= base) break;
    value = value * BigInt(base) + BigInt(digit);
  }
  return negative ? -value : value;
}

/**
 * Backs BIN/OCT/CONV. `target` > 0 renders unsigned 64-bit (negatives wrap), `target` < 0 renders signed.
 * Returns NULL for bases outside 2..36 like MySQL.
 */
export function radixString(input: unknown, target: number, from = 10): string | null {
  const sourceBase = Math.abs(Math.trunc(from));
  const targetBase = Math.abs(Math.trunc(target));
  if (sourceBase < 2 || sourceBase > 36 || targetBase < 2 || targetBase > 36) return null;
  let value: bigint;
  if (typeof input === 'number' || from === 10) {
    const n = toNumber(input);
    value = n === null ? parseInBase(String(input), sourceBase) : BigInt(Math.trunc(n));
  } else {
    value = parseInBase(String(input), sourceBase);
  }
  const signed = target < 0;
  if (!signed && value < ZERO) value = ((value % UINT64) + UINT64) % UINT64;
  const negative = signed && value < ZERO;
  return `${negative ? '-' : ''}${(negative ? -value : value).toString(targetBase).toUpperCase()}`;
}
