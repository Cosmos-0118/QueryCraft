import { beforeEach, describe, expect, it } from 'vitest';
import { SqlExecutor } from '@/shared/engine/sql';

describe('MySQL DDL constraint enforcement', () => {
  let executor: SqlExecutor;

  beforeEach(async () => {
    executor = new SqlExecutor();
    await executor.init();
  });

  function ok(sql: string) {
    const result = executor.execute(sql);
    expect(result.error, sql).toBeUndefined();
    return result;
  }

  function expectConstraint(sql: string, pattern: RegExp) {
    const result = executor.execute(sql);
    expect(result.error, sql).toMatch(pattern);
    expect(result.errorDetails?.category, sql).toBe('constraint');
    return result;
  }

  describe('VARCHAR(n) and CHAR(n)', () => {
    beforeEach(() => {
      ok('CREATE TABLE people (id INT PRIMARY KEY, name VARCHAR(5), code CHAR(2), tag NVARCHAR(3), initial NCHAR(1))');
    });

    it('accepts values within the declared length', () => {
      ok("INSERT INTO people VALUES (1, 'Alice', 'AB', 'abc', 'x')");
      ok("INSERT INTO people VALUES (2, NULL, NULL, NULL, NULL)");
      ok("INSERT INTO people VALUES (3, '', '', '', '')");
      expect(executor.execute('SELECT COUNT(*) AS c FROM people').rows[0]?.c).toBe(3);
    });

    it('rejects values that are too long with a friendly message', () => {
      const result = expectConstraint("INSERT INTO people VALUES (1, 'Alicia', 'AB', 'abc', 'x')", /Data too long for column 'name'.*5/);
      expect(result.error).not.toMatch(/CAST|length\(/);
      expectConstraint("INSERT INTO people VALUES (1, 'Al', 'ABC', 'abc', 'x')", /Data too long for column 'code'.*2/);
      expectConstraint("INSERT INTO people VALUES (1, 'Al', 'AB', 'abcd', 'x')", /Data too long for column 'tag'/);
      expectConstraint("INSERT INTO people VALUES (1, 'Al', 'AB', 'abc', 'xy')", /Data too long for column 'initial'/);
      expectConstraint("INSERT INTO people (id, name) VALUES (9, 'a very long name')", /Data too long/);
    });

    it('counts characters, not bytes, and checks UPDATE too', () => {
      ok("INSERT INTO people (id, name) VALUES (1, 'héllo')");
      expectConstraint("UPDATE people SET name = 'toolong' WHERE id = 1", /Data too long for column 'name'/);
    });

    it('reports DESCRIBE types as plain SQLite types', () => {
      const types = Object.fromEntries(ok('DESCRIBE people').rows.map((row) => [row.Field, row.Type]));
      expect(types).toEqual({ id: 'INTEGER', name: 'TEXT', code: 'TEXT', tag: 'TEXT', initial: 'TEXT' });
    });

    it('rejects invalid lengths when the table is created', () => {
      expect(executor.execute('CREATE TABLE bad (a VARCHAR(-1))').error).toMatch(/Invalid length '-1' for VARCHAR/);
      expect(executor.execute('CREATE TABLE bad (a VARCHAR(2.5))').error).toMatch(/Invalid length/);
      expect(executor.execute('CREATE TABLE bad (a VARCHAR(abc))').error).toMatch(/Invalid length/);
      expect(executor.execute('CREATE TABLE bad (a VARCHAR)').error).toMatch(/requires a length/);
      expect(executor.execute('CREATE TABLE bad (a VARCHAR(70000))').error).toMatch(/too big/);
      expect(executor.execute('CREATE TABLE bad (a CHAR(300))').error).toMatch(/too big/);
      expect(executor.execute('SHOW TABLES').rows.map((row) => row.Tables_in_main)).not.toContain('bad');
    });

    it('treats a bare CHAR as CHAR(1)', () => {
      ok('CREATE TABLE flags (f CHAR)');
      ok("INSERT INTO flags VALUES ('y')");
      expectConstraint("INSERT INTO flags VALUES ('yy')", /Data too long for column 'f'/);
    });
  });

  describe('ENUM', () => {
    beforeEach(() => {
      ok("CREATE TABLE tickets (id INT PRIMARY KEY, status ENUM('open', 'in progress', 'it''s done') NOT NULL DEFAULT 'open')");
    });

    it('accepts declared members, NULLs for nullable columns and defaults', () => {
      ok("INSERT INTO tickets VALUES (1, 'in progress')");
      ok("INSERT INTO tickets VALUES (2, 'it''s done')");
      ok('INSERT INTO tickets (id) VALUES (3)');
      expect(executor.execute('SELECT status FROM tickets WHERE id = 3').rows[0]?.status).toBe('open');
      ok("CREATE TABLE maybe (e ENUM('a', 'b'))");
      ok('INSERT INTO maybe VALUES (NULL)');
    });

    it('rejects values outside the member list', () => {
      const result = expectConstraint("INSERT INTO tickets VALUES (4, 'closed')", /Data truncated for column 'status'.*ENUM members/);
      expect(result.error).toMatch(/'open'/);
      ok("INSERT INTO tickets VALUES (5, 'open')");
      expectConstraint("UPDATE tickets SET status = 'bogus' WHERE id = 5", /ENUM members/);
    });

    it('rejects empty and non-literal ENUM definitions', () => {
      expect(executor.execute('CREATE TABLE bad (e ENUM())').error).toMatch(/at least one/);
      expect(executor.execute('CREATE TABLE bad (e ENUM(a, b))').error).toMatch(/quoted string/);
    });
  });

  describe('SET', () => {
    beforeEach(() => {
      ok("CREATE TABLE perms (id INT PRIMARY KEY, flags SET('read', 'write', 'admin'))");
    });

    it('accepts empty sets, single members and combinations', () => {
      ok("INSERT INTO perms VALUES (1, '')");
      ok("INSERT INTO perms VALUES (2, 'read')");
      ok("INSERT INTO perms VALUES (3, 'read,write')");
      ok('INSERT INTO perms VALUES (4, NULL)');
      expect(executor.execute('SELECT COUNT(*) AS c FROM perms').rows[0]?.c).toBe(4);
    });

    it('rejects unknown members without exposing helper names', () => {
      const result = expectConstraint("INSERT INTO perms VALUES (5, 'read,delete')", /Data truncated for column 'flags'.*SET members.*read, write, admin/);
      expect(result.error).not.toMatch(/__qc/);
      expect(result.errorDetails?.rawMessage).toBeDefined();
      expectConstraint("INSERT INTO perms VALUES (6, 'nope')", /SET members/);
    });

    it('rejects empty SET definitions', () => {
      expect(executor.execute('CREATE TABLE bad (s SET())').error).toMatch(/at least one/);
    });
  });

  describe('UNSIGNED', () => {
    it('rejects negative values for every unsigned numeric type', () => {
      ok('CREATE TABLE u (a TINYINT UNSIGNED, b SMALLINT UNSIGNED, c MEDIUMINT UNSIGNED, d INT UNSIGNED, e BIGINT UNSIGNED, f DECIMAL(5,2) UNSIGNED, g FLOAT UNSIGNED, h DOUBLE UNSIGNED, i DOUBLE PRECISION UNSIGNED, j NUMERIC(4,1) UNSIGNED, k REAL UNSIGNED, l INTEGER UNSIGNED)');
      ok('INSERT INTO u VALUES (0, 1, 2, 3, 4, 5.5, 6.5, 7.5, 8.5, 9.5, 1.5, 12)');
      ok('INSERT INTO u VALUES (NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)');
      for (const column of 'abcdefghijkl') {
        const values = Array.from('abcdefghijkl', (c) => (c === column ? '-1' : '1')).join(', ');
        expectConstraint(`INSERT INTO u VALUES (${values})`, /Out of range value for column '.'.*UNSIGNED/);
      }
    });

    it('keeps UNSIGNED AUTO_INCREMENT primary keys working', () => {
      ok('CREATE TABLE seq (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, label VARCHAR(10))');
      ok("INSERT INTO seq (label) VALUES ('a'), ('b')");
      expect(executor.execute('SELECT id FROM seq ORDER BY id').rows.map((row) => row.id)).toEqual([1, 2]);
      expectConstraint("INSERT INTO seq (id, label) VALUES (-5, 'c')", /Out of range value for column 'id'/);
    });

    it('does not restrict signed columns', () => {
      ok('CREATE TABLE s (a INT, b INT SIGNED)');
      ok('INSERT INTO s VALUES (-1, -2)');
    });
  });

  describe('defaults and string literals in DDL', () => {
    it('does not rewrite function names inside string defaults', () => {
      ok("CREATE TABLE d (id INT, note VARCHAR(40) DEFAULT 'DEFAULT NOW() text', at TIMESTAMP DEFAULT NOW())");
      ok('INSERT INTO d (id) VALUES (1)');
      const row = executor.execute('SELECT note, at FROM d').rows[0];
      expect(row?.note).toBe('DEFAULT NOW() text');
      expect(String(row?.at)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it('keeps repeated spaces inside defaults and ENUM members', () => {
      ok("CREATE TABLE sp (a VARCHAR(20) DEFAULT 'two  spaces', b ENUM('x  y', 'z'))");
      ok("INSERT INTO sp (b) VALUES ('x  y')");
      expect(executor.execute('SELECT a FROM sp').rows[0]?.a).toBe('two  spaces');
      expectConstraint("INSERT INTO sp (b) VALUES ('x y')", /ENUM members/);
    });

    it('supports CURDATE() and CURRENT_TIMESTAMP() defaults', () => {
      ok('CREATE TABLE t (id INT, d DATE DEFAULT CURDATE(), ts DATETIME DEFAULT CURRENT_TIMESTAMP())');
      ok('INSERT INTO t (id) VALUES (1)');
      const row = executor.execute('SELECT d, ts FROM t').rows[0];
      expect(String(row?.d)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(String(row?.ts)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });
  });

  describe('ALTER TABLE column changes keep constraints', () => {
    beforeEach(() => {
      ok('CREATE TABLE emp (id INT PRIMARY KEY, name VARCHAR(5), grade INT UNSIGNED)');
      ok("INSERT INTO emp VALUES (1, 'Ann', 3)");
    });

    it('adds constrained columns', () => {
      ok("ALTER TABLE emp ADD COLUMN level ENUM('jr', 'sr') DEFAULT 'jr'");
      ok("ALTER TABLE emp ADD COLUMN nick VARCHAR(2)");
      expect(executor.execute('SELECT level FROM emp').rows[0]?.level).toBe('jr');
      expectConstraint("UPDATE emp SET level = 'lead'", /ENUM members/);
      expectConstraint("UPDATE emp SET nick = 'abc'", /Data too long for column 'nick'/);
    });

    it('applies new constraints on MODIFY and rejects existing violations', () => {
      ok('ALTER TABLE emp MODIFY name VARCHAR(10)');
      ok("INSERT INTO emp VALUES (2, 'Barbara', 1)");
      expectConstraint("INSERT INTO emp VALUES (3, 'Bartholomew', 1)", /Data too long for column 'name'/);
      const shrink = executor.execute('ALTER TABLE emp MODIFY name VARCHAR(3)');
      expect(shrink.error).toBeDefined();
      expect(shrink.errorDetails?.category).toBe('constraint');
    });

    it('keeps constraints of untouched columns through MODIFY and DROP COLUMN', () => {
      ok('ALTER TABLE emp MODIFY grade INT UNSIGNED NOT NULL');
      expectConstraint('INSERT INTO emp VALUES (4, "x", -1)', /Out of range value for column 'grade'/);
      ok('ALTER TABLE emp DROP COLUMN name');
      expectConstraint('INSERT INTO emp VALUES (5, -1)', /Out of range value for column 'grade'/);
    });

    it('moves constraints with CHANGE COLUMN', () => {
      ok('ALTER TABLE emp CHANGE name full_name VARCHAR(4)');
      expectConstraint("INSERT INTO emp VALUES (6, 'Alexandra', 1)", /Data too long for column 'full_name'.*4/);
      ok("INSERT INTO emp VALUES (7, 'Alex', 1)");
    });

    it('rewrites the renamed column inside its own CHECK for RENAME COLUMN', () => {
      ok('ALTER TABLE emp RENAME COLUMN name TO label');
      expectConstraint("INSERT INTO emp VALUES (8, 'Alexandra', 1)", /Data too long for column 'label'/);
      ok("INSERT INTO emp VALUES (9, 'Alex', 1)");
      ok('ALTER TABLE emp RENAME COLUMN grade TO rank_no');
      expectConstraint("INSERT INTO emp VALUES (10, 'Al', -4)", /Out of range value for column 'rank_no'/);
    });

    it('rewrites renamed columns referenced from other columns CHECK constraints', () => {
      ok('CREATE TABLE r (lo INT, hi INT CHECK (hi >= lo))');
      ok('ALTER TABLE r RENAME COLUMN lo TO low');
      ok('INSERT INTO r VALUES (1, 2)');
      expect(executor.execute('INSERT INTO r VALUES (5, 2)').error).toBeDefined();
    });
  });

  describe('ALTER TABLE operations', () => {
    it('drops the primary key and keeps the columns NOT NULL', () => {
      ok('CREATE TABLE pk1 (id INT PRIMARY KEY, v INT)');
      ok('INSERT INTO pk1 VALUES (1, 1)');
      ok('ALTER TABLE pk1 DROP PRIMARY KEY');
      ok('INSERT INTO pk1 VALUES (1, 2)');
      expect(executor.execute('SELECT COUNT(*) AS c FROM pk1').rows[0]?.c).toBe(2);
      expect(executor.execute('INSERT INTO pk1 VALUES (NULL, 3)').error).toBeDefined();
      expect(executor.execute('ALTER TABLE pk1 DROP PRIMARY KEY').error).toMatch(/Can't DROP 'PRIMARY'/);
    });

    it('drops composite and named table-level primary keys', () => {
      ok('CREATE TABLE pk2 (a INT, b INT, CONSTRAINT pk_ab PRIMARY KEY (a, b))');
      ok('INSERT INTO pk2 VALUES (1, 1)');
      expect(executor.execute('INSERT INTO pk2 VALUES (1, 1)').error).toBeDefined();
      ok('ALTER TABLE pk2 DROP PRIMARY KEY');
      ok('INSERT INTO pk2 VALUES (1, 1)');
    });

    it('adds a primary key and refuses a second one', () => {
      ok('CREATE TABLE pk3 (id VARCHAR(5), v INT)');
      ok("INSERT INTO pk3 VALUES ('a', 1)");
      ok('ALTER TABLE pk3 ADD PRIMARY KEY (id)');
      expect(executor.execute('ALTER TABLE pk3 ADD PRIMARY KEY (v)').error).toMatch(/Multiple primary key/);
      expectConstraint('INSERT INTO pk3 (v) VALUES (1)', /Column 'id' cannot be null/);
      expectConstraint("INSERT INTO pk3 VALUES ('a', 2)", /Duplicate entry/);
    });

    it('drops foreign keys by explicit and generated name', () => {
      ok('CREATE TABLE parent (id INT PRIMARY KEY)');
      ok('CREATE TABLE child1 (id INT, pid INT, CONSTRAINT fk_parent FOREIGN KEY (pid) REFERENCES parent(id))');
      ok('CREATE TABLE child2 (id INT, pid INT, FOREIGN KEY (pid) REFERENCES parent(id))');
      expectConstraint('INSERT INTO child1 VALUES (1, 99)', /foreign key/i);
      ok('ALTER TABLE child1 DROP FOREIGN KEY fk_parent');
      ok('INSERT INTO child1 VALUES (1, 99)');
      expectConstraint('INSERT INTO child2 VALUES (1, 99)', /foreign key/i);
      ok('ALTER TABLE child2 DROP FOREIGN KEY child2_ibfk_1');
      ok('INSERT INTO child2 VALUES (1, 99)');
      expect(executor.execute('ALTER TABLE child2 DROP FOREIGN KEY nope').error).toMatch(/Can't DROP FOREIGN KEY 'nope'/);
    });

    it('adds named foreign keys that can be dropped again and validates existing rows', () => {
      ok('CREATE TABLE p2 (id INT PRIMARY KEY)');
      ok('INSERT INTO p2 VALUES (1)');
      ok('CREATE TABLE c3 (id INT, pid INT)');
      ok('INSERT INTO c3 VALUES (1, 1), (2, 7)');
      expect(executor.execute('ALTER TABLE c3 ADD CONSTRAINT fk_p2 FOREIGN KEY (pid) REFERENCES p2(id)').error)
        .toMatch(/foreign key constraint fails/);
      ok('DELETE FROM c3 WHERE pid = 7');
      ok('ALTER TABLE c3 ADD CONSTRAINT fk_p2 FOREIGN KEY (pid) REFERENCES p2(id)');
      expectConstraint('INSERT INTO c3 VALUES (3, 9)', /foreign key/i);
      ok('ALTER TABLE c3 DROP FOREIGN KEY fk_p2');
      ok('INSERT INTO c3 VALUES (3, 9)');
    });

    it('adds and drops check constraints', () => {
      ok('CREATE TABLE ck (id INT, age INT, CONSTRAINT age_pos CHECK (age >= 0))');
      expectConstraint('INSERT INTO ck VALUES (1, -1)', /Check constraint 'age_pos' is violated/);
      ok('ALTER TABLE ck DROP CONSTRAINT age_pos');
      ok('INSERT INTO ck VALUES (1, -1)');
      ok('ALTER TABLE ck ADD CONSTRAINT age_max CHECK (age < 150)');
      expectConstraint('INSERT INTO ck VALUES (2, 200)', /Check constraint 'age_max' is violated/);
      ok('ALTER TABLE ck DROP CHECK age_max');
      ok('INSERT INTO ck VALUES (2, 200)');
      expect(executor.execute('ALTER TABLE ck DROP CONSTRAINT ghost').error).toMatch(/Can't DROP 'ghost'/);
      ok('ALTER TABLE ck ADD CHECK (id > 0)');
      expectConstraint('INSERT INTO ck VALUES (0, 1)', /Check constraint/);
    });

    it('drops unnamed table checks by their generated name', () => {
      ok('CREATE TABLE ck2 (a INT, CHECK (a > 0))');
      expectConstraint('INSERT INTO ck2 VALUES (0)', /Check constraint/);
      ok('ALTER TABLE ck2 DROP CHECK ck2_chk_1');
      ok('INSERT INTO ck2 VALUES (0)');
    });

    it('adds unique keys that can be dropped by name', () => {
      ok('CREATE TABLE uq (id INT PRIMARY KEY, email VARCHAR(30), alt VARCHAR(30))');
      ok('ALTER TABLE uq ADD UNIQUE (email)');
      ok('ALTER TABLE uq ADD CONSTRAINT uq_alt UNIQUE (alt)');
      ok("INSERT INTO uq VALUES (1, 'a', 'x')");
      expectConstraint("INSERT INTO uq VALUES (2, 'a', 'y')", /UNIQUE/i);
      expectConstraint("INSERT INTO uq VALUES (3, 'b', 'x')", /UNIQUE/i);
      const names = ok('SHOW INDEX FROM uq').rows.map((row) => row.Key_name);
      expect(names).toEqual(expect.arrayContaining(['email', 'uq_alt']));
      ok('ALTER TABLE uq DROP INDEX email');
      ok("INSERT INTO uq VALUES (2, 'a', 'y')");
      ok('ALTER TABLE uq DROP INDEX uq_alt');
    });

    it('drops inline and table-level UNIQUE constraints through DROP INDEX', () => {
      ok('CREATE TABLE uq2 (id INT, email VARCHAR(30) UNIQUE, code VARCHAR(5), UNIQUE (code))');
      ok("INSERT INTO uq2 VALUES (1, 'a', 'c1')");
      expectConstraint("INSERT INTO uq2 VALUES (2, 'a', 'c2')", /UNIQUE/i);
      ok('ALTER TABLE uq2 DROP INDEX email');
      ok("INSERT INTO uq2 VALUES (2, 'a', 'c2')");
      ok('ALTER TABLE uq2 DROP INDEX code');
      ok("INSERT INTO uq2 VALUES (3, 'b', 'c1')");
    });

    it('renames indexes with RENAME INDEX and RENAME KEY', () => {
      ok('CREATE TABLE ri (id INT PRIMARY KEY, a INT, b INT)');
      ok('CREATE INDEX idx_a ON ri (a)');
      ok('CREATE UNIQUE INDEX idx_b ON ri (b)');
      ok('ALTER TABLE ri RENAME INDEX idx_a TO idx_a2');
      ok('ALTER TABLE ri RENAME KEY idx_b TO idx_b2');
      const names = ok('SHOW INDEX FROM ri').rows.map((row) => row.Key_name);
      expect(names).toEqual(expect.arrayContaining(['idx_a2', 'idx_b2']));
      expect(names).not.toContain('idx_a');
      expect(executor.execute('ALTER TABLE ri RENAME INDEX nope TO other').error).toMatch(/doesn't exist/);
      expect(executor.execute('ALTER TABLE ri RENAME INDEX idx_a2 TO idx_b2').error).toMatch(/Duplicate key name/);
      ok('INSERT INTO ri VALUES (1, 1, 1)');
      expectConstraint('INSERT INTO ri VALUES (2, 2, 1)', /UNIQUE/i);
    });

    it('accepts table-option-only clauses', () => {
      ok('CREATE TABLE opt (id INT AUTO_INCREMENT PRIMARY KEY, v INT)');
      for (const sql of [
        'ALTER TABLE opt ENGINE = InnoDB',
        'ALTER TABLE opt ENGINE=InnoDB, AUTO_INCREMENT=100',
        'ALTER TABLE opt DEFAULT CHARSET = utf8mb4',
        'ALTER TABLE opt CHARSET = utf8mb4',
        'ALTER TABLE opt COLLATE = utf8mb4_general_ci',
        "ALTER TABLE opt COMMENT = 'hello, world'",
        'ALTER TABLE opt ROW_FORMAT = DYNAMIC',
        'ALTER TABLE opt CONVERT TO CHARACTER SET utf8mb4',
        "ALTER TABLE opt ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='x'",
      ]) {
        ok(sql);
      }
      ok('INSERT INTO opt (v) VALUES (1)');
      expect(executor.execute('SELECT id FROM opt').rows[0]?.id).toBe(100);
      ok('ALTER TABLE opt AUTO_INCREMENT = 5');
      ok('INSERT INTO opt (v) VALUES (2)');
      expect(executor.execute('SELECT MAX(id) AS m FROM opt').rows[0]?.m).toBe(101);
      ok('ALTER TABLE opt AUTO_INCREMENT = 500');
      ok('INSERT INTO opt (v) VALUES (3)');
      expect(executor.execute('SELECT MAX(id) AS m FROM opt').rows[0]?.m).toBe(500);
    });

    it('rebuilds tables that views and indexes depend on', () => {
      ok('CREATE TABLE base (id INT PRIMARY KEY, label VARCHAR(10))');
      ok('CREATE INDEX idx_label ON base (label)');
      ok('CREATE VIEW base_view AS SELECT id, label FROM base');
      ok("INSERT INTO base VALUES (1, 'a')");
      ok('ALTER TABLE base ADD COLUMN extra VARCHAR(5)');
      ok('ALTER TABLE base RENAME COLUMN extra TO more');
      expect(executor.execute('SELECT label FROM base_view').rows[0]?.label).toBe('a');
      expect(ok('SHOW INDEX FROM base').rows.map((row) => row.Key_name)).toContain('idx_label');
    });

    it('rejects unknown ALTER clauses and unknown targets', () => {
      ok('CREATE TABLE misc (id INT)');
      expect(executor.execute('ALTER TABLE misc FROBNICATE 1').error).toBeDefined();
      expect(executor.execute('ALTER TABLE ghost ENGINE = InnoDB').error).toMatch(/doesn't exist/);
      expect(executor.execute('ALTER TABLE misc RENAME INDEX').error).toBeDefined();
    });

    it('supports RENAME TO and RENAME AS', () => {
      ok('CREATE TABLE old_name (id INT)');
      ok('ALTER TABLE old_name RENAME TO mid_name');
      ok('ALTER TABLE mid_name RENAME AS new_name');
      expect(executor.execute('SHOW TABLES').rows.map((row) => row.Tables_in_main)).toEqual(['new_name']);
    });
  });

  describe('CREATE TABLE IF NOT EXISTS with inline indexes', () => {
    it('does not fail when the table already exists', () => {
      const ddl = 'CREATE TABLE IF NOT EXISTS ine (id INT PRIMARY KEY, name VARCHAR(10), INDEX idx_name (name), UNIQUE KEY uq_name (name))';
      ok(ddl);
      ok("INSERT INTO ine VALUES (1, 'a')");
      ok(ddl);
      expect(executor.execute('SELECT COUNT(*) AS c FROM ine').rows[0]?.c).toBe(1);
      expect(ok('SHOW INDEX FROM ine').rows.map((row) => row.Key_name)).toEqual(expect.arrayContaining(['idx_name', 'uq_name']));
    });

    it('still fails for a plain CREATE TABLE on an existing table', () => {
      ok('CREATE TABLE dup (id INT, INDEX idx_id (id))');
      expect(executor.execute('CREATE TABLE dup (id INT, INDEX idx_id (id))').error).toMatch(/already exists/);
    });
  });

  describe('TRUNCATE TABLE', () => {
    it('restarts AUTO_INCREMENT at 1', () => {
      ok('CREATE TABLE tr (id INT AUTO_INCREMENT PRIMARY KEY, v INT)');
      ok('INSERT INTO tr (v) VALUES (1), (2), (3)');
      ok('TRUNCATE TABLE tr');
      expect(executor.execute('SELECT COUNT(*) AS c FROM tr').rows[0]?.c).toBe(0);
      ok('INSERT INTO tr (v) VALUES (9)');
      expect(executor.execute('SELECT id FROM tr').rows[0]?.id).toBe(1);
    });

    it('resets the sequence regardless of identifier case and works without a sequence table', () => {
      ok('CREATE TABLE Tr2 (id INT AUTO_INCREMENT PRIMARY KEY)');
      ok('INSERT INTO Tr2 VALUES (NULL), (NULL)');
      ok('TRUNCATE tr2');
      ok('INSERT INTO Tr2 VALUES (NULL)');
      expect(executor.execute('SELECT id FROM Tr2').rows[0]?.id).toBe(1);
      ok('CREATE TABLE plain (a INT)');
      ok('TRUNCATE TABLE plain');
      expect(executor.execute('TRUNCATE TABLE ghost').error).toBeDefined();
    });
  });
});
