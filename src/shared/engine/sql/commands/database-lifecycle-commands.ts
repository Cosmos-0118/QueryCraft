import type { QueryResult } from '@/types/database';
import { parseLeadingIdentifier } from '../lexer/sql-primitives';
import type { SqlCommandContext } from './command-context';

function createTailIsValid(rest: string): boolean {
  let tail = rest.replace(/;\s*$/, '').trim();
  let guard = 0;
  while (tail && guard < 6) {
    const next = tail.replace(/^(?:DEFAULT\s+)?(?:CHARACTER\s+SET|CHARSET|COLLATE)\s+\S+\s*/i, '').trim();
    if (next === tail) return false;
    tail = next;
    guard += 1;
  }
  return tail.length === 0;
}

export function handleDatabaseLifecycleCommand(ctx: SqlCommandContext): QueryResult | null {
  const text = ctx.cleaned.trim();

  if (/^CREATE\s+(?:DATABASE|SCHEMA)\b/i.test(text)) {
    const body = /^CREATE\s+(?:DATABASE|SCHEMA)(?:\s+IF\s+NOT\s+EXISTS)?\s+([\s\S]+)$/i.exec(text);
    if (!body) return ctx.fail('SQL syntax error in CREATE DATABASE');
    const parsed = parseLeadingIdentifier(body[1]);
    if (!parsed || !createTailIsValid(parsed.rest)) return ctx.fail('SQL syntax error in CREATE DATABASE');
    const hasIfNotExists = /\bIF\s+NOT\s+EXISTS\b/i.test(text);
    const dbName = ctx.resolveDatabaseName(parsed.identifier) ?? parsed.identifier;
    if (!ctx.privileges.hasPrivilege('CREATE', dbName)) {
      return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to CREATE database '${dbName}'`);
    }
    if (ctx.getDatabase(dbName)) {
      if (hasIfNotExists) return ctx.ok();
      return ctx.fail(`Database '${dbName}' already exists`);
    }
    const created = ctx.createDatabase(dbName);
    if (!created) return ctx.fail('Database engine is not initialized.');
    return ctx.ok();
  }

  if (/^DROP\s+(?:DATABASE|SCHEMA)\b/i.test(text)) {
    const body = /^DROP\s+(?:DATABASE|SCHEMA)(?:\s+IF\s+EXISTS)?\s+([\s\S]+)$/i.exec(text);
    if (!body) return ctx.fail('SQL syntax error in DROP DATABASE');
    const parsed = parseLeadingIdentifier(body[1].replace(/;\s*$/, ''));
    if (!parsed || parsed.rest.trim()) return ctx.fail('SQL syntax error in DROP DATABASE');
    const hasIfExists = /\bIF\s+EXISTS\b/i.test(text);
    const dbName = ctx.resolveDatabaseName(parsed.identifier) ?? parsed.identifier;
    if (!ctx.privileges.hasPrivilege('DROP', dbName)) {
      return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to DROP database '${dbName}'`);
    }
    if (dbName.toLowerCase() === 'main') return ctx.fail("Cannot drop default database 'main'");
    if (!ctx.getDatabase(dbName)) {
      if (hasIfExists) return ctx.ok();
      return ctx.fail(`Unknown database '${dbName}'`);
    }
    ctx.dropDatabase(dbName);
    return ctx.ok();
  }

  if (/^USE\b/i.test(text)) {
    const body = /^USE\s+([\s\S]+)$/i.exec(text);
    if (!body) return ctx.fail('SQL syntax error in USE');
    const parsed = parseLeadingIdentifier(body[1].replace(/;\s*$/, ''));
    if (!parsed || parsed.rest.trim()) return ctx.fail('SQL syntax error in USE');
    const dbName = ctx.resolveDatabaseName(parsed.identifier);
    if (!dbName) return ctx.fail(`Unknown database '${parsed.identifier}'`);
    if (!ctx.privileges.hasPrivilege('SELECT', dbName)) {
      return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to USE database '${dbName}'`);
    }
    ctx.setActiveDatabase(dbName);
    return ctx.ok();
  }

  return null;
}
