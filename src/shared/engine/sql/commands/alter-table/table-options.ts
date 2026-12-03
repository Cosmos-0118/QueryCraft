import { quoteSqlLiteral, quoteSqliteIdentifier } from '../../lexer/sql-primitives';
import type { SqlJsDatabase } from '../../types';

export interface TableOptions {
  autoIncrement?: number;
}

const STRING = `(?:'(?:\\\\'|''|[^'])*'|"(?:\\\\"|""|[^"])*")`;
const OPTION = new RegExp(
  `^(?:`
  + `(AUTO_INCREMENT)\\s*=?\\s*(\\d+)`
  + `|(?:ENGINE|ROW_FORMAT|KEY_BLOCK_SIZE|STATS_PERSISTENT|MIN_ROWS|MAX_ROWS|AVG_ROW_LENGTH|CHECKSUM|DELAY_KEY_WRITE|PACK_KEYS)\\s*=?\\s*[A-Za-z0-9_]+`
  + `|(?:DEFAULT\\s+)?(?:CHARSET|CHARACTER\\s+SET|COLLATE)\\s*=?\\s*[A-Za-z0-9_]+`
  + `|CONVERT\\s+TO\\s+(?:CHARSET|CHARACTER\\s+SET)\\s+[A-Za-z0-9_]+(?:\\s+COLLATE\\s+[A-Za-z0-9_]+)?`
  + `|COMMENT\\s*=?\\s*${STRING}`
  + `)\\s*`,
  'i',
);

/**
 * Parse a clause made only of MySQL table options (`ENGINE=InnoDB AUTO_INCREMENT=5 ...`).
 * Returns null when the clause contains anything else.
 */
export function parseTableOptions(clause: string): TableOptions | null {
  let rest = clause.trim();
  if (!rest) return null;
  const options: TableOptions = {};
  while (rest) {
    const match = OPTION.exec(rest);
    if (!match) return null;
    if (match[1]) options.autoIncrement = Number(match[2]);
    rest = rest.slice(match[0].length).replace(/^,\s*/, '');
  }
  return options;
}

/**
 * Apply table options that have SQLite meaning. `AUTO_INCREMENT = n` moves the next
 * generated id to `n`, but never below the highest id already stored (as in MySQL).
 */
export function applyTableOptions(db: SqlJsDatabase, table: string, options: TableOptions): void {
  if (options.autoIncrement === undefined) return;
  const created = db.exec(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND lower(name) = lower(${quoteSqlLiteral(table)})`,
  );
  if (!/\bAUTOINCREMENT\b/i.test(String(created[0]?.values[0]?.[0] ?? ''))) return;
  const quoted = quoteSqliteIdentifier(table);
  const max = Number(db.exec(`SELECT IFNULL(MAX(rowid), 0) FROM ${quoted}`)[0]?.values[0]?.[0] ?? 0);
  const seq = Math.max(options.autoIncrement - 1, max, 0);
  db.run(`DELETE FROM sqlite_sequence WHERE lower(name) = lower(${quoteSqlLiteral(table)})`);
  db.run(`INSERT INTO sqlite_sequence (name, seq) VALUES (${quoteSqlLiteral(table)}, ${seq})`);
}
