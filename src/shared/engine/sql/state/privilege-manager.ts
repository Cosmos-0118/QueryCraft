import { extractLeadingSqlVerb, extractPrivilegeTableTargets } from '../lexer/sql-privilege-analyzer';
import { normalizeIdentifier, splitTopLevelComma } from '../lexer/sql-primitives';
import { SUPPORTED_PRIVILEGES, type DbUser, type GrantEntry, type SupportedPrivilege } from '../types';
import { stripComments } from '../utils';

const PRIVILEGE_EXEMPT_VERBS = new Set(['BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'START', 'SET', 'USE']);

export class PrivilegeManager {
  private users = new Map<string, DbUser>();
  private grants = new Map<string, GrantEntry[]>();
  private currentUserKey = 'admin@localhost';

  reset(): void {
    this.users.clear();
    this.grants.clear();
    this.currentUserKey = this.userKey('admin', 'localhost');
  }

  seedAdmin(): void {
    this.reset();
    const admin: DbUser = { username: 'admin', host: 'localhost' };
    const key = this.userKey(admin.username, admin.host);
    this.users.set(key, admin);
    this.grants.set(key, [{
      database: '*',
      table: '*',
      privileges: new Set<SupportedPrivilege>(['ALL PRIVILEGES']),
      withGrantOption: true,
    }]);
    this.currentUserKey = key;
  }

  userKey(username: string, host = 'localhost'): string {
    return `${username}@${host}`.toLowerCase();
  }

  getCurrentUser(): DbUser {
    return this.users.get(this.currentUserKey) ?? { username: 'admin', host: 'localhost' };
  }

  getCurrentUserDisplay(): string {
    const current = this.getCurrentUser();
    return `${current.username}@${current.host}`;
  }

  getCurrentUserKey(): string {
    return this.currentUserKey;
  }

  setCurrentUserKey(key: string): void {
    this.currentUserKey = key;
  }

  isCurrentUserAdmin(): boolean {
    return this.getCurrentUser().username.toLowerCase() === 'admin';
  }

  listUsers(): DbUser[] {
    return Array.from(this.users.values());
  }

  displayUser(user: { username: string; host: string }): string {
    return user.host.toLowerCase() === 'localhost' ? user.username : `${user.username}@${user.host}`;
  }

  formatUser(user: { username: string; host: string }): string {
    return `'${user.username}'@'${user.host}'`;
  }

  hasUser(key: string): boolean {
    return this.users.has(key);
  }

  getUser(key: string): DbUser | undefined {
    return this.users.get(key);
  }

  setUser(key: string, user: DbUser): void {
    this.users.set(key, user);
  }

  deleteUser(key: string): void {
    this.users.delete(key);
    this.grants.delete(key);
    if (this.currentUserKey === key) this.currentUserKey = this.userKey('admin', 'localhost');
  }

  ensureGrants(key: string): void {
    if (!this.grants.has(key)) this.grants.set(key, []);
  }

  getGrantEntries(userKey: string): GrantEntry[] {
    return this.grants.get(userKey) ?? [];
  }

  moveUser(fromKey: string, toKey: string, next: DbUser): void {
    const grants = this.grants.get(fromKey) ?? [];
    this.users.delete(fromKey);
    this.grants.delete(fromKey);
    this.users.set(toKey, next);
    this.grants.set(toKey, grants);
    if (this.currentUserKey === fromKey) this.currentUserKey = toKey;
  }

  parseUserSpec(raw: string): { username: string; host: string } | null {
    const spec = raw.trim().replace(/;$/, '');
    if (!spec) return null;
    const parts = spec.split('@').map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0 || parts.length > 2) return null;
    const username = normalizeIdentifier(parts[0]);
    const host = normalizeIdentifier(parts[1] ?? 'localhost');
    if (!username || !host) return null;
    return { username, host };
  }

  normalizePrivilegeToken(raw: string): SupportedPrivilege | null {
    const token = raw.trim().toUpperCase().replace(/\s+/g, ' ');
    const mapped = token === 'ALL' ? 'ALL PRIVILEGES' : token;
    return SUPPORTED_PRIVILEGES.has(mapped as SupportedPrivilege) ? (mapped as SupportedPrivilege) : null;
  }

  parsePrivilegeList(raw: string): { privileges: SupportedPrivilege[] } | { error: string } {
    const tokens = splitTopLevelComma(raw);
    if (tokens.length === 0) return { error: 'No supported privileges specified' };
    const privileges: SupportedPrivilege[] = [];
    for (const token of tokens) {
      const privilege = this.normalizePrivilegeToken(token);
      if (!privilege) return { error: `Unknown privilege '${token.trim()}'` };
      privileges.push(privilege);
    }
    return { privileges };
  }

  parseGrantScope(raw: string, activeDatabase: string): { database: string; table: string } | null {
    const cleaned = raw.trim();
    const scopeMatch = /^(.+?)\.(.+)$/.exec(cleaned);
    if (scopeMatch) {
      const database = normalizeIdentifier(scopeMatch[1]);
      const table = normalizeIdentifier(scopeMatch[2]);
      if (!database || !table) return null;
      return { database: database === '*' ? '*' : database, table };
    }
    const identifier = normalizeIdentifier(cleaned);
    if (!identifier) return null;
    return { database: activeDatabase, table: identifier };
  }

  upsertGrant(userKey: string, scope: { database: string; table: string }, privileges: SupportedPrivilege[], withGrantOption: boolean): void {
    const entries = this.getGrantEntries(userKey);
    const existing = entries.find(
      (entry) => entry.database.toLowerCase() === scope.database.toLowerCase() && entry.table.toLowerCase() === scope.table.toLowerCase(),
    );
    if (existing) {
      for (const privilege of privileges) existing.privileges.add(privilege);
      existing.withGrantOption = existing.withGrantOption || withGrantOption;
      this.grants.set(userKey, entries);
      return;
    }
    entries.push({ database: scope.database, table: scope.table, privileges: new Set(privileges), withGrantOption });
    this.grants.set(userKey, entries);
  }

  revokeGrant(userKey: string, scope: { database: string; table: string }, privileges: SupportedPrivilege[]): void {
    const nextEntries: GrantEntry[] = [];
    for (const entry of this.getGrantEntries(userKey)) {
      const sameScope = entry.database.toLowerCase() === scope.database.toLowerCase() && entry.table.toLowerCase() === scope.table.toLowerCase();
      if (!sameScope) {
        nextEntries.push(entry);
        continue;
      }
      if (entry.privileges.has('ALL PRIVILEGES')) {
        if (privileges.includes('ALL PRIVILEGES')) continue;
        entry.privileges.delete('ALL PRIVILEGES');
        SUPPORTED_PRIVILEGES.forEach((privilege) => {
          if (privilege !== 'ALL PRIVILEGES') entry.privileges.add(privilege);
        });
      }
      for (const privilege of privileges) {
        if (privilege === 'ALL PRIVILEGES') {
          entry.privileges.clear();
          break;
        }
        entry.privileges.delete(privilege);
      }
      if (entry.privileges.size > 0) nextEntries.push(entry);
    }
    this.grants.set(userKey, nextEntries);
  }

  hasPrivilege(privilege: SupportedPrivilege, database: string, table?: string): boolean {
    if (this.isCurrentUserAdmin()) return true;
    const dbLower = database.toLowerCase();
    for (const entry of this.getGrantEntries(this.currentUserKey)) {
      const dbMatches = entry.database === '*' || entry.database.toLowerCase() === dbLower;
      if (!dbMatches) continue;
      const tableMatches = entry.table === '*' || (table !== undefined && entry.table.toLowerCase() === table.toLowerCase());
      if (!tableMatches) continue;
      if (entry.privileges.has('ALL PRIVILEGES') || entry.privileges.has(privilege)) return true;
    }
    return false;
  }

  requiredPrivilegeForSql(sql: string): SupportedPrivilege | null {
    const cleaned = stripComments(sql);
    const leadingVerb = extractLeadingSqlVerb(cleaned);
    if (!leadingVerb) return null;
    if (['SELECT', 'SHOW', 'DESC', 'DESCRIBE', 'EXPLAIN'].includes(leadingVerb)) return 'SELECT';
    if (leadingVerb === 'INSERT' || leadingVerb === 'REPLACE') return 'INSERT';
    if (leadingVerb === 'UPDATE') return 'UPDATE';
    if (leadingVerb === 'DELETE' || leadingVerb === 'TRUNCATE') return 'DELETE';
    if (leadingVerb === 'CALL') return 'EXECUTE';
    if (leadingVerb === 'ALTER' || leadingVerb === 'VACUUM') return 'ALTER';
    if (leadingVerb === 'DROP' || leadingVerb === 'RENAME') return 'DROP';
    if (leadingVerb === 'ANALYZE') return 'SELECT';
    if (leadingVerb === 'REINDEX') return 'INDEX';
    if (leadingVerb === 'ATTACH') return 'CREATE';
    if (leadingVerb === 'DETACH') return 'DROP';
    if (leadingVerb === 'PRAGMA') return /=/.test(cleaned) ? 'ALTER' : 'SELECT';
    if (leadingVerb === 'CREATE') {
      return /^CREATE\s+INDEX\b/i.test(cleaned.replace(/\s+/g, ' ').trim()) ? 'INDEX' : 'CREATE';
    }
    return null;
  }

  privilegeTargets(sql: string, activeDatabase: string, resolveDatabaseName: (name: string) => string | undefined): Array<{ privilege: SupportedPrivilege; database: string; table?: string }> {
    const deduped = new Map<string, { privilege: SupportedPrivilege; database: string; table?: string }>();
    const add = (target: { privilege: SupportedPrivilege; database: string; table?: string }) => {
      const key = `${target.privilege}:${target.database.toLowerCase()}.${target.table?.toLowerCase() ?? '*'}`;
      if (!deduped.has(key)) deduped.set(key, target);
    };
    const tableTargets = extractPrivilegeTableTargets(sql);
    for (const tableTarget of tableTargets) {
      const resolvedDb = tableTarget.database
        ? (resolveDatabaseName(tableTarget.database) ?? tableTarget.database)
        : activeDatabase;
      add({ privilege: tableTarget.privilege, database: resolvedDb, table: tableTarget.table });
    }
    if (tableTargets.length > 0) return Array.from(deduped.values());
    const required = this.requiredPrivilegeForSql(sql);
    if (required) add({ privilege: required, database: activeDatabase });
    return Array.from(deduped.values());
  }

  denyMessage(sql: string, activeDatabase: string, resolveDatabaseName: (name: string) => string | undefined): string | null {
    const targets = this.privilegeTargets(sql, activeDatabase, resolveDatabaseName);
    if (targets.length === 0 && !this.isCurrentUserAdmin()) {
      const leadingVerb = extractLeadingSqlVerb(stripComments(sql));
      if (leadingVerb && !PRIVILEGE_EXEMPT_VERBS.has(leadingVerb)) {
        return `Access denied for user '${this.getCurrentUserDisplay()}' to execute '${leadingVerb}' statements without explicit sandbox privilege support.`;
      }
    }
    for (const target of targets) {
      if (this.hasPrivilege(target.privilege, target.database, target.table)) continue;
      const scope = target.table ? `${target.database}.${target.table}` : `database '${target.database}'`;
      return `Access denied for user '${this.getCurrentUserDisplay()}' to ${target.privilege} on ${scope}`;
    }
    return null;
  }
}
