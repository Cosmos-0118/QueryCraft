import type { QueryResult } from '@/types/database';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import { splitTopLevelComma, toSqlLiteral, transformSqlCodeSegments } from '../lexer/sql-primitives';
import { okResult } from '../utils';

export interface PreparedStatementState {
  sessionVariables: Map<string, string>;
  preparedStatements: Map<string, string>;
  executeSql: (sql: string) => QueryResult;
}

function decodeSqlStringLiteral(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return null;
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'").replace(/\\'/g, "'");
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/""/g, '"').replace(/\\"/g, '"');
  }
  return null;
}

function parseAssignments(raw: string): Array<{ name: string; valueSqlLiteral: string }> | null {
  const assignments = splitTopLevelComma(raw);
  if (assignments.length === 0) return null;
  const parsed: Array<{ name: string; valueSqlLiteral: string }> = [];
  for (const assignment of assignments) {
    const match = /^@([A-Za-z_][\w$]*)\s*(?:=|:=)\s*([\s\S]+)$/.exec(assignment.trim());
    if (!match) return null;
    parsed.push({ name: match[1].toLowerCase(), valueSqlLiteral: toSqlLiteral(match[2]) });
  }
  return parsed;
}

export function handlePreparedStatementCommand(
  rawSql: string,
  cleaned: string,
  startTime: number,
  state: PreparedStatementState,
): QueryResult | null {
  const text = cleaned.trim();
  const setMatch = /^SET\s+([\s\S]+)$/i.exec(text);
  if (setMatch) {
    const assignments = parseAssignments(setMatch[1].replace(/;\s*$/, '').trim());
    if (assignments) {
      for (const assignment of assignments) state.sessionVariables.set(assignment.name, assignment.valueSqlLiteral);
      return okResult(startTime);
    }
  }

  const prepareMatch = /^PREPARE\s+([A-Za-z_][\w$]*)\s+FROM\s+([\s\S]+)$/i.exec(text);
  if (prepareMatch) {
    const source = resolveSource(prepareMatch[2], state);
    if (!source.sql) {
      return sqlErrorEngine.fromMessage(source.error ?? 'Invalid PREPARE source', { sql: rawSql, startTime });
    }
    state.preparedStatements.set(prepareMatch[1].toLowerCase(), source.sql);
    return okResult(startTime);
  }

  const executeMatch = /^EXECUTE\s+([A-Za-z_][\w$]*)(?:\s+USING\s+([\s\S]+))?\s*;?$/i.exec(text);
  if (executeMatch) {
    const template = state.preparedStatements.get(executeMatch[1].toLowerCase());
    if (!template) return sqlErrorEngine.fromMessage(`Unknown prepared statement '${executeMatch[1]}'`, { sql: rawSql, startTime });
    const usingClause = executeMatch[2]?.replace(/;\s*$/, '').trim() ?? '';
    const literals: string[] = [];
    if (usingClause) {
      for (const arg of splitTopLevelComma(usingClause)) {
        const variable = /^@([A-Za-z_][\w$]*)$/.exec(arg.trim());
        if (!variable) {
          return sqlErrorEngine.fromMessage('EXECUTE ... USING supports only @user_variable arguments in sandbox mode.', { sql: rawSql, startTime });
        }
        literals.push(state.sessionVariables.get(variable[1].toLowerCase()) ?? 'NULL');
      }
    }
    const injected = injectArguments(template, literals);
    if (!injected.sql) return sqlErrorEngine.fromMessage(injected.error ?? 'Invalid EXECUTE arguments', { sql: rawSql, startTime });
    return state.executeSql(injected.sql);
  }

  const deallocate = /^(?:DEALLOCATE|DROP)\s+PREPARE\s+([A-Za-z_][\w$]*)\s*;?$/i.exec(text);
  if (deallocate) {
    const key = deallocate[1].toLowerCase();
    if (!state.preparedStatements.has(key)) {
      return sqlErrorEngine.fromMessage(`Unknown prepared statement '${deallocate[1]}'`, { sql: rawSql, startTime });
    }
    state.preparedStatements.delete(key);
    return okResult(startTime);
  }
  return null;
}

function resolveSource(sourceToken: string, state: PreparedStatementState): { sql?: string; error?: string } {
  const trimmed = sourceToken.trim().replace(/;\s*$/, '');
  const variable = /^@([A-Za-z_][\w$]*)$/.exec(trimmed);
  if (variable) {
    const raw = state.sessionVariables.get(variable[1].toLowerCase());
    if (!raw) return { error: `Unknown user variable '@${variable[1]}' in PREPARE` };
    const decoded = decodeSqlStringLiteral(raw);
    if (decoded === null) return { error: `PREPARE source variable '@${variable[1]}' must contain SQL text as a quoted string.` };
    return { sql: decoded };
  }
  const decoded = decodeSqlStringLiteral(trimmed);
  if (decoded === null) return { error: 'PREPARE expects a quoted SQL string or @variable source.' };
  return { sql: decoded };
}

function injectArguments(templateSql: string, argumentLiterals: string[]): { sql?: string; error?: string } {
  let argIndex = 0;
  let missing = false;
  const injected = transformSqlCodeSegments(templateSql, (segment) => segment.replace(/\?/g, () => {
    const literal = argumentLiterals[argIndex];
    if (literal === undefined) {
      missing = true;
      return '?';
    }
    argIndex += 1;
    return literal;
  }));
  if (missing) return { error: `Prepared statement expects ${argIndex + 1} parameter(s) but received ${argumentLiterals.length}.` };
  if (argIndex < argumentLiterals.length) {
    return { error: `Prepared statement expects ${argIndex} parameter(s) but received ${argumentLiterals.length}.` };
  }
  return { sql: injected };
}
