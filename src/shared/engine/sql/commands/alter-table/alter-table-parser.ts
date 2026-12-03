import {
  consumeQuoted,
  findMatchingParen,
  parseLeadingIdentifier,
  quoteSqliteIdentifier,
  splitTopLevelComma,
} from '../../lexer/sql-primitives';
import { parseTableOptions, type TableOptions } from './table-options';

export interface ColumnPosition {
  first: boolean;
  after?: string;
}

export type AlterTableOperation =
  | { kind: 'modify'; definition: string; position?: ColumnPosition }
  | { kind: 'change'; from: string; definition: string; position?: ColumnPosition }
  | { kind: 'rename-column'; from: string; to: string }
  | { kind: 'drop-column'; name: string }
  | { kind: 'add-column'; definition: string; position?: ColumnPosition }
  | { kind: 'rename-table'; name: string }
  | { kind: 'add-index'; unique: boolean; name?: string; columns: string }
  | { kind: 'drop-index'; name: string }
  | { kind: 'drop-primary-key' }
  | { kind: 'drop-foreign-key'; name: string }
  | { kind: 'drop-constraint'; name: string; only?: 'check' }
  | { kind: 'rename-index'; from: string; to: string }
  | ({ kind: 'table-options' } & TableOptions)
  | { kind: 'set-default'; column: string; expression: string }
  | { kind: 'drop-default'; column: string }
  | { kind: 'add-primary-key'; columns: string }
  | { kind: 'add-unique'; columns: string; name?: string }
  | { kind: 'add-constraint'; body: string }
  | { kind: 'add-foreign-key'; clause: string }
  | { kind: 'add-check'; expression: string };

export type ParsedAlterTable =
  | { ok: true; database?: string; table: string; operations: AlterTableOperation[] }
  | { ok: false; error: string };

function takePosition(body: string): { body: string; position?: ColumnPosition; error?: string } {
  let depth = 0;
  let inString = false;
  let quote = '';
  let cut = -1;
  let kind: 'first' | 'after' | null = null;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) {
        if (body[i + 1] === quote) { i += 1; continue; }
        inString = false;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      inString = true;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth !== 0) continue;
    if (/\sFIRST\s*$/i.test(body.slice(i))) {
      cut = i;
      kind = 'first';
      break;
    }
    const after = /^\sAFTER\s+/i.exec(body.slice(i));
    if (after) {
      cut = i;
      kind = 'after';
      break;
    }
  }
  if (cut < 0 || !kind) return { body: body.trim() };
  const tail = body.slice(cut).trim();
  const head = body.slice(0, cut).trim();
  if (kind === 'first') {
    if (!/^FIRST$/i.test(tail)) return { body, error: 'Invalid FIRST clause' };
    return { body: head, position: { first: true } };
  }
  const afterName = /^AFTER\s+([\s\S]+)$/i.exec(tail);
  const parsed = afterName ? parseLeadingIdentifier(afterName[1]) : null;
  if (!parsed || parsed.rest.trim()) return { body, error: 'Invalid AFTER clause' };
  return { body: head, position: { first: false, after: parsed.identifier } };
}

function ensureNoTail(rest: string, error: string): string | null {
  return rest.trim() ? error : null;
}

export function parseAlterTable(sql: string): ParsedAlterTable {
  const cleaned = sql.trim().replace(/;\s*$/, '').trim();
  if (!/^ALTER\s+TABLE\b/i.test(cleaned)) return { ok: false, error: 'Not an ALTER TABLE statement' };
  const after = cleaned.replace(/^ALTER\s+TABLE\s+/i, '');
  const tableParsed = parseLeadingIdentifier(after);
  if (!tableParsed) return { ok: false, error: 'SQL syntax error in ALTER TABLE' };
  let database: string | undefined;
  let table = tableParsed.identifier;
  let rest = tableParsed.rest.trim();
  if (rest.startsWith('.')) {
    const next = parseLeadingIdentifier(rest.slice(1));
    if (!next) return { ok: false, error: 'SQL syntax error in ALTER TABLE' };
    database = table;
    table = next.identifier;
    rest = next.rest.trim();
  }
  const pieces = splitTopLevelComma(rest);
  if (pieces.length === 0) return { ok: false, error: 'SQL syntax error in ALTER TABLE' };
  const operations: AlterTableOperation[] = [];
  for (const piece of pieces) {
    const parsed = parseOperation(piece.trim());
    if ('error' in parsed) return { ok: false, error: parsed.error };
    operations.push(parsed.operation);
  }
  return { ok: true, database, table, operations };
}

function parseOperation(operation: string): { operation: AlterTableOperation } | { error: string } {
  const options = parseTableOptions(operation);
  if (options) return { operation: { kind: 'table-options', ...options } };
  if (/^DROP\s+PRIMARY\s+KEY\s*$/i.test(operation)) return { operation: { kind: 'drop-primary-key' } };
  const dropFk = /^DROP\s+FOREIGN\s+KEY\s+(.+)$/i.exec(operation);
  if (dropFk) {
    const name = parseLeadingIdentifier(dropFk[1]);
    if (!name || name.rest.trim()) return { error: 'Invalid ALTER TABLE DROP FOREIGN KEY syntax' };
    return { operation: { kind: 'drop-foreign-key', name: name.identifier } };
  }
  const dropConstraint = /^DROP\s+(CONSTRAINT|CHECK)\s+(.+)$/i.exec(operation);
  if (dropConstraint) {
    const name = parseLeadingIdentifier(dropConstraint[2]);
    if (!name || name.rest.trim()) return { error: `Invalid ALTER TABLE DROP ${dropConstraint[1].toUpperCase()} syntax` };
    const only = dropConstraint[1].toUpperCase() === 'CHECK' ? 'check' : undefined;
    return { operation: { kind: 'drop-constraint', name: name.identifier, only } };
  }
  const dropIndex = /^DROP\s+(?:INDEX|KEY)\s+(.+)$/i.exec(operation);
  if (dropIndex) {
    const name = parseLeadingIdentifier(dropIndex[1]);
    if (!name || name.rest.trim()) return { error: 'Invalid ALTER TABLE DROP INDEX syntax' };
    return { operation: { kind: 'drop-index', name: name.identifier } };
  }
  const dropColumn = /^DROP(?:\s+COLUMN)?\s+(.+)$/i.exec(operation);
  if (dropColumn) {
    const name = parseLeadingIdentifier(dropColumn[1]);
    if (!name) return { error: 'Invalid ALTER TABLE DROP COLUMN syntax' };
    const tail = ensureNoTail(name.rest, `SQL syntax error near '${name.rest.trim()}'`);
    if (tail) return { error: tail };
    return { operation: { kind: 'drop-column', name: name.identifier } };
  }
  if (/^ADD\s+(?:FULLTEXT|SPATIAL)\b/i.test(operation)) {
    return { error: 'FULLTEXT and SPATIAL indexes are not supported' };
  }
  const addCheck = /^ADD\s+CHECK\s*(\([\s\S]+\))\s*$/i.exec(operation);
  if (addCheck) return { operation: { kind: 'add-check', expression: addCheck[1] } };
  const modify = /^MODIFY(?:\s+COLUMN)?\s+([\s\S]+)$/i.exec(operation);
  if (modify) {
    const positioned = takePosition(modify[1].trim());
    if (positioned.error || !positioned.body) return { error: positioned.error ?? 'Invalid ALTER TABLE MODIFY syntax' };
    return { operation: { kind: 'modify', definition: positioned.body, position: positioned.position } };
  }
  const change = /^CHANGE(?:\s+COLUMN)?\s+([\s\S]+)$/i.exec(operation);
  if (change) {
    const positioned = takePosition(change[1].trim());
    if (positioned.error) return { error: positioned.error };
    const source = parseLeadingIdentifier(positioned.body);
    if (!source || !source.rest.trim()) return { error: 'Invalid ALTER TABLE CHANGE syntax' };
    return { operation: { kind: 'change', from: source.identifier, definition: source.rest.trim(), position: positioned.position } };
  }
  const renameColumn = /^RENAME\s+COLUMN\s+([\s\S]+)$/i.exec(operation);
  if (renameColumn) {
    const source = parseLeadingIdentifier(renameColumn[1]);
    const toWord = source ? /^\s*TO\s+/i.exec(source.rest) : null;
    const target = source && toWord ? parseLeadingIdentifier(source.rest.slice(toWord[0].length)) : null;
    if (!source || !target || target.rest.trim()) return { error: 'Invalid ALTER TABLE RENAME COLUMN syntax' };
    return { operation: { kind: 'rename-column', from: source.identifier, to: target.identifier } };
  }
  const renameIndex = /^RENAME\s+(?:INDEX|KEY)\s+([\s\S]+)$/i.exec(operation);
  if (renameIndex) {
    const source = parseLeadingIdentifier(renameIndex[1]);
    const toWord = source ? /^\s+TO\s+/i.exec(source.rest) : null;
    const target = source && toWord ? parseLeadingIdentifier(source.rest.slice(toWord[0].length)) : null;
    if (!source || !target || target.rest.trim()) return { error: 'Invalid ALTER TABLE RENAME INDEX syntax' };
    return { operation: { kind: 'rename-index', from: source.identifier, to: target.identifier } };
  }
  const renameTable = /^RENAME\s+(?:(?:TO|AS)\s+)?(?!(?:INDEX|KEY|COLUMN)\b)(.+)$/i.exec(operation);
  if (renameTable && !/^RENAME\s+COLUMN\b/i.test(operation)) {
    const next = parseLeadingIdentifier(renameTable[1]);
    if (!next || next.rest.trim()) return { error: 'Invalid ALTER TABLE RENAME TO syntax' };
    return { operation: { kind: 'rename-table', name: next.identifier } };
  }
  const addIndex = /^ADD\s+(UNIQUE\s+)?(?:INDEX|KEY)\s+([\s\S]+)$/i.exec(operation);
  if (addIndex) {
    const body = addIndex[2].trim();
    const named = /^(?:(\S+)\s+)?\(([\s\S]*)\)$/i.exec(body);
    if (!named) return { error: 'Invalid ALTER TABLE ADD INDEX syntax' };
    const name = named[1] && !/^\($/.test(named[1]) ? parseLeadingIdentifier(named[1])?.identifier : undefined;
    return { operation: { kind: 'add-index', unique: Boolean(addIndex[1]), name, columns: named[2] } };
  }
  const alterDefault = /^ALTER\s+(?:COLUMN\s+)?(\S+)\s+(SET\s+DEFAULT\s+([\s\S]+)|DROP\s+DEFAULT)\s*$/i.exec(operation);
  if (alterDefault) {
    const column = parseLeadingIdentifier(alterDefault[1]);
    if (!column || column.rest.trim()) return { error: 'Invalid ALTER TABLE ALTER COLUMN syntax' };
    if (/^DROP\s+DEFAULT$/i.test(alterDefault[2])) return { operation: { kind: 'drop-default', column: column.identifier } };
    const expression = (alterDefault[3] ?? '').trim();
    if (!expression) return { error: 'SET DEFAULT requires a default expression' };
    return { operation: { kind: 'set-default', column: column.identifier, expression } };
  }
  const addPk = /^ADD\s+PRIMARY\s+KEY\s*(\([\s\S]+\))\s*$/i.exec(operation);
  if (addPk) return { operation: { kind: 'add-primary-key', columns: addPk[1] } };
  const addUnique = /^ADD\s+(?:CONSTRAINT\s+(?!UNIQUE\b)([^\s(]+)\s+)?UNIQUE(?:\s+(?:INDEX|KEY))?(?:\s+([^\s(]+))?\s*(\([\s\S]+\))\s*$/i.exec(operation);
  if (addUnique) {
    const named = addUnique[2] ?? addUnique[1];
    const name = named ? parseLeadingIdentifier(named)?.identifier : undefined;
    return { operation: { kind: 'add-unique', columns: addUnique[3], name } };
  }
  const addFk = /^ADD\s+(?:CONSTRAINT\s+([^\s(]+)\s+)?FOREIGN\s+KEY\b([\s\S]+)$/i.exec(operation);
  if (addFk) {
    const name = addFk[1] ? parseLeadingIdentifier(addFk[1])?.identifier : undefined;
    const prefix = name ? `CONSTRAINT ${quoteSqliteIdentifier(name)} ` : '';
    return { operation: { kind: 'add-foreign-key', clause: `${prefix}FOREIGN KEY ${addFk[2].trim()}` } };
  }
  const addConstraint = /^ADD\s+CONSTRAINT\s+([\s\S]+)$/i.exec(operation);
  if (addConstraint) {
    if (!/^(?:\S+\s+)?(?:PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK)\b/i.test(addConstraint[1].trim())) {
      return { error: `Unsupported ALTER TABLE operation segment: '${operation}'.` };
    }
    return { operation: { kind: 'add-constraint', body: addConstraint[1].trim() } };
  }
  const addColumn = /^ADD(?:\s+COLUMN)?\s+(?!UNIQUE\b)(?!INDEX\b)(?!KEY\b)(?!PRIMARY\b)(?!CONSTRAINT\b)(?!CHECK\b)(?!FOREIGN\b)([\s\S]+)$/i.exec(operation);
  if (addColumn) {
    const positioned = takePosition(addColumn[1].trim());
    if (positioned.error || !positioned.body) return { error: positioned.error ?? 'Invalid ALTER TABLE ADD COLUMN syntax' };
    return { operation: { kind: 'add-column', definition: positioned.body, position: positioned.position } };
  }
  return { error: `Unsupported ALTER TABLE operation segment: '${operation}'.` };
}

export function stripDefaultClause(definition: string): string {
  let depth = 0;
  for (let i = 0; i < definition.length; i += 1) {
    const ch = definition[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = consumeQuoted(definition, i, ch) - 1;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && /^DEFAULT\b/i.test(definition.slice(i))) {
      const after = definition.slice(i).replace(/^DEFAULT\s+/i, '');
      let end = 0;
      if (after[0] === '(') {
        const relative = findMatchingParen(after, 0);
        end = relative >= 0 ? relative + 1 : after.length;
      } else if (after[0] === "'" || after[0] === '"' || after[0] === '`') {
        end = consumeQuoted(after, 0, after[0]);
      } else {
        const token = /^\S+/.exec(after);
        end = token ? token[0].length : 0;
      }
      return `${definition.slice(0, i)} ${after.slice(end)}`.replace(/\s+/g, ' ').trim();
    }
  }
  return definition;
}
