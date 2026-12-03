import { beforeEach, describe, expect, it } from 'vitest';
import { SqlExecutor } from '@/shared/engine/sql';
import { applyShowWhereFilter, splitShowWhere } from '@/shared/engine/sql/commands/show-filter';

describe('MySQL syntax compatibility', () => {
  let executor: SqlExecutor;

  beforeEach(async () => {
    executor = new SqlExecutor();
    await executor.init();
  });

  function value(sql: string): unknown {
    const result = executor.execute(`SELECT ${sql} AS v`);
    expect(result.error, sql).toBeUndefined();
    return result.rows[0]?.v;
  }

  describe('CAST and CONVERT', () => {
    it('casts to SIGNED/UNSIGNED as integers', () => {
      expect(value("CAST('42.9' AS SIGNED)")).toBe(42);
      expect(value("typeof(CAST('42.9' AS SIGNED))")).toBe('integer');
      expect(value("CAST('7' AS UNSIGNED)")).toBe(7);
      expect(value("CAST('7' AS SIGNED INTEGER)")).toBe(7);
      expect(value("CAST('abc' AS SIGNED)")).toBe(0);
      expect(value('CAST(NULL AS SIGNED)')).toBeNull();
    });

    it('casts to CHAR, DECIMAL and floating types', () => {
      expect(value("CAST('abcdef' AS CHAR(3))")).toBe('abc');
      expect(value('CAST(12345 AS CHAR)')).toBe('12345');
      expect(value("CAST('3.14159' AS DECIMAL(10, 2))")).toBe(3.14);
      expect(value('CAST(2.5 AS DECIMAL(5,0))')).toBe(3);
      expect(value("CAST('1.5' AS DOUBLE)")).toBe(1.5);
      expect(value("CAST('1.5' AS FLOAT)")).toBe(1.5);
    });

    it('casts to date and time types', () => {
      expect(value("CAST('2024-03-15 10:30:45' AS DATE)")).toBe('2024-03-15');
      expect(value("CAST('2024-03-15' AS DATETIME)")).toBe('2024-03-15 00:00:00');
      expect(value("CAST('2024-03-15 10:30:45' AS TIME)")).toBe('10:30:45');
      expect(value("CAST('garbage' AS DATE)")).toBeNull();
    });

    it('casts to BINARY and JSON', () => {
      expect(value("typeof(CAST('abc' AS BINARY))")).toBe('blob');
      expect(value(`CAST('{"a": 1}' AS JSON)`)).toBe('{"a":1}');
    });

    it('supports CONVERT with a type and with USING', () => {
      expect(value("CONVERT('42.9', SIGNED)")).toBe(42);
      expect(value("CONVERT('2024-03-15 10:30:45', DATE)")).toBe('2024-03-15');
      expect(value("CONVERT(123, CHAR)")).toBe('123');
      expect(value("CONVERT('héllo' USING utf8mb4)")).toBe('héllo');
      expect(value("typeof(CONVERT(5 USING utf8mb4))")).toBe('text');
    });

    it('keeps the MySQL call as the result column name', () => {
      const result = executor.execute("SELECT CAST('5' AS SIGNED)");
      expect(result.error).toBeUndefined();
      expect(result.columns).toEqual(["CAST('5' AS SIGNED)"]);
    });

    it('does not rewrite casts inside string literals', () => {
      expect(value("'CAST(x AS SIGNED)'")).toBe('CAST(x AS SIGNED)');
    });

    it('keeps SQLite-native cast targets working', () => {
      expect(value("CAST('9' AS INTEGER)")).toBe(9);
      expect(value('CAST(9 AS TEXT)')).toBe('9');
    });
  });

  describe('SQL-standard keyword-in-parens functions', () => {
    it('supports POSITION(sub IN str)', () => {
      expect(value("POSITION('bar' IN 'foobarbaz')")).toBe(4);
      expect(value("POSITION('x' IN 'foobar')")).toBe(0);
    });

    it('supports SUBSTRING and SUBSTR with FROM/FOR', () => {
      expect(value("SUBSTRING('abcdef' FROM 3)")).toBe('cdef');
      expect(value("SUBSTRING('abcdef' FROM 2 FOR 3)")).toBe('bcd');
      expect(value("SUBSTR('abcdef' FROM 4 FOR 2)")).toBe('de');
      expect(value("SUBSTRING('abcdef', 2, 3)")).toBe('bcd');
    });

    it('supports TRIM with directions and remove strings', () => {
      expect(value("TRIM('  hi  ')")).toBe('hi');
      expect(value("TRIM(LEADING 'x' FROM 'xxabcxx')")).toBe('abcxx');
      expect(value("TRIM(TRAILING 'x' FROM 'xxabcxx')")).toBe('xxabc');
      expect(value("TRIM(BOTH 'x' FROM 'xxabcxx')")).toBe('abc');
      expect(value("TRIM('x' FROM 'xxabcxx')")).toBe('abc');
      expect(value("TRIM(BOTH FROM '  abc  ')")).toBe('abc');
      expect(value("TRIM(BOTH 'ab' FROM 'ababXabab')")).toBe('X');
      expect(value("TRIM(LEADING 'ab' FROM 'abbaX')")).toBe('baX');
    });

    it('does not mistake EXTRACT ... FROM for SUBSTRING', () => {
      expect(value("EXTRACT(YEAR FROM '2024-03-15')")).toBe(2024);
    });
  });

  describe('INTERVAL date arithmetic', () => {
    it('adds and subtracts literal intervals', () => {
      expect(value("'2024-01-01' + INTERVAL 7 DAY")).toBe('2024-01-08');
      expect(value("'2024-03-01' - INTERVAL 1 MONTH")).toBe('2024-02-01');
      expect(value("'2024-01-31' + INTERVAL 1 MONTH")).toBe('2024-02-29');
      expect(value("'2024-01-01' + INTERVAL 2 WEEK")).toBe('2024-01-15');
      expect(value("'2024-01-01' + INTERVAL 1 QUARTER")).toBe('2024-04-01');
      expect(value("'2024-01-01 10:00:00' + INTERVAL 90 MINUTE")).toBe('2024-01-01 11:30:00');
      expect(value("'2024-01-01' + INTERVAL 1 HOUR")).toBe('2024-01-01 01:00:00');
      expect(value("'2024-01-01' + INTERVAL -1 DAY")).toBe('2023-12-31');
      expect(value("'2024-01-01' + INTERVAL NULL DAY")).toBeNull();
    });

    it('supports function operands and chained intervals', () => {
      expect(String(value('NOW() + INTERVAL 7 DAY'))).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      expect(value("DATE('2024-01-01') + INTERVAL 1 DAY")).toBe('2024-01-02');
      expect(value("'2024-01-01 00:00:00' + INTERVAL 1 DAY + INTERVAL 2 HOUR")).toBe('2024-01-02 02:00:00');
    });

    it('accepts column and expression amounts', () => {
      executor.execute('CREATE TABLE jobs (id INT PRIMARY KEY, created_at DATETIME, offset_days INT, weeks INT)');
      executor.execute("INSERT INTO jobs VALUES (1, '2024-01-01 08:00:00', 3, 2), (2, '2024-02-10 08:00:00', NULL, 1)");
      const days = executor.execute('SELECT id, created_at + INTERVAL offset_days DAY AS due FROM jobs ORDER BY id');
      expect(days.error).toBeUndefined();
      expect(days.rows.map((row) => row.due)).toEqual(['2024-01-04 08:00:00', null]);
      const weeks = executor.execute('SELECT created_at + INTERVAL weeks WEEK AS due FROM jobs ORDER BY id');
      expect(weeks.rows.map((row) => row.due)).toEqual(['2024-01-15 08:00:00', '2024-02-17 08:00:00']);
      const expr = executor.execute('SELECT created_at - INTERVAL (weeks * 2) DAY AS due FROM jobs WHERE id = 1');
      expect(expr.rows[0]?.due).toBe('2023-12-28 08:00:00');
      const filtered = executor.execute("SELECT id FROM jobs WHERE created_at > '2024-01-01' - INTERVAL 1 DAY ORDER BY id");
      expect(filtered.rows.map((row) => row.id)).toEqual([1, 2]);
    });

    it('supports DATE_ADD/DATE_SUB/ADDDATE/SUBDATE with expression amounts', () => {
      executor.execute('CREATE TABLE n (d DATE, k INT)');
      executor.execute("INSERT INTO n VALUES ('2024-01-01', 2)");
      expect(executor.execute('SELECT DATE_ADD(d, INTERVAL k WEEK) AS v FROM n').rows[0]?.v).toBe('2024-01-15');
      expect(executor.execute('SELECT DATE_SUB(d, INTERVAL k * 3 MONTH) AS v FROM n').rows[0]?.v).toBe('2023-07-01');
      expect(executor.execute('SELECT DATE_ADD(d, INTERVAL k QUARTER) AS v FROM n').rows[0]?.v).toBe('2024-07-01');
      expect(value("DATE_ADD('2024-01-01', INTERVAL 1 DAY)")).toBe('2024-01-02');
      expect(value("DATE_SUB('2024-01-01', INTERVAL 1 DAY)")).toBe('2023-12-31');
      expect(value("ADDDATE('2024-01-01', INTERVAL 1 MONTH)")).toBe('2024-02-01');
      expect(value("ADDDATE('2024-01-01', 10)")).toBe('2024-01-11');
      expect(value("SUBDATE('2024-01-31', 10)")).toBe('2024-01-21');
      expect(value("DATE_ADD('2024-01-01 10:00:00', INTERVAL '1:30' HOUR_MINUTE)")).toBe('2024-01-01 11:30:00');
      expect(value("DATE_ADD('2024-01-01', INTERVAL NULL DAY)")).toBeNull();
    });

    it('leaves interval-like text inside strings alone', () => {
      expect(value("'x + INTERVAL 1 DAY'")).toBe('x + INTERVAL 1 DAY');
    });
  });

  describe('FROM DUAL', () => {
    it('works with and without WHERE', () => {
      expect(executor.execute('SELECT 1 FROM DUAL').rows[0]?.['1']).toBe(1);
      expect(executor.execute('SELECT 2 + 3 AS five FROM DUAL').rows[0]?.five).toBe(5);
      expect(executor.execute('SELECT NOW() AS n FROM DUAL WHERE 1 = 1').rows).toHaveLength(1);
      expect(executor.execute('SELECT 1 AS x FROM dual WHERE 1 = 0').rows).toHaveLength(0);
      expect(executor.execute('SELECT 7 AS x FROM DUAL d').rows[0]?.x).toBe(7);
    });

    it('prefers a real table named dual', () => {
      executor.execute('CREATE TABLE dual (id INT, label TEXT)');
      executor.execute("INSERT INTO dual VALUES (1, 'real'), (2, 'also real')");
      const result = executor.execute('SELECT label FROM dual ORDER BY id');
      expect(result.error).toBeUndefined();
      expect(result.rows.map((row) => row.label)).toEqual(['real', 'also real']);
    });

    it('does not need SELECT privilege on DUAL', () => {
      executor.execute("CREATE USER 'reader'@'localhost' IDENTIFIED BY 'pw'");
      executor.execute('CREATE TABLE t (id INT)');
      executor.execute("GRANT SELECT ON main.t TO 'reader'@'localhost'");
      expect(executor.execute("SET USER 'reader'@'localhost'").error).toBeUndefined();
      const result = executor.execute('SELECT (SELECT COUNT(*) FROM t) AS c FROM DUAL');
      expect(result.error).toBeUndefined();
      expect(result.rows[0]?.c).toBe(0);
    });

    it('does not rewrite DUAL inside strings', () => {
      expect(value("'FROM DUAL'")).toBe('FROM DUAL');
    });
  });

  describe('boolean operators', () => {
    it('supports IS UNKNOWN and IS NOT UNKNOWN', () => {
      expect(value('NULL IS UNKNOWN')).toBe(1);
      expect(value('1 IS UNKNOWN')).toBe(0);
      expect(value('NULL IS NOT UNKNOWN')).toBe(0);
      expect(value('(1 = 1) IS NOT UNKNOWN')).toBe(1);
      expect(value("'IS UNKNOWN'")).toBe('IS UNKNOWN');
    });

    it('implements XOR with three-valued logic', () => {
      expect(value('1 XOR 1')).toBe(0);
      expect(value('1 XOR 0')).toBe(1);
      expect(value('0 XOR 1')).toBe(1);
      expect(value('0 XOR 0')).toBe(0);
      expect(value('1 XOR NULL')).toBeNull();
      expect(value('NULL XOR 0')).toBeNull();
      expect(value('2 XOR 5')).toBe(0);
      expect(value('1 XOR 1 XOR 1')).toBe(1);
    });

    it('respects XOR precedence between AND and OR', () => {
      expect(value('1 AND 1 XOR 0')).toBe(1);
      expect(value('1 OR 1 XOR 1')).toBe(1);
      expect(value('0 AND 0 XOR 1')).toBe(1);
      expect(value('(1 XOR 1) OR 0')).toBe(0);
    });

    it('converts text operands to numbers before XOR like MySQL', () => {
      expect(value("'a' XOR 0")).toBe(0);
      expect(value("'3' XOR 0")).toBe(1);
      expect(value("IF(1 XOR 0, 'yes', 'no')")).toBe('yes');
      expect(value("CASE WHEN 1 XOR 1 THEN 'a' ELSE 'b' END")).toBe('b');
    });

    it('uses XOR in WHERE clauses', () => {
      executor.execute('CREATE TABLE flags (id INT, a INT, b INT)');
      executor.execute('INSERT INTO flags VALUES (1, 1, 0), (2, 1, 1), (3, 0, 0), (4, 0, 1), (5, NULL, 1)');
      const result = executor.execute('SELECT id FROM flags WHERE a = 1 XOR b = 1 ORDER BY id');
      expect(result.error).toBeUndefined();
      expect(result.rows.map((row) => row.id)).toEqual([1, 4]);
    });
  });

  describe('SHOW ... WHERE', () => {
    beforeEach(() => {
      executor.execute('CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR(20), age INT)');
      executor.execute('CREATE TABLE orders (id INT PRIMARY KEY, user_id INT)');
      executor.execute('CREATE VIEW v_users AS SELECT id, name FROM users');
      executor.execute('CREATE DATABASE shop');
    });

    it('filters SHOW DATABASES and SHOW TABLES', () => {
      const dbs = executor.execute("SHOW DATABASES WHERE `Database` = 'shop'");
      expect(dbs.error).toBeUndefined();
      expect(dbs.rows.map((row) => row.Database)).toEqual(['shop']);

      const tables = executor.execute("SHOW TABLES WHERE Tables_in_main LIKE 'u%'");
      expect(tables.error).toBeUndefined();
      expect(tables.rows.map((row) => row.Tables_in_main)).toEqual(['users']);

      const notLike = executor.execute("SHOW TABLES WHERE Tables_in_main NOT LIKE 'u%' AND Tables_in_main <> 'v_users'");
      expect(notLike.rows.map((row) => row.Tables_in_main)).toEqual(['orders']);

      const full = executor.execute("SHOW FULL TABLES WHERE Table_type = 'VIEW'");
      expect(full.rows.map((row) => row.Tables_in_main)).toEqual(['v_users']);

      const inList = executor.execute("SHOW TABLES WHERE Tables_in_main IN ('orders', 'users', 'nope')");
      expect(inList.rows.map((row) => row.Tables_in_main)).toEqual(['orders', 'users']);
    });

    it('filters SHOW COLUMNS, TABLE STATUS and TRIGGERS', () => {
      const columns = executor.execute("SHOW COLUMNS FROM users WHERE Field != 'id' AND `Null` = 'YES'");
      expect(columns.error).toBeUndefined();
      expect(columns.rows.map((row) => row.Field)).toEqual(['name', 'age']);

      const fields = executor.execute("SHOW FULL FIELDS FROM users WHERE `Key` = 'PRI'");
      expect(fields.rows.map((row) => row.Field)).toEqual(['id']);

      const status = executor.execute("SHOW TABLE STATUS WHERE Name = 'orders'");
      expect(status.error).toBeUndefined();
      expect(status.rows.map((row) => row.Name)).toEqual(['orders']);

      executor.execute('CREATE TRIGGER trg_a AFTER INSERT ON users FOR EACH ROW BEGIN UPDATE orders SET user_id = user_id; END');
      const triggers = executor.execute("SHOW TRIGGERS WHERE `Table` = 'users' OR `Trigger` = 'zzz'");
      expect(triggers.error).toBeUndefined();
      expect(triggers.rows.map((row) => row.Trigger)).toEqual(['trg_a']);
      expect(executor.execute("SHOW TRIGGERS WHERE `Table` = 'orders'").rows).toHaveLength(0);
    });

    it('filters SHOW VARIABLES, STATUS, CHARACTER SET and COLLATION', () => {
      const vars = executor.execute("SHOW VARIABLES WHERE Variable_name = 'autocommit'");
      expect(vars.rows.map((row) => row.Variable_name)).toEqual(['autocommit']);
      const globalVars = executor.execute("SHOW GLOBAL VARIABLES WHERE Variable_name LIKE 'character%' AND Value = 'utf8mb4'");
      expect(globalVars.rows.map((row) => row.Variable_name)).toEqual(['character_set_server']);
      const status = executor.execute("SHOW STATUS WHERE Variable_name = 'Uptime'");
      expect(status.rows.map((row) => row.Variable_name)).toEqual(['Uptime']);
      const charsets = executor.execute("SHOW CHARACTER SET WHERE Charset = 'latin1'");
      expect(charsets.rows.map((row) => row.Charset)).toEqual(['latin1']);
      const collations = executor.execute("SHOW COLLATION WHERE Charset = 'utf8' OR Collation = 'latin1_swedish_ci'");
      expect(collations.rows.map((row) => row.Collation)).toEqual(['utf8_general_ci', 'latin1_swedish_ci']);
    });

    it('exposes a reusable row filter helper', () => {
      const rows = [{ name: 'alpha', size: 3 }, { name: 'beta', size: 10 }, { name: 'Gamma', size: null }];
      const names = (where: string) => {
        const result = applyShowWhereFilter(rows, where);
        expect(result.ok, where).toBe(true);
        return result.ok ? result.rows.map((row) => row.name) : [];
      };
      expect(names("name = 'ALPHA'")).toEqual(['alpha']);
      expect(names("name != 'alpha' AND size > 5")).toEqual(['beta']);
      expect(names("name <> 'alpha' AND NOT name = 'beta'")).toEqual(['Gamma']);
      expect(names("name LIKE '%a' OR size = 10")).toEqual(['alpha', 'beta', 'Gamma']);
      expect(names("name NOT LIKE 'a%'")).toEqual(['beta', 'Gamma']);
      expect(names("name IN ('beta', 'gamma')")).toEqual(['beta', 'Gamma']);
      expect(names("name NOT IN ('beta')")).toEqual(['alpha', 'Gamma']);
      expect(names('size IS NULL')).toEqual(['Gamma']);
      expect(names('(size < 5 OR size >= 10) AND size IS NOT NULL')).toEqual(['alpha', 'beta']);
      expect(applyShowWhereFilter(rows, 'bogus = 1')).toEqual({ ok: false, error: "Unknown column 'bogus' in 'where clause'" });
      expect(splitShowWhere("SHOW TABLES WHERE Tables_in_main = 'WHERE'")).toEqual({
        base: 'SHOW TABLES',
        where: "Tables_in_main = 'WHERE'",
      });
      expect(splitShowWhere("SHOW TABLES LIKE 'where'")).toEqual({ base: "SHOW TABLES LIKE 'where'" });
    });

    it('rejects unknown columns and malformed conditions', () => {
      expect(executor.execute("SHOW TABLES WHERE nope = 'x'").error).toMatch(/Unknown column 'nope'/);
      expect(executor.execute('SHOW DATABASES WHERE').error).toBeDefined();
      expect(executor.execute("SHOW DATABASES WHERE `Database` ~~ 'x'").error).toBeDefined();
    });
  });

  describe('negative LIMIT and OFFSET', () => {
    beforeEach(() => {
      executor.execute('CREATE TABLE nums (n INT)');
      executor.execute('INSERT INTO nums VALUES (1), (2), (3)');
    });

    it('rejects negative LIMIT and OFFSET', () => {
      for (const sql of [
        'SELECT * FROM nums LIMIT -1',
        'SELECT * FROM nums LIMIT 1 OFFSET -1',
        'SELECT * FROM nums LIMIT 1, -1',
        'SELECT * FROM nums LIMIT - 1',
      ]) {
        const result = executor.execute(sql);
        expect(result.error, sql).toMatch(/LIMIT and OFFSET must be non-negative/);
        expect(result.errorDetails?.category, sql).toBe('syntax');
      }
    });

    it('keeps non-negative LIMIT/OFFSET working and ignores string literals', () => {
      expect(executor.execute('SELECT * FROM nums ORDER BY n LIMIT 2').rowCount).toBe(2);
      expect(executor.execute('SELECT * FROM nums ORDER BY n LIMIT 1, 2').rows.map((row) => row.n)).toEqual([2, 3]);
      expect(executor.execute('SELECT * FROM nums ORDER BY n LIMIT 2 OFFSET 2').rows.map((row) => row.n)).toEqual([3]);
      expect(value("'LIMIT -1'")).toBe('LIMIT -1');
      expect(executor.execute('SELECT n - 1 AS d FROM nums ORDER BY n LIMIT 1').rows[0]?.d).toBe(0);
    });
  });
});
