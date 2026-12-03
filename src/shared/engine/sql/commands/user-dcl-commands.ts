import type { QueryResult } from '@/types/database';
import { splitTopLevelComma } from '../lexer/sql-primitives';
import type { DbUser } from '../types';
import { rowsResult } from '../utils';
import type { SqlCommandContext } from './command-context';

function decodeLiteral(literal: string): string {
  const quote = literal[0];
  const inner = literal.slice(1, -1);
  if (quote === "'") return inner.replace(/''/g, "'").replace(/\\'/g, "'");
  return inner.replace(/""/g, '"').replace(/\\"/g, '"');
}

function parseIdentified(userPart: string): { spec: string; password?: string } {
  const match = /\bIDENTIFIED\s+BY\s+('(?:\\'|''|[^'])*'|"(?:\\"|""|[^"])*")\s*$/i.exec(userPart.trim());
  if (!match) return { spec: userPart.trim() };
  return { spec: userPart.slice(0, match.index).trim(), password: decodeLiteral(match[1]) };
}

export function handleUserDclCommand(ctx: SqlCommandContext): QueryResult | null {
  const { cleaned, privileges, startTime } = ctx;
  const text = cleaned.trim();

  if (/^SHOW\s+USERS\s*;?$/i.test(text)) {
    const rows = privileges.listUsers()
      .sort((a, b) => privileges.displayUser(a).localeCompare(privileges.displayUser(b)))
      .map((user) => ({
        User: privileges.displayUser(user),
        Host: user.host,
        Current: privileges.userKey(user.username, user.host) === privileges.getCurrentUserKey() ? 'YES' : 'NO',
      }));
    return rowsResult(['User', 'Host', 'Current'], rows, startTime);
  }

  const grants = /^SHOW\s+GRANTS(?:\s+FOR\s+(.+))?\s*;?$/i.exec(text);
  if (grants) return showGrants(ctx, grants[1]);

  if (/^CREATE\s+USER\b/i.test(text)) return createUsers(ctx, text);
  if (/^DROP\s+USER\b/i.test(text)) return dropUsers(ctx, text);
  if (/^ALTER\s+USER\b/i.test(text)) return alterUser(ctx, text);
  if (/^RENAME\s+USER\b/i.test(text)) return renameUsers(ctx, text);
  if (/^SET\s+PASSWORD\b/i.test(text)) return setPassword(ctx, text);
  if (/^GRANT\b/i.test(text)) return grantPrivileges(ctx, text);
  if (/^REVOKE\b/i.test(text)) return revokePrivileges(ctx, text);

  const setUser = /^(?:SET\s+(?:SESSION\s+)?USER(?:\s*=)?|CHANGE\s+USER)\s+(.+?)\s*;?$/i.exec(text);
  if (setUser) {
    const target = privileges.parseUserSpec(setUser[1]);
    if (!target) return ctx.fail('Invalid user specification in SET USER/CHANGE USER');
    const key = privileges.userKey(target.username, target.host);
    if (!privileges.hasUser(key)) return ctx.fail(`Unknown user ${privileges.formatUser(target)}`);
    privileges.setCurrentUserKey(key);
    return ctx.ok();
  }

  if (/^FLUSH\s+PRIVILEGES\s*;?$/i.test(text)) {
    if (!privileges.isCurrentUserAdmin()) return ctx.fail('Access denied. Only admin can flush privileges.');
    return ctx.ok();
  }

  return null;
}

function showGrants(ctx: SqlCommandContext, requested: string | undefined): QueryResult {
  const target = requested ? ctx.privileges.parseUserSpec(requested) : ctx.privileges.getCurrentUser();
  if (!target) return ctx.fail('Invalid user in SHOW GRANTS');
  const key = ctx.privileges.userKey(target.username, target.host);
  if (key !== ctx.privileges.getCurrentUserKey() && !ctx.privileges.isCurrentUserAdmin()) {
    return ctx.fail('Access denied. Only admin can inspect grants for other users.');
  }
  const columnName = `Grants for ${ctx.privileges.formatUser(target)}`;
  const rows = ctx.privileges.getGrantEntries(key).map((grant) => ({
    [columnName]: `GRANT ${Array.from(grant.privileges).join(', ')} ON ${grant.database}.${grant.table} TO ${ctx.privileges.formatUser(target)}${grant.withGrantOption ? ' WITH GRANT OPTION' : ''}`,
  }));
  if (rows.length === 0) rows.push({ [columnName]: `GRANT USAGE ON *.* TO ${ctx.privileges.formatUser(target)}` });
  return rowsResult([columnName], rows, ctx.startTime);
}

function requireAdmin(ctx: SqlCommandContext, action: string): QueryResult | null {
  if (ctx.privileges.isCurrentUserAdmin()) return null;
  return ctx.fail(`Access denied. Only admin can ${action}.`);
}

function createUsers(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'create users');
  if (denied) return denied;
  const body = /^CREATE\s+USER(?:\s+IF\s+NOT\s+EXISTS)?\s+([\s\S]+)$/i.exec(text);
  if (!body) return ctx.fail('SQL syntax error near CREATE USER');
  const hasIfNotExists = /\bIF\s+NOT\s+EXISTS\b/i.test(text);
  const planned: Array<{ key: string; user: DbUser }> = [];
  for (const part of splitTopLevelComma(body[1].replace(/;\s*$/, ''))) {
    const identified = parseIdentified(part);
    const parsed = ctx.privileges.parseUserSpec(identified.spec);
    if (!parsed) return ctx.fail(`Invalid user specification '${part.trim()}'`);
    const key = ctx.privileges.userKey(parsed.username, parsed.host);
    if (ctx.privileges.hasUser(key) && !hasIfNotExists) {
      return ctx.fail(`Operation CREATE USER failed for ${ctx.privileges.formatUser(parsed)}`);
    }
    planned.push({ key, user: { ...parsed, password: identified.password } });
  }
  for (const entry of planned) {
    if (ctx.privileges.hasUser(entry.key)) continue;
    ctx.privileges.setUser(entry.key, entry.user);
    ctx.privileges.ensureGrants(entry.key);
  }
  return ctx.ok();
}

function dropUsers(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'drop users');
  if (denied) return denied;
  const body = /^DROP\s+USER(?:\s+IF\s+EXISTS)?\s+([\s\S]+)$/i.exec(text);
  if (!body) return ctx.fail('SQL syntax error near DROP USER');
  const hasIfExists = /\bIF\s+EXISTS\b/i.test(text);
  const keys: string[] = [];
  for (const part of splitTopLevelComma(body[1].replace(/;\s*$/, ''))) {
    const parsed = ctx.privileges.parseUserSpec(part);
    if (!parsed) return ctx.fail(`Invalid user specification '${part.trim()}'`);
    if (parsed.username.toLowerCase() === 'admin') return ctx.fail('Cannot drop default admin user.');
    const key = ctx.privileges.userKey(parsed.username, parsed.host);
    if (!ctx.privileges.hasUser(key) && !hasIfExists) {
      return ctx.fail(`Operation DROP USER failed for ${ctx.privileges.formatUser(parsed)}`);
    }
    keys.push(key);
  }
  for (const key of keys) {
    if (ctx.privileges.hasUser(key)) ctx.privileges.deleteUser(key);
  }
  return ctx.ok();
}

function alterUser(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'alter users');
  if (denied) return denied;
  const match = /^ALTER\s+USER\s+(.+?)\s+IDENTIFIED\s+BY\s+('(?:\\'|''|[^'])*'|"(?:\\"|""|[^"])*")\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in ALTER USER');
  const parsed = ctx.privileges.parseUserSpec(match[1]);
  if (!parsed) return ctx.fail('Invalid user specification in ALTER USER');
  const key = ctx.privileges.userKey(parsed.username, parsed.host);
  const user = ctx.privileges.getUser(key);
  if (!user) return ctx.fail(`Unknown user ${ctx.privileges.formatUser(parsed)}`);
  ctx.privileges.setUser(key, { ...user, password: decodeLiteral(match[2]) });
  return ctx.ok();
}

function renameUsers(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'rename users');
  if (denied) return denied;
  const body = /^RENAME\s+USER\s+([\s\S]+)$/i.exec(text);
  if (!body) return ctx.fail('SQL syntax error in RENAME USER');
  const moves: Array<{ fromKey: string; toKey: string; next: DbUser }> = [];
  for (const pair of splitTopLevelComma(body[1].replace(/;\s*$/, ''))) {
    const pairMatch = /^(.+?)\s+TO\s+(.+)$/i.exec(pair.trim());
    if (!pairMatch) return ctx.fail(`Invalid RENAME USER segment '${pair.trim()}'`);
    const fromUser = ctx.privileges.parseUserSpec(pairMatch[1]);
    const toUser = ctx.privileges.parseUserSpec(pairMatch[2]);
    if (!fromUser || !toUser) return ctx.fail(`Invalid RENAME USER segment '${pair.trim()}'`);
    const fromKey = ctx.privileges.userKey(fromUser.username, fromUser.host);
    const toKey = ctx.privileges.userKey(toUser.username, toUser.host);
    const existing = ctx.privileges.getUser(fromKey);
    if (!existing) return ctx.fail(`Unknown user ${ctx.privileges.formatUser(fromUser)}`);
    if (ctx.privileges.hasUser(toKey)) return ctx.fail(`Operation RENAME USER failed for ${ctx.privileges.formatUser(toUser)}`);
    moves.push({ fromKey, toKey, next: { ...existing, username: toUser.username, host: toUser.host } });
  }
  for (const move of moves) ctx.privileges.moveUser(move.fromKey, move.toKey, move.next);
  return ctx.ok();
}

function setPassword(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'set passwords');
  if (denied) return denied;
  const match = /^SET\s+PASSWORD\s+FOR\s+(.+?)\s*=\s*('(?:\\'|''|[^'])*'|"(?:\\"|""|[^"])*"|[^;\s]+)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in SET PASSWORD');
  const parsed = ctx.privileges.parseUserSpec(match[1]);
  if (!parsed) return ctx.fail('Invalid user specification in SET PASSWORD');
  const key = ctx.privileges.userKey(parsed.username, parsed.host);
  const user = ctx.privileges.getUser(key);
  if (!user) return ctx.fail(`Unknown user ${ctx.privileges.formatUser(parsed)}`);
  const rawPassword = match[2];
  const password = rawPassword.startsWith("'") || rawPassword.startsWith('"') ? decodeLiteral(rawPassword) : rawPassword;
  ctx.privileges.setUser(key, { ...user, password });
  return ctx.ok();
}

function grantPrivileges(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'grant privileges');
  if (denied) return denied;
  const match = /^GRANT\s+(.+?)\s+ON\s+(.+?)\s+TO\s+(.+?)(?:\s+WITH\s+GRANT\s+OPTION)?\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in GRANT');
  const parsedPrivileges = ctx.privileges.parsePrivilegeList(match[1]);
  if ('error' in parsedPrivileges) return ctx.fail(parsedPrivileges.error.includes('Unknown') ? parsedPrivileges.error : 'No supported privileges specified in GRANT');
  const scope = ctx.privileges.parseGrantScope(match[2], ctx.getActiveDatabase());
  if (!scope) return ctx.fail('Invalid privilege scope in GRANT. Use db.table form.');
  const users = splitTopLevelComma(match[3]);
  const resolved: string[] = [];
  for (const userRaw of users) {
    const parsed = ctx.privileges.parseUserSpec(userRaw);
    if (!parsed) return ctx.fail(`Invalid user specification '${userRaw.trim()}'`);
    const key = ctx.privileges.userKey(parsed.username, parsed.host);
    if (!ctx.privileges.hasUser(key)) return ctx.fail(`Unknown user ${ctx.privileges.formatUser(parsed)}`);
    resolved.push(key);
  }
  const withGrantOption = /\bWITH\s+GRANT\s+OPTION\b/i.test(text);
  for (const key of resolved) ctx.privileges.upsertGrant(key, scope, parsedPrivileges.privileges, withGrantOption);
  return ctx.ok();
}

function revokePrivileges(ctx: SqlCommandContext, text: string): QueryResult {
  const denied = requireAdmin(ctx, 'revoke privileges');
  if (denied) return denied;
  const match = /^REVOKE\s+(.+?)\s+ON\s+(.+?)\s+FROM\s+(.+)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in REVOKE');
  const parsedPrivileges = ctx.privileges.parsePrivilegeList(match[1]);
  if ('error' in parsedPrivileges) return ctx.fail(parsedPrivileges.error.includes('Unknown') ? parsedPrivileges.error : 'No supported privileges specified in REVOKE');
  const scope = ctx.privileges.parseGrantScope(match[2], ctx.getActiveDatabase());
  if (!scope) return ctx.fail('Invalid privilege scope in REVOKE. Use db.table form.');
  const resolved: string[] = [];
  for (const userRaw of splitTopLevelComma(match[3])) {
    const parsed = ctx.privileges.parseUserSpec(userRaw);
    if (!parsed) return ctx.fail(`Invalid user specification '${userRaw.trim()}'`);
    const key = ctx.privileges.userKey(parsed.username, parsed.host);
    if (!ctx.privileges.hasUser(key)) return ctx.fail(`Unknown user ${ctx.privileges.formatUser(parsed)}`);
    resolved.push(key);
  }
  for (const key of resolved) ctx.privileges.revokeGrant(key, scope, parsedPrivileges.privileges);
  return ctx.ok();
}
