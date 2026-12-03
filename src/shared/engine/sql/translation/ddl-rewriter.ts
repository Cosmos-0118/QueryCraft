import {
  consumeBlockComment,
  consumeLineComment,
  consumeQuoted,
  findMatchingParen,
  isMySqlLineCommentStart,
  normalizeIdentifier,
  parseLeadingIdentifier,
  quoteSqliteIdentifier,
  splitTopLevelComma,
  transformSqlCodeSegments,
} from '../lexer/sql-primitives';
import { buildColumnChecks } from './ddl-column-checks';

/** Collapse whitespace runs in code only; string literals keep their exact spacing. */
function collapseWhitespace(sql: string): string {
  return transformSqlCodeSegments(sql, (segment) => segment.replace(/\s+/g, ' ')).trim();
}

function mapColumnType(typeName: string): string | null {
  const upper = typeName.toUpperCase();
  if ([
    'VARCHAR', 'CHAR', 'NVARCHAR', 'NCHAR', 'TEXT', 'TINYTEXT', 'MEDIUMTEXT', 'LONGTEXT',
    'ENUM', 'SET', 'DATE', 'DATETIME', 'TIMESTAMP', 'TIME', 'YEAR', 'JSON',
  ].includes(upper)) return 'TEXT';
  if (['INT', 'INTEGER', 'TINYINT', 'SMALLINT', 'MEDIUMINT', 'BIGINT', 'BOOLEAN', 'BOOL', 'BIT'].includes(upper)) {
    return 'INTEGER';
  }
  if (['DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE', 'DOUBLE PRECISION', 'REAL'].includes(upper)) return 'REAL';
  if (['BLOB', 'LONGBLOB', 'MEDIUMBLOB', 'TINYBLOB', 'BINARY', 'VARBINARY'].includes(upper)) return 'BLOB';
  return null;
}

function stripDecorations(rest: string): { text: string; autoIncrement: boolean; primaryKey: boolean; unsigned: boolean } {
  let autoIncrement = false;
  let primaryKey = false;
  let unsigned = false;
  let out = '';
  let i = 0;
  const src = rest;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "'" || ch === '"') {
      const end = consumeQuoted(src, i, ch);
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '`') {
      const end = consumeQuoted(src, i, ch);
      out += src.slice(i, end);
      i = end;
      continue;
    }
    const slice = src.slice(i);
    const comment = /^\s*COMMENT(?:\s*=\s*|\s+)(?:'(?:\\'|''|[^'])*'|"(?:\\"|""|[^"])*")/i.exec(slice);
    if (comment) {
      i += comment[0].length;
      continue;
    }
    const charset = /^\s*(?:CHARACTER\s+SET|CHARSET|COLLATE)\s+[A-Za-z0-9_]+/i.exec(slice);
    if (charset) {
      i += charset[0].length;
      continue;
    }
    const onUpdate = /^\s*ON\s+UPDATE\s+CURRENT_TIMESTAMP(?:\s*\(\s*\))?/i.exec(slice);
    if (onUpdate) {
      i += onUpdate[0].length;
      continue;
    }
    const word = /^\s*(UNSIGNED|ZEROFILL|BINARY|AUTO_INCREMENT|PRIMARY|KEY|NOT|NULL)\b/i.exec(slice);
    if (word) {
      const token = word[1].toUpperCase();
      if (token === 'AUTO_INCREMENT') {
        autoIncrement = true;
        i += word[0].length;
        continue;
      }
      if (token === 'UNSIGNED' || token === 'ZEROFILL' || token === 'BINARY') {
        if (token === 'UNSIGNED') unsigned = true;
        i += word[0].length;
        continue;
      }
      if (token === 'PRIMARY') {
        const pk = /^\s*PRIMARY\s+KEY\b/i.exec(slice);
        if (pk) {
          primaryKey = true;
          out += ' PRIMARY KEY';
          i += pk[0].length;
          continue;
        }
      }
    }
    out += ch;
    i += 1;
  }
  return { text: collapseWhitespace(out), autoIncrement, primaryKey, unsigned };
}

function rewriteDefaultFunctions(segment: string): string {
  return segment
    .replace(/\bDEFAULT\s+NOW\s*\(\s*\)/gi, "DEFAULT (datetime('now'))")
    .replace(/\bDEFAULT\s+CURDATE\s*\(\s*\)/gi, "DEFAULT (date('now'))")
    .replace(/\bDEFAULT\s+CURTIME\s*\(\s*\)/gi, "DEFAULT (time('now'))")
    .replace(/\bDEFAULT\s+CURRENT_TIMESTAMP(?:\s*\(\s*\))?/gi, "DEFAULT (datetime('now'))");
}

function rewriteColumnDefinition(definition: string): { sql: string; name: string; autoIncrement: boolean } | null {
  const parsed = parseLeadingIdentifier(definition.trim());
  if (!parsed) return null;
  const rest = parsed.rest.trimStart();
  const typeWord = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(rest);
  if (!typeWord) return { sql: definition.trim(), name: parsed.identifier, autoIncrement: false };
  let typeName = typeWord[1].toUpperCase();
  let cursor = typeWord[0].length;
  let typeArgs: string | null = null;
  if (typeName === 'DOUBLE' && /^\s+PRECISION\b/i.test(rest.slice(cursor))) {
    const precision = /^\s+PRECISION\b/i.exec(rest.slice(cursor));
    typeName = 'DOUBLE PRECISION';
    cursor += precision?.[0].length ?? 0;
  }
  if (/^\s*\(/.test(rest.slice(cursor))) {
    const open = cursor + rest.slice(cursor).indexOf('(');
    const close = findMatchingParen(rest, open);
    if (close > open) {
      typeArgs = rest.slice(open + 1, close);
      cursor = close + 1;
    }
  }
  const mapped = mapColumnType(typeName);
  const decorations = stripDecorations(rest.slice(cursor));
  const typeSql = mapped ?? rest.slice(0, cursor).trim();
  const checks = mapped ? buildColumnChecks({ typeName, args: typeArgs, unsigned: decorations.unsigned }, parsed.identifier) : [];
  let sql = `${parsed.identifier.includes(' ') ? quoteSqliteIdentifier(parsed.identifier) : quoteIdentKeep(parsed.identifier)} ${typeSql}`;
  if (decorations.text) sql += ` ${transformSqlCodeSegments(decorations.text, rewriteDefaultFunctions)}`;
  if (checks.length > 0) sql += ` ${checks.join(' ')}`;
  sql = collapseWhitespace(sql);
  return { sql, name: parsed.identifier, autoIncrement: decorations.autoIncrement };
}

function quoteIdentKeep(identifier: string): string {
  if (/^[A-Za-z_][\w$]*$/.test(identifier)) return identifier;
  return quoteSqliteIdentifier(identifier);
}

function applyAutoIncrement(definition: string): string {
  let next = collapseWhitespace(transformSqlCodeSegments(definition, (segment) => segment.replace(/\bAUTOINCREMENT\b/gi, '')));
  if (!/\bPRIMARY\s+KEY\b/i.test(next)) next += ' PRIMARY KEY';
  if (!/\bAUTOINCREMENT\b/i.test(next)) next = next.replace(/\bPRIMARY\s+KEY\b/i, 'PRIMARY KEY AUTOINCREMENT');
  return collapseWhitespace(next);
}

function isIndexDefinition(definition: string): boolean {
  return /^(?:UNIQUE\s+)?(?:INDEX|KEY)\b/i.test(definition.trim());
}

function quoteIndexCols(raw: string): string {
  return splitTopLevelComma(raw)
    .map((part) => {
      const cleaned = part.trim().replace(/\(\s*\d+\s*\)\s*$/, '').trim();
      const parsed = parseLeadingIdentifier(cleaned);
      if (!parsed) return part.trim();
      const direction = parsed.rest.trim().replace(/^\(\s*\d+\s*\)/, '').trim();
      return `${quoteSqliteIdentifier(parsed.identifier)}${direction ? ` ${direction}` : ''}`;
    })
    .join(', ');
}

function indexStatements(table: string, definition: string, ifNotExists: boolean): string | null {
  const match = /^(UNIQUE\s+)?(?:INDEX|KEY)(?:\s+([^\s(]+))?\s*\(([\s\S]*)\)\s*$/i.exec(definition.trim());
  if (!match) return null;
  const unique = Boolean(match[1]);
  const explicit = match[2] ? normalizeIdentifier(match[2]) : '';
  const name = explicit || `${table}_${match[3].replace(/[^A-Za-z0-9_]+/g, '_')}_idx`;
  return `CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${ifNotExists ? 'IF NOT EXISTS ' : ''}${quoteSqliteIdentifier(name)} ON ${quoteSqliteIdentifier(table)} (${quoteIndexCols(match[3])})`;
}

function primaryKeyColumns(constraint: string): string[] {
  const match = /^PRIMARY\s+KEY\s*\(([\s\S]*)\)\s*$/i.exec(constraint.trim());
  if (!match) return [];
  return splitTopLevelComma(match[1]).map((part) => parseLeadingIdentifier(part.trim())?.identifier ?? part.trim());
}

function stripTableOptions(tail: string): string {
  let rest = tail.trim().replace(/;\s*$/, '');
  let previous = '';
  while (rest && rest !== previous) {
    previous = rest;
    rest = rest
      .replace(/^(?:ENGINE|AUTO_INCREMENT|ROW_FORMAT|KEY_BLOCK_SIZE)\s*=\s*\S+/i, '')
      .replace(/^(?:DEFAULT\s+)?(?:CHARSET|CHARACTER\s+SET|COLLATE)\s*=\s*\S+/i, '')
      .replace(/^(?:DEFAULT\s+)?(?:CHARACTER\s+SET|CHARSET|COLLATE)\s+\S+/i, '')
      .replace(/^COMMENT\s*=\s*(?:'(?:\\'|''|[^'])*'|"(?:\\"|""|[^"])*")/i, '')
      .replace(/^COMMENT\s+(?:'(?:\\'|''|[^'])*'|"(?:\\"|""|[^"])*")/i, '')
      .trim();
  }
  return rest;
}

function parseCreateHeader(sql: string): { table: string; open: number } | null {
  const source = sql.trim();
  const match = /^CREATE\s+(?:TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?/i.exec(source);
  if (!match) return null;
  const parsed = parseLeadingIdentifier(source.slice(match[0].length));
  if (!parsed) return null;
  const nameLength = source.slice(match[0].length).length - parsed.rest.length;
  let i = match[0].length + nameLength;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = consumeQuoted(source, i, ch);
      continue;
    }
    if (isMySqlLineCommentStart(source, i)) {
      i = consumeLineComment(source, i + (ch === '#' ? 1 : 2));
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i = consumeBlockComment(source, i);
      continue;
    }
    if (ch === '(') return { table: parsed.identifier, open: i };
    i += 1;
  }
  return null;
}

export function rewriteCreateTable(sql: string): { sql: string; postSql: string[] } {
  const trimmed = sql.trim();
  if (!/^CREATE\s+(?:TEMPORARY\s+)?TABLE\b/i.test(trimmed)) return { sql, postSql: [] };
  const header = parseCreateHeader(trimmed);
  if (!header) return { sql, postSql: [] };
  const close = findMatchingParen(trimmed, header.open);
  if (close < 0) return { sql, postSql: [] };
  const ifNotExists = /^CREATE\s+(?:TEMPORARY\s+)?TABLE\s+IF\s+NOT\s+EXISTS\b/i.test(trimmed);
  const parts = splitTopLevelComma(trimmed.slice(header.open + 1, close));
  const columns: { sql: string; name: string; autoIncrement: boolean }[] = [];
  const constraints: string[] = [];
  const postSql: string[] = [];
  for (const part of parts) {
    const piece = part.trim();
    if (!piece) continue;
    if (isIndexDefinition(piece)) {
      const statement = indexStatements(header.table, piece, ifNotExists);
      if (statement) postSql.push(statement);
      continue;
    }
    if (/^(?:CONSTRAINT\b|PRIMARY\s+KEY\b|UNIQUE\b|CHECK\b|FOREIGN\s+KEY\b|(?:FULLTEXT|SPATIAL)\b)/i.test(piece)) {
      constraints.push(piece);
      continue;
    }
    const column = rewriteColumnDefinition(piece);
    if (!column) {
      constraints.push(piece);
      continue;
    }
    columns.push(column);
  }
  const auto = columns.filter((column) => column.autoIncrement);
  if (auto.length === 1) {
    auto[0].sql = applyAutoIncrement(auto[0].sql);
    for (let i = constraints.length - 1; i >= 0; i -= 1) {
      if (!/^PRIMARY\s+KEY\b/i.test(constraints[i])) continue;
      const cols = primaryKeyColumns(constraints[i]);
      if (cols.length === 1 && cols[0].toLowerCase() === auto[0].name.toLowerCase()) constraints.splice(i, 1);
    }
  } else {
    for (const column of auto) {
      column.sql = collapseWhitespace(transformSqlCodeSegments(column.sql, (segment) => segment.replace(/\bAUTO_INCREMENT\b/gi, '')));
    }
  }
  const body = [...columns.map((column) => column.sql), ...constraints].join(', ');
  const tail = stripTableOptions(trimmed.slice(close + 1));
  const prefix = trimmed.slice(0, header.open + 1);
  return { sql: `${prefix}${body})${tail ? ` ${tail}` : ''}`, postSql };
}
