import { beforeEach, describe, expect, it } from 'vitest';
import { SqlExecutor } from '@/shared/engine/sql';

describe('MySQL function library', () => {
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

  describe('string functions', () => {
    it('measures and slices strings', () => {
      expect(value("CHAR_LENGTH('héllo')")).toBe(5);
      expect(value("CHARACTER_LENGTH('abc')")).toBe(3);
      expect(value("BIT_LENGTH('abc')")).toBe(24);
      expect(value("LEFT('abcdef', 2)")).toBe('ab');
      expect(value("RIGHT('abcdef', 2)")).toBe('ef');
      expect(value("MID('abcdef', 2)")).toBe('bcdef');
      expect(value("MID('abcdef', 2, 3)")).toBe('bcd');
      expect(value("MID('abcdef', -3, 2)")).toBe('de');
      expect(value("MID('abcdef', 0)")).toBe('');
      expect(value("SUBSTRING_INDEX('www.mysql.com', '.', 2)")).toBe('www.mysql');
      expect(value("SUBSTRING_INDEX('www.mysql.com', '.', -1)")).toBe('com');
    });

    it('locates and compares strings', () => {
      expect(value("LOCATE('bar', 'foobarbar')")).toBe(4);
      expect(value("LOCATE('bar', 'foobarbar', 5)")).toBe(7);
      expect(value("LOCATE('x', 'foobar')")).toBe(0);
      expect(value("FIND_IN_SET('b', 'a,b,c')")).toBe(2);
      expect(value("FIND_IN_SET('z', 'a,b,c')")).toBe(0);
      expect(value("STRCMP('a', 'b')")).toBe(-1);
      expect(value("STRCMP('b', 'a')")).toBe(1);
      expect(value("STRCMP('a', 'A')")).toBe(0);
      expect(value("ASCII('A')")).toBe(65);
      expect(value("ORD('A')")).toBe(65);
      expect(value("LCASE('AbC')")).toBe('abc');
      expect(value("UCASE('AbC')")).toBe('ABC');
    });

    it('pads, repeats and formats', () => {
      expect(value("LPAD('7', 3, '0')")).toBe('007');
      expect(value("RPAD('ab', 5, 'xy')")).toBe('abxyx');
      expect(value("LPAD('abcdef', 3, '*')")).toBe('abc');
      expect(value("REPEAT('ab', 3)")).toBe('ababab');
      expect(value("CONCAT('[', SPACE(2), ']')")).toBe('[  ]');
      expect(value('FORMAT(12332.123456, 4)')).toBe('12,332.1235');
      expect(value('FORMAT(1234567.891, 0)')).toBe('1,234,568');
      expect(value('FORMAT(-0.4, 0)')).toBe('0');
    });

    it('computes SOUNDEX and SOUNDS LIKE', () => {
      expect(value("SOUNDEX('Hello')")).toBe('H400');
      expect(value("SOUNDEX('Robert')")).toBe('R163');
      expect(value("SOUNDEX('Quadratically')")).toBe('Q36324');
      expect(value("'Robert' SOUNDS LIKE 'Rupert'")).toBe(1);
      expect(value("'Robert' SOUNDS LIKE 'Alice'")).toBe(0);
      expect(value("NULL SOUNDS LIKE 'Alice'")).toBeNull();
    });

    it('propagates NULL', () => {
      for (const sql of ['LEFT(NULL, 2)', "LPAD(NULL, 3, 'x')", 'CHAR_LENGTH(NULL)', "LOCATE('a', NULL)", 'ASCII(NULL)']) {
        expect(value(sql), sql).toBeNull();
      }
    });
  });

  describe('math and misc functions', () => {
    it('uses natural logarithm for LOG', () => {
      expect(value('LOG(1)')).toBe(0);
      expect(Number(value('LOG(EXP(2))'))).toBeCloseTo(2, 10);
      expect(value('LOG(2, 8)')).toBeCloseTo(3, 10);
      expect(value('LOG2(8)')).toBe(3);
      expect(value('LN(1)')).toBe(0);
      expect(value('LOG(0)')).toBeNull();
      expect(value('LOG(-1)')).toBeNull();
    });

    it('supports POW, CEILING, TRUNCATE and MOD', () => {
      expect(value('POW(2, 10)')).toBe(1024);
      expect(value('CEILING(1.2)')).toBe(2);
      expect(value('TRUNCATE(1.999, 1)')).toBe(1.9);
      expect(value('TRUNCATE(-1.999, 1)')).toBe(-1.9);
      expect(value('TRUNCATE(1234, -2)')).toBe(1200);
      expect(value('MOD(10, 3)')).toBe(1);
      expect(value('MOD(10, 0)')).toBeNull();
    });

    it('supports seeded RAND deterministically', () => {
      const a = Number(value('RAND(3)'));
      expect(a).toBe(Number(value('RAND(3)')));
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
      const free = Number(value('RAND()'));
      expect(free).toBeGreaterThanOrEqual(0);
      expect(free).toBeLessThan(1);
    });

    it('converts number bases', () => {
      expect(value('BIN(12)')).toBe('1100');
      expect(value('OCT(12)')).toBe('14');
      expect(value("CONV('ff', 16, 10)")).toBe('255');
      expect(value('CONV(10, 10, 2)')).toBe('1010');
      expect(value("CONV('a', 16, 2)")).toBe('1010');
      expect(value('CONV(5, 10, 40)')).toBeNull();
    });

    it('computes hashes, UUIDs and network addresses', () => {
      expect(value("MD5('')")).toBe('d41d8cd98f00b204e9800998ecf8427e');
      expect(value("MD5('abc')")).toBe('900150983cd24fb0d6963f7d28e17f72');
      expect(value("MD5('The quick brown fox jumps over the lazy dog')")).toBe('9e107d9d372bb6826bd81d3542a419d6');
      expect(value("CRC32('MySQL')")).toBe(3259397556);
      expect(String(value('UUID()'))).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(value('UUID() = UUID()')).toBe(0);
      expect(value("INET_ATON('10.0.5.9')")).toBe(167773449);
      expect(value("INET_ATON('127.1')")).toBe(2130706433);
      expect(value("INET_ATON('not an ip')")).toBeNull();
      expect(value('INET_NTOA(167773449)')).toBe('10.0.5.9');
      expect(value('INET_NTOA(-1)')).toBeNull();
    });

    it('keeps NVL and ISNULL working', () => {
      expect(value("NVL(NULL, 'x')")).toBe('x');
      expect(value('ISNULL(NULL)')).toBe(1);
      expect(value('ISNULL(1)')).toBe(0);
    });
  });

  describe('date and time functions', () => {
    it('names months and weekdays', () => {
      expect(value("MONTHNAME('2024-03-15')")).toBe('March');
      expect(value("DAYNAME('2024-03-15')")).toBe('Friday');
      expect(value("LAST_DAY('2024-02-10')")).toBe('2024-02-29');
      expect(value("LAST_DAY('2023-02-10')")).toBe('2023-02-28');
      expect(value("MAKEDATE(2024, 60)")).toBe('2024-02-29');
      expect(value('MAKETIME(12, 15, 30)')).toBe('12:15:30');
      expect(value('MAKETIME(12, 75, 30)')).toBeNull();
    });

    it('converts between days, seconds and times', () => {
      expect(value("TO_DAYS('2007-10-07')")).toBe(733321);
      expect(value('FROM_DAYS(733321)')).toBe('2007-10-07');
      expect(value("TIME_TO_SEC('22:23:00')")).toBe(80580);
      expect(value('SEC_TO_TIME(2378)')).toBe('00:39:38');
      expect(value("ADDTIME('01:00:00', '02:30:00')")).toBe('03:30:00');
      expect(value("ADDTIME('2024-01-01 23:00:00', '02:00:00')")).toBe('2024-01-02 01:00:00');
      expect(value("SUBTIME('03:30:00', '01:00:00')")).toBe('02:30:00');
    });

    it('formats TIMEDIFF like MySQL', () => {
      expect(value("TIMEDIFF('2024-01-01 02:30:00', '2024-01-01 01:00:00')")).toBe('01:30:00');
      expect(value("TIMEDIFF('2024-01-01 01:00:00', '2024-01-01 02:30:00')")).toBe('-01:30:00');
      expect(value("TIMEDIFF('12:00:00', '10:30:00')")).toBe('01:30:00');
      expect(value("TIMEDIFF('2024-01-01 12:00:00', '10:30:00')")).toBeNull();
    });

    it('supports TIMESTAMPDIFF across calendar units', () => {
      expect(value("TIMESTAMPDIFF(DAY, '2024-01-01', '2024-03-01')")).toBe(60);
      expect(value("TIMESTAMPDIFF(MONTH, '2024-01-31', '2024-02-29')")).toBe(0);
      expect(value("TIMESTAMPDIFF(MONTH, '2024-01-15', '2024-03-15')")).toBe(2);
      expect(value("TIMESTAMPDIFF(YEAR, '2000-06-01', '2024-05-31')")).toBe(23);
      expect(value("TIMESTAMPDIFF(QUARTER, '2024-01-01', '2024-12-31')")).toBe(3);
      expect(value("TIMESTAMPDIFF(WEEK, '2024-01-01', '2024-01-30')")).toBe(4);
      expect(value("TIMESTAMPDIFF(HOUR, '2024-01-01 00:00:00', '2024-01-02 06:30:00')")).toBe(30);
      expect(value("TIMESTAMPDIFF(MINUTE, '2024-01-01 00:00:00', '2024-01-01 01:30:00')")).toBe(90);
      expect(value("TIMESTAMPDIFF(SECOND, '2024-01-01 00:00:00', '2024-01-01 00:01:30')")).toBe(90);
      expect(value("TIMESTAMPDIFF(DAY, '2024-03-01', '2024-01-01')")).toBe(-60);
      expect(value("TIMESTAMPDIFF(DAY, NULL, '2024-01-01')")).toBeNull();
    });

    it('supports TIMESTAMPADD with MySQL argument order', () => {
      expect(value("TIMESTAMPADD(DAY, 5, '2024-01-01')")).toBe('2024-01-06');
      expect(value("TIMESTAMPADD(HOUR, 5, '2024-01-01 10:00:00')")).toBe('2024-01-01 15:00:00');
      expect(value("TIMESTAMPADD(MONTH, 1, '2024-01-31')")).toBe('2024-02-29');
      expect(value("TIMESTAMPADD(WEEK, 2, '2024-01-01')")).toBe('2024-01-15');
      expect(value("TIMESTAMPADD(QUARTER, 1, '2024-01-01')")).toBe('2024-04-01');
    });

    it('keeps UTC and CURRENT_* spellings working', () => {
      expect(String(value('UTC_DATE()'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(String(value('UTC_TIME()'))).toMatch(/^\d{2}:\d{2}:\d{2}$/);
      expect(String(value('CURRENT_TIMESTAMP()'))).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      expect(String(value('CURRENT_DATE()'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(String(value('NOW(3)'))).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    });

    it('still fails loudly on unsupported DATE_FORMAT and STR_TO_DATE specifiers', () => {
      expect(executor.execute("SELECT DATE_FORMAT('2024-01-01', '%V') AS v").error).toBeDefined();
      expect(executor.execute("SELECT DATE_FORMAT('2024-01-01', '%X') AS v").error).toBeDefined();
      expect(executor.execute("SELECT STR_TO_DATE('March 5 2024', '%M %e %Y') AS v").error).toBeDefined();
    });
  });

  describe('integer results used as text', () => {
    it('does not leak SQLite REAL formatting into CONCAT, GROUP_CONCAT, CONCAT_WS and CAST AS CHAR', () => {
      expect(value("CONCAT('Y', YEAR('2024-05-01'), '-', DAY('2024-05-09'))")).toBe('Y2024-9');
      expect(value("CONCAT_WS('/', MONTH('2024-05-01'), CHAR_LENGTH('abc'))")).toBe('5/3');
      expect(value("CAST(YEAR('2024-05-01') AS CHAR)")).toBe('2024');
      expect(value("CONCAT('n=', DATEDIFF('2024-01-10', '2024-01-01'))")).toBe('n=9');
      expect(value("CONCAT('d=', TIMESTAMPDIFF(DAY, '2024-01-01', '2024-01-11'))")).toBe('d=10');
      executor.execute('CREATE TABLE ds (d DATE)');
      executor.execute("INSERT INTO ds VALUES ('2024-01-05'), ('2024-02-06')");
      expect(executor.execute('SELECT GROUP_CONCAT(DAY(d) ORDER BY d) AS v FROM ds').rows[0]?.v).toBe('5,6');
    });
  });

  describe('variadic helpers', () => {
    it('propagates NULL in GREATEST and LEAST', () => {
      expect(value('GREATEST(1, 5, 3)')).toBe(5);
      expect(value('LEAST(4, 2, 9)')).toBe(2);
      expect(value('GREATEST(1, NULL, 3)')).toBeNull();
      expect(value('LEAST(NULL, 2)')).toBeNull();
      expect(value("GREATEST('a', 'c', 'b')")).toBe('c');
    });

    it('implements FIELD and ELT', () => {
      expect(value("FIELD('b', 'a', 'b', 'c')")).toBe(2);
      expect(value("FIELD('z', 'a', 'b', 'c')")).toBe(0);
      expect(value("FIELD(NULL, 'a', 'b')")).toBe(0);
      expect(value("ELT(2, 'a', 'b', 'c')")).toBe('b');
      expect(value("ELT(0, 'a', 'b')")).toBeNull();
      expect(value("ELT(9, 'a', 'b')")).toBeNull();
    });
  });

  describe('JSON helpers', () => {
    it('unquotes and measures JSON', () => {
      expect(value(`JSON_UNQUOTE('"hello"')`)).toBe('hello');
      expect(value("JSON_UNQUOTE('plain')")).toBe('plain');
      expect(value(`JSON_LENGTH('[1, 2, 3]')`)).toBe(3);
      expect(value(`JSON_LENGTH('{"a": 1, "b": 2}')`)).toBe(2);
      expect(value(`JSON_LENGTH('{"a": [1, 2]}', '$.a')`)).toBe(2);
      expect(value(`JSON_LENGTH('"x"')`)).toBe(1);
      expect(value(`JSON_LENGTH('{"a": 1}', '$.missing')`)).toBeNull();
    });

    it('lists keys and tests containment', () => {
      expect(value(`JSON_KEYS('{"a": 1, "b": 2}')`)).toBe('["a", "b"]');
      expect(value(`JSON_KEYS('{"a": {"x": 1}}', '$.a')`)).toBe('["x"]');
      expect(value(`JSON_KEYS('[1, 2]')`)).toBeNull();
      expect(value(`JSON_CONTAINS('{"a": 1, "b": 2}', '{"a": 1}')`)).toBe(1);
      expect(value(`JSON_CONTAINS('{"a": 1}', '{"a": 2}')`)).toBe(0);
      expect(value(`JSON_CONTAINS('[1, 2, 3]', '2')`)).toBe(1);
      expect(value(`JSON_CONTAINS('[1, 2, 3]', '[1, 3]')`)).toBe(1);
      expect(value(`JSON_CONTAINS('{"a": [1, 2]}', '2', '$.a')`)).toBe(1);
      expect(value(`JSON_CONTAINS_PATH('{"a": {"b": 1}}', 'one', '$.a.b')`)).toBe(1);
      expect(value(`JSON_CONTAINS_PATH('{"a": 1}', 'one', '$.zzz')`)).toBe(0);
      expect(value(`JSON_CONTAINS_PATH('{"a": 1}', 'all', '$.a', '$.zzz')`)).toBe(0);
    });

    it('rejects invalid JSON loudly', () => {
      expect(executor.execute("SELECT JSON_LENGTH('{oops') AS v").error).toMatch(/Invalid JSON/);
    });
  });
});
