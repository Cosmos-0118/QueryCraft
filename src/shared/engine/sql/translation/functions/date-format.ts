import { MONTHS, WEEKDAYS, dayOfYear, pad, parseDateParts, asText, weekdayIndex } from './date-core';

const FORMAT_SPECIFIERS = 'Yy m c d e H h I i s S p j w M b W a %';

export function formatMySqlDate(value: unknown, format: string): string | null {
  const parts = parseDateParts(value);
  if (!parts) return null;
  let out = '';
  for (let i = 0; i < format.length; i += 1) {
    const ch = format[i];
    if (ch !== '%' || i === format.length - 1) {
      out += ch;
      continue;
    }
    const spec = format[i + 1];
    i += 1;
    if (spec === '%') {
      out += '%';
      continue;
    }
    if (spec === ' ' || !FORMAT_SPECIFIERS.includes(spec)) {
      throw new Error(`DATE_FORMAT does not support specifier %${spec}`);
    }
    const dow = weekdayIndex(parts);
    const hour12 = ((parts.hour + 11) % 12) + 1;
    switch (spec) {
      case 'Y': out += pad(parts.year, 4); break;
      case 'y': out += pad(parts.year % 100, 2); break;
      case 'm': out += pad(parts.month, 2); break;
      case 'c': out += String(parts.month); break;
      case 'd': out += pad(parts.day, 2); break;
      case 'e': out += String(parts.day); break;
      case 'H': out += pad(parts.hour, 2); break;
      case 'h':
      case 'I': out += pad(hour12, 2); break;
      case 'i': out += pad(parts.minute, 2); break;
      case 's':
      case 'S': out += pad(parts.second, 2); break;
      case 'p': out += parts.hour < 12 ? 'AM' : 'PM'; break;
      case 'j': out += pad(dayOfYear(parts), 3); break;
      case 'w': out += String(dow); break;
      case 'M': out += MONTHS[parts.month - 1] ?? ''; break;
      case 'b': out += (MONTHS[parts.month - 1] ?? '').slice(0, 3); break;
      case 'W': out += WEEKDAYS[dow] ?? ''; break;
      case 'a': out += (WEEKDAYS[dow] ?? '').slice(0, 3); break;
      default:
        throw new Error(`DATE_FORMAT does not support specifier %${spec}`);
    }
  }
  return out;
}

const STR_TO_DATE_WIDTH: Record<string, number> = { Y: 4, y: 2, m: 2, d: 2, H: 2, i: 2, s: 2 };

export function parseMySqlDate(value: unknown, format: string): string | null {
  const text = asText(value);
  if (text === null) return null;
  const fields = new Map<string, string>();
  let offset = 0;
  for (let i = 0; i < format.length; i += 1) {
    const ch = format[i];
    if (ch !== '%' || i === format.length - 1) {
      offset += 1;
      continue;
    }
    const spec = format[i + 1];
    i += 1;
    if (spec === '%') {
      offset += 1;
      continue;
    }
    const width = STR_TO_DATE_WIDTH[spec];
    if (!width) {
      throw new Error(`STR_TO_DATE does not support specifier %${spec}`);
    }
    fields.set(spec, text.slice(offset, offset + width));
    offset += width;
  }
  const year = fields.get('Y') ?? (fields.get('y') ? `20${fields.get('y')}` : null);
  if (!year) throw new Error('STR_TO_DATE requires a year specifier (%Y or %y)');
  const month = fields.get('m') ?? '01';
  const day = fields.get('d') ?? '01';
  const date = `${year}-${month}-${day}`;
  if (!fields.has('H') && !fields.has('i') && !fields.has('s')) return date;
  return `${date} ${fields.get('H') ?? '00'}:${fields.get('i') ?? '00'}:${fields.get('s') ?? '00'}`;
}
