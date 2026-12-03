import { beforeEach, describe, expect, it } from 'vitest';
import { SqlExecutor } from '@/shared/engine/sql';
import { splitSqlStatements } from '@/shared/engine/sql/statement-splitter';

describe('MySQL strictness regressions', () => {
  let executor: SqlExecutor;

  beforeEach(async () => {
    executor = new SqlExecutor();
    await executor.init();
  });

  it('rejects server commands that used to succeed silently', () => {
    for (const sql of [
      'RESET SLAVE',
      'RESET MASTER',
      'RESET REPLICA',
      'FLUSH TABLES WITH READ LOCK',
      'UNLOCK TABLES',
      'CREATE OR REPLACE TABLE t (id INT)',
      'FLUSH GARBAGE',
      'SET GARBAGE',
      'CREATE DATABASE',
      'USE',
    ]) {
      const result = executor.execute(sql);
      expect(result.error, sql).toBeDefined();
    }
  });

  it('does not treat MySQL keywords inside string literals as syntax', () => {
    for (const sql of [
      "SELECT 'WITH ROLLUP' AS v",
      "SELECT 'ROW_COUNT()' AS v",
      "SELECT 'YEAR(2024)' AS v",
      "SELECT 'CONCAT(a, b)' AS v",
      "SELECT 'MATCH (a) AGAINST (b)' AS v",
      "SELECT 'JSON_TABLE(x)' AS v",
      "SELECT 'SOUNDS LIKE' AS v",
      "SELECT 'INTO OUTFILE' AS v",
    ]) {
      const result = executor.execute(sql);
      expect(result.error, sql).toBeUndefined();
      expect(result.rowCount, sql).toBe(1);
    }
  });

  it('keeps CONCAT NULL-propagation and native CONCAT_WS NULL skipping', () => {
    const concat = executor.execute("SELECT CONCAT('a', NULL, 'b') AS v");
    expect(concat.error).toBeUndefined();
    expect(concat.rows[0]?.v).toBeNull();

    const concatWs = executor.execute("SELECT CONCAT_WS(',', 'a', NULL, 'b') AS v");
    expect(concatWs.error).toBeUndefined();
    expect(concatWs.rows[0]?.v).toBe('a,b');
  });

  it('formats unpadded DATE_FORMAT specifiers and preserves GROUP_CONCAT order', () => {
    const formatted = executor.execute("SELECT DATE_FORMAT('2024-03-05', '%c-%e') AS v");
    expect(formatted.error).toBeUndefined();
    expect(formatted.rows[0]?.v).toBe('3-5');

    executor.execute('CREATE TABLE names (name TEXT)');
    executor.execute("INSERT INTO names VALUES ('b'), ('a')");
    const grouped = executor.execute("SELECT GROUP_CONCAT(name ORDER BY name DESC SEPARATOR ';') AS v FROM names");
    expect(grouped.error).toBeUndefined();
    expect(grouped.rows[0]?.v).toBe('b;a');
  });

  it('rewrites DIV, MOD, INSERT SET, and EXPLAIN through the full pipeline', () => {
    const div = executor.execute('SELECT 7.5 DIV 2 AS v');
    expect(div.error).toBeUndefined();
    expect(Number(div.rows[0]?.v)).toBe(3);

    executor.execute('CREATE TABLE nums (a INTEGER, b INTEGER)');
    executor.execute('INSERT INTO nums VALUES (7, 3)');
    const mod = executor.execute('SELECT `a` MOD `b` AS v FROM nums');
    expect(mod.error).toBeUndefined();
    expect(Number(mod.rows[0]?.v)).toBe(1);

    executor.execute('CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT)');
    const inserted = executor.execute("INSERT INTO people SET id = 1, name = CONCAT('a', 'b')");
    expect(inserted.error).toBeUndefined();
    const selected = executor.execute('SELECT name FROM people');
    expect(selected.rows[0]?.name).toBe('ab');

    const explained = executor.execute('EXPLAIN SELECT NOW()');
    expect(explained.error).toBeUndefined();
  });

  it('rejects missing indexes, triggers, maintenance targets, and unknown privileges', () => {
    executor.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');
    executor.execute('CREATE TABLE other (id INTEGER PRIMARY KEY)');
    executor.execute('CREATE INDEX idx_t ON t(name)');

    expect(executor.execute('DROP INDEX missing ON t').error).toBeDefined();
    expect(executor.execute('ALTER TABLE t DROP INDEX missing').error).toBeDefined();
    expect(executor.execute('ALTER TABLE other DROP INDEX idx_t').error).toBeDefined();
    expect(executor.execute('DROP TRIGGER missing').error).toBeDefined();
    expect(executor.execute('OPTIMIZE TABLE missing').error).toBeDefined();
    expect(executor.execute('CHECK TABLE missing').error).toBeDefined();
    expect(executor.execute('REPAIR TABLE missing').error).toBeDefined();
    expect(executor.execute("GRANT MADE_UP ON main.* TO 'admin'@'localhost'").error).toBeDefined();
    expect(executor.execute("REVOKE MADE_UP ON main.* FROM 'admin'@'localhost'").error).toBeDefined();
    expect(executor.execute('ALTER TABLE t DROP COLUMN a GARBAGE').error).toBeDefined();
  });

  it('rejects a backticked missing column and a UDF called with the wrong arity', () => {
    executor.execute('CREATE TABLE t (id INTEGER PRIMARY KEY)');
    const missing = executor.execute('SELECT `typo` FROM t');
    expect(missing.error).toBeDefined();
    expect(missing.error?.toLowerCase()).toContain('typo');

    const arity = executor.execute('SELECT YEAR() AS v');
    expect(arity.error).toBeDefined();
  });

  it('creates inline indexes and autoincrement columns without a duplicate primary key', () => {
    const inline = executor.execute(
      'CREATE TABLE indexed (id INT PRIMARY KEY, name VARCHAR(50), INDEX idx_name (name))',
    );
    expect(inline.error).toBeUndefined();
    const indexes = executor.execute('SHOW INDEX FROM indexed');
    expect(indexes.rows.some((row) => String(row.Key_name).includes('idx_name'))).toBe(true);

    expect(executor.execute('CREATE TABLE auto_a (id INT PRIMARY KEY AUTO_INCREMENT, name TEXT)').error).toBeUndefined();
    expect(executor.execute("INSERT INTO auto_a (name) VALUES ('a')").error).toBeUndefined();
    expect(executor.execute('CREATE TABLE auto_b (id INT NOT NULL AUTO_INCREMENT, name TEXT, PRIMARY KEY (id))').error).toBeUndefined();
    expect(executor.execute("INSERT INTO auto_b (name) VALUES ('b')").error).toBeUndefined();
    expect(executor.execute('SELECT id FROM auto_b').rows[0]?.id).toBe(1);

    const commented = executor.execute("CREATE TABLE commented (id INT COMMENT 'user id') COMMENT = 'users'");
    expect(commented.error).toBeUndefined();
  });

  it('rebuilds tables inside a transaction and preserves foreign-key targets', () => {
    executor.execute('CREATE TABLE users (id INTEGER PRIMARY KEY)');
    executor.execute('INSERT INTO users VALUES (1)');
    executor.execute('CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INTEGER, FOREIGN KEY (user_id) REFERENCES users(id))');
    executor.execute('INSERT INTO posts VALUES (1, 1)');
    executor.execute('BEGIN');
    const altered = executor.execute('ALTER TABLE posts DROP COLUMN id');
    expect(altered.error).toBeUndefined();
    executor.execute('COMMIT');
    const definition = executor.execute('SHOW CREATE TABLE posts');
    expect(String(definition.rows[0]?.['Create Table'])).toContain('users');
    expect(executor.execute('SELECT user_id FROM posts').rows[0]?.user_id).toBe(1);
  });

  it('checks UPDATE joins and EXTRACT without treating keywords as tables', () => {
    executor.execute("CREATE USER 'reader'@'localhost'");
    executor.execute("GRANT SELECT ON main.t1 TO 'reader'@'localhost'");
    executor.execute('CREATE TABLE t1 (id INTEGER)');
    executor.execute('CREATE TABLE t2 (id INTEGER)');
    executor.execute("SET USER 'reader'@'localhost'");
    const joined = executor.execute('UPDATE t1 JOIN t2 ON t1.id = t2.id SET id = 1');
    expect(joined.error?.toLowerCase()).toContain('access denied');
    executor.execute("SET USER 'admin'@'localhost'");
    executor.execute("GRANT SELECT ON main.* TO 'reader'@'localhost'");
    executor.execute("SET USER 'reader'@'localhost'");
    const extracted = executor.execute('SELECT EXTRACT(YEAR FROM id) FROM t1');
    expect(extracted.error).toBeUndefined();
  });

  it('splits transaction statements and gives empty ANY/ALL the MySQL result', () => {
    const statements = splitSqlStatements('BEGIN; SELECT 1; COMMIT;');
    expect(statements).toHaveLength(3);

    executor.execute('CREATE TABLE empty_set (v INTEGER)');
    const all = executor.execute('SELECT 1 AS v WHERE 1 = ALL (SELECT v FROM empty_set)');
    expect(all.error).toBeUndefined();
    expect(all.rowCount).toBe(1);
    const any = executor.execute('SELECT 1 AS v WHERE 1 > ANY (SELECT v FROM empty_set)');
    expect(any.error).toBeUndefined();
    expect(any.rowCount).toBe(0);
  });

  it('rejects DML against a non-updatable view and upserts VALUES(col) with backticks', () => {
    executor.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');
    executor.execute("INSERT INTO t VALUES (1, 'a')");
    executor.execute('CREATE VIEW v AS SELECT id, COUNT(*) AS n FROM t GROUP BY id');
    const update = executor.execute('UPDATE v SET n = 2');
    expect(update.error?.toLowerCase()).toContain('not updatable');

    const upsert = executor.execute(
      "INSERT INTO t (id, name) VALUES (1, 'b') ON DUPLICATE KEY UPDATE name = VALUES(`name`)",
    );
    expect(upsert.error).toBeUndefined();
    expect(executor.execute('SELECT name FROM t').rows[0]?.name).toBe('b');
  });
});
