import {
  findMatchingParen,
  isInsideStringOrComment,
  normalizeIdentifier,
  parseLeadingIdentifier,
  quoteSqliteIdentifier,
  quoteSqlLiteral,
  splitTopLevelComma,
} from '../lexer/sql-primitives';
import type { SqlJsDatabase, TranslatedQuery } from '../types';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';

export interface StructuralRewrite extends TranslatedQuery {
  retranslate?: boolean;
  innerSql?: string;
}

function fail(message: string, sql: string): StructuralRewrite {
  return {
    sql: null,
    result: sqlErrorEngine.fromMessage(message, { sql, startTime: performance.now() }),
  };
}

export function rewriteStructuralDml(sql: string, db: SqlJsDatabase): StructuralRewrite | null {
  const cleaned = sql.trim();

  if (/^START\s+TRANSACTION\b/i.test(cleaned)) return { sql: 'BEGIN' };
  if (/^BEGIN(?:\s+(?:WORK|TRANSACTION|DEFERRED|IMMEDIATE|EXCLUSIVE))?\s*;?$/i.test(cleaned)) return { sql: 'BEGIN' };
  if (/^COMMIT(?:\s+WORK)?\s*;?$/i.test(cleaned)) return { sql: 'COMMIT' };
  if (/^ROLLBACK(?:\s+WORK)?\s*;?$/i.test(cleaned)) return { sql: 'ROLLBACK' };

  const rollbackTo = /^ROLLBACK\s+TO(?:\s+SAVEPOINT)?\s+(.+?)\s*;?$/i.exec(cleaned);
  if (rollbackTo) {
    const name = parseLeadingIdentifier(rollbackTo[1]);
    if (!name) return fail('SQL syntax error in ROLLBACK TO SAVEPOINT', cleaned);
    return { sql: `ROLLBACK TO SAVEPOINT ${quoteSqliteIdentifier(name.identifier)}` };
  }
  const savepoint = /^SAVEPOINT\s+(.+?)\s*;?$/i.exec(cleaned);
  if (savepoint) {
    const name = parseLeadingIdentifier(savepoint[1]);
    if (!name) return fail('SQL syntax error in SAVEPOINT', cleaned);
    return { sql: `SAVEPOINT ${quoteSqliteIdentifier(name.identifier)}` };
  }
  const release = /^RELEASE\s+SAVEPOINT\s+(.+?)\s*;?$/i.exec(cleaned);
  if (release) {
    const name = parseLeadingIdentifier(release[1]);
    if (!name) return fail('SQL syntax error in RELEASE SAVEPOINT', cleaned);
    return { sql: `RELEASE SAVEPOINT ${quoteSqliteIdentifier(name.identifier)}` };
  }

  const truncate = /^TRUNCATE\s+(?:TABLE\s+)?(.+?)\s*;?$/i.exec(cleaned);
  if (truncate) {
    const table = parseLeadingIdentifier(truncate[1]);
    if (!table || table.rest.trim()) return fail('SQL syntax error in TRUNCATE TABLE', cleaned);
    const quoted = quoteSqliteIdentifier(table.identifier);
    const sequence = db.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence' LIMIT 1");
    const postSql = sequence.length > 0 && sequence[0].values.length > 0
      ? [`DELETE FROM sqlite_sequence WHERE lower(name) = lower(${quoteSqlLiteral(table.identifier)})`]
      : undefined;
    return { sql: `DELETE FROM ${quoted}`, postSql };
  }

  const rename = /^RENAME\s+TABLE\s+(.+)$/i.exec(cleaned);
  if (rename) {
    const from = parseLeadingIdentifier(rename[1].replace(/;\s*$/, ''));
    const toWord = from ? /^\s*TO\s+/i.exec(from.rest) : null;
    const to = from && toWord ? parseLeadingIdentifier(from.rest.slice(toWord[0].length)) : null;
    if (!from || !to || to.rest.trim()) return fail('SQL syntax error in RENAME TABLE', cleaned);
    return {
      sql: `ALTER TABLE ${quoteSqliteIdentifier(from.identifier)} RENAME TO ${quoteSqliteIdentifier(to.identifier)}`,
    };
  }

  const analyze = /^ANALYZE\s+TABLE\s+(.+?)\s*;?$/i.exec(cleaned);
  if (analyze) {
    const table = parseLeadingIdentifier(analyze[1]);
    if (!table || table.rest.trim()) return fail('SQL syntax error in ANALYZE TABLE', cleaned);
    return { sql: `ANALYZE ${quoteSqliteIdentifier(table.identifier)}` };
  }

  const tableShorthand = /^TABLE\s+(.+?)\s*;?$/i.exec(cleaned);
  if (tableShorthand) {
    const table = parseLeadingIdentifier(tableShorthand[1]);
    if (!table || table.rest.trim()) return fail('SQL syntax error in TABLE', cleaned);
    return { sql: `SELECT * FROM ${quoteSqliteIdentifier(table.identifier)}` };
  }

  const dropIndex = /^DROP\s+INDEX\s+(.+?)\s+ON\s+(.+?)\s*;?$/i.exec(cleaned);
  if (dropIndex) {
    const indexName = parseLeadingIdentifier(dropIndex[1]);
    const tableName = parseLeadingIdentifier(dropIndex[2]);
    if (!indexName || indexName.rest.trim() || !tableName || tableName.rest.trim()) {
      return fail('SQL syntax error in DROP INDEX', cleaned);
    }
    const found = db.exec(
      `SELECT tbl_name FROM sqlite_master WHERE type = 'index' AND lower(name) = lower(${quoteSqlLiteral(indexName.identifier)}) LIMIT 1`,
    );
    const owner = found[0]?.values[0]?.[0];
    if (owner === undefined) {
      return fail(`Can't DROP '${indexName.identifier}'; check that index exists on table '${tableName.identifier}'`, cleaned);
    }
    if (String(owner).toLowerCase() !== tableName.identifier.toLowerCase()) {
      return fail(`Can't DROP '${indexName.identifier}'; it does not belong to table '${tableName.identifier}'`, cleaned);
    }
    return { sql: `DROP INDEX ${quoteSqliteIdentifier(indexName.identifier)}` };
  }

  const explain = /^EXPLAIN(?:\s+FORMAT\s*=\s*\w+)?\s+([\s\S]+)$/i.exec(cleaned);
  if (explain) {
    const target = explain[1].trim().replace(/;\s*$/, '');
    if (!/^[`"']?[\w$]+[`"']?$/.test(target)) {
      return { sql: cleaned, retranslate: true, innerSql: target };
    }
  }

  const duplicateAt = findKeyword(cleaned, /\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i);
  let working = cleaned;
  if (duplicateAt >= 0) {
    working = rewriteOnDuplicateKeyUpdate(cleaned, db, duplicateAt);
  }

  const inserted = rewriteInsertSet(working);
  if (inserted) return { sql: inserted };
  if (working !== cleaned) return { sql: working };
  return null;
}

function findKeyword(sql: string, pattern: RegExp): number {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(sql)) !== null) {
    if (!isInsideStringOrComment(sql, match.index)) return match.index;
  }
  return -1;
}

function rewriteInsertSet(sql: string): string | null {
  const match = /^\s*INSERT\s+(?:LOW_PRIORITY\s+|DELAYED\s+|HIGH_PRIORITY\s+)?(IGNORE\s+)?(?:INTO\s+)?([^\s(]+)\s+SET\s+([\s\S]+?)\s*;?\s*$/i.exec(sql);
  if (!match || /\bON\s+DUPLICATE\b/i.test(match[3]) || /\bSELECT\b/i.test(match[3])) return null;
  const target = match[2];
  const assignments = splitTopLevelComma(match[3]);
  const columns: string[] = [];
  const values: string[] = [];
  for (const assignment of assignments) {
    const eq = /^([\s\S]+?)\s*=\s*([\s\S]+)$/.exec(assignment.trim());
    if (!eq) return null;
    columns.push(eq[1].trim());
    values.push(eq[2].trim());
  }
  if (columns.length === 0) return null;
  const ignore = match[1] ? 'OR IGNORE ' : '';
  return `INSERT ${ignore}INTO ${target} (${columns.join(', ')}) VALUES (${values.join(', ')})`;
}

function parseInsertTarget(sqlBeforeDuplicate: string): { table: string; insertColumns: string[] | null } | null {
  const match = /^\s*INSERT(?:\s+OR\s+\w+)?\s+INTO\s+((?:`[^`]+`|"[^"]+"|[A-Za-z_][\w$]*)(?:\s*\.\s*(?:`[^`]+`|"[^"]+"|[A-Za-z_][\w$]*))?)\s*([\s\S]*)$/i.exec(sqlBeforeDuplicate);
  if (!match) return null;
  const tableSegments = match[1].split('.').map((segment) => normalizeIdentifier(segment)).filter(Boolean);
  const table = tableSegments[tableSegments.length - 1];
  if (!table) return null;
  const rest = match[2] ?? '';
  const open = rest.search(/\S/);
  if (open < 0 || rest[open] !== '(') return { table, insertColumns: null };
  const close = findMatchingParen(rest, open);
  if (close <= open) return { table, insertColumns: null };
  const insertColumns = splitTopLevelComma(rest.slice(open + 1, close))
    .map((column) => normalizeIdentifier(column))
    .map((column) => column.split('.').pop() ?? column)
    .filter((column) => column.length > 0);
  return { table, insertColumns: insertColumns.length > 0 ? insertColumns : null };
}

function uniqueCandidates(table: string, db: SqlJsDatabase): string[][] {
  const candidates: string[][] = [];
  const seen = new Set<string>();
  const add = (columns: string[]) => {
    const normalized = columns.map((column) => column.trim()).filter(Boolean);
    if (normalized.length === 0) return;
    const key = normalized.map((column) => column.toLowerCase()).join('|');
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(normalized);
  };
  try {
    const indexList = db.exec(`PRAGMA index_list(${quoteSqliteIdentifier(table)})`);
    for (const row of indexList[0]?.values ?? []) {
      if (Number(row[2] ?? 0) !== 1) continue;
      const indexName = String(row[1] ?? '').trim();
      if (!indexName) continue;
      const info = db.exec(`PRAGMA index_info(${quoteSqliteIdentifier(indexName)})`);
      const columns = [...(info[0]?.values ?? [])]
        .sort((a, b) => Number(a[0] ?? 0) - Number(b[0] ?? 0))
        .map((infoRow) => String(infoRow[2] ?? '').trim())
        .filter(Boolean);
      add(columns);
    }
  } catch {
    // Unique indexes are optional for the fallback path.
  }
  try {
    const tableInfo = db.exec(`PRAGMA table_info(${quoteSqliteIdentifier(table)})`);
    const primary = [...(tableInfo[0]?.values ?? [])]
      .filter((row) => Number(row[5] ?? 0) > 0)
      .sort((a, b) => Number(a[5] ?? 0) - Number(b[5] ?? 0))
      .map((row) => String(row[1] ?? '').trim())
      .filter(Boolean);
    add(primary);
  } catch {
    // Primary-key lookup is best-effort.
  }
  return candidates;
}

function chooseConflictTarget(candidates: string[][], insertColumns: string[] | null): string[] | null {
  if (candidates.length === 0) return null;
  if (insertColumns && insertColumns.length > 0) {
    const insertSet = new Set(insertColumns.map((column) => column.toLowerCase()));
    const compatible = candidates.filter((candidate) => candidate.every((column) => insertSet.has(column.toLowerCase())));
    if (compatible.length > 0) {
      compatible.sort((a, b) => a.length - b.length);
      return compatible[0];
    }
  }
  return candidates[0];
}

function rewriteValuesRefs(updatePart: string): string {
  return updatePart.replace(/\bVALUES\s*\(\s*(`[^`]+`|"[^"]+"|[A-Za-z_][\w$]*)\s*\)/gi, (match, rawColumn: string, offset: number) => {
    if (isInsideStringOrComment(updatePart, offset)) return match;
    return `excluded.${quoteSqliteIdentifier(normalizeIdentifier(rawColumn))}`;
  });
}

function rewriteOnDuplicateKeyUpdate(sql: string, db: SqlJsDatabase, at: number): string {
  const keyword = /\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i.exec(sql.slice(at));
  if (!keyword) return sql;
  const insertPart = sql.slice(0, at).trimEnd();
  const updateRaw = sql.slice(at + keyword[0].length);
  const updatePart = updateRaw.replace(/;\s*$/, '').trim();
  if (!updatePart) return sql;
  const target = parseInsertTarget(insertPart);
  if (!target) return sql;
  const chosen = chooseConflictTarget(uniqueCandidates(target.table, db), target.insertColumns);
  if (!chosen) return sql;
  const trailing = /;\s*$/.test(updateRaw) ? ';' : '';
  const conflict = chosen.map((column) => quoteSqliteIdentifier(column)).join(', ');
  return `${insertPart} ON CONFLICT (${conflict}) DO UPDATE SET ${rewriteValuesRefs(updatePart)}${trailing}`;
}
