# MySQL Compatibility Layer — Known Limitations

QueryCraft does not run a MySQL server. SQL entered by the user executes
against `sql.js` (SQLite compiled to WASM), and the files under
`src/shared/engine/sql/` translate MySQL syntax into SQLite syntax and
emulate MySQL's admin/introspection commands (`SHOW ...`, `DESCRIBE`, etc.)
against SQLite's own catalog and this engine's own in-memory state
(`SqlExecutor` in `src/shared/engine/sql/index.ts`).

This document is the honest list of where that emulation **cannot** fully
match real MySQL, why, and — where relevant — what a future fix would look
like. It exists so these gaps don't need re-discovering. Anything not listed
here that behaves differently from real MySQL is a bug, not a known
limitation — please fix it or add it to this list.

Pipeline order (`SqlExecutor.execute()`, `src/shared/engine/sql/index.ts`):

1. PL/SQL block handling
2. `handleDatabaseCommand()` in `commands/` (DCL, database lifecycle, SHOW/DESCRIBE, routines)
3. Prepared statements (`commands/prepared-statements.ts`)
4. Privilege check
5. `validateMySqlBeforeTranslation()` on code with comments stripped and string literals masked
6. `ALTER TABLE` compatibility (`commands/alter-table/`), using savepoints
7. View-targeting DML rewrites
8. `translateMySQL()` (`translation/`)
9. Stored-function substitution (code-segment aware; errors surface)
10. Execute on the active database, including follow-up DDL such as inline `CREATE INDEX`
11. Post-error MySQL hints, then `sqlErrorEngine`

SQLite in this build is **3.54.0** (`sql.js@1.15.1`). Backtick identifiers, `IF()`, `CONCAT_WS()`, and `GROUP_CONCAT(... ORDER BY ...)` are native. `CONCAT()` is still rewritten to `||` because SQLite's `concat()` skips NULLs. JavaScript UDFs registered on every database (the modular library in `translation/functions/`, see §H) implement `NOW()`, `DATE_FORMAT()`, `STR_TO_DATE()`, `DATABASE()`, `USER()`, `ROW_COUNT()`, and about 90 other scalar functions. `DEFAULT NOW()` / `CURDATE()` / `CURTIME()` / `CURRENT_TIMESTAMP` are still rewritten in DDL (code segments only, never string literals) because SQLite defaults cannot call those UDFs.

---

## A. Explicitly rejected constructs

These are real MySQL syntax with no SQLite equivalent. Rather than silently
mishandling them, the engine detects them up front and returns a clear error
naming the construct and why it's unsupported. The canonical list is
`UNSUPPORTED_MYSQL_PATTERNS` in `src/shared/engine/sql/translation/mysql-validator.ts`
(plus `mysqlCompatibilityFallback()` for patterns detected only after a raw
SQLite error). As of this writing that covers:

- Server/instance-level commands: `LOAD DATA/XML INFILE`, `HANDLER`, `XA ...`,
  `CHANGE MASTER/REPLICATION SOURCE`, `RESET SLAVE/REPLICA`, `FLUSH TABLES
  WITH READ LOCK`, `UNLOCK TABLES`, `BINLOG`, `INSTALL/UNINSTALL PLUGIN`,
  `SHUTDOWN`, `CLONE INSTANCE`
- Storage/schema features SQLite has no concept of: `PARTITION BY`,
  `TABLESPACE`, `FULLTEXT`/`SPATIAL` indexes, `MATCH ... AGAINST`
- Query features: `WITH ROLLUP`, `JSON_TABLE(...)`,
  `PROCEDURE ANALYSE(...)`, `REGEXP`/`RLIKE` (see §F for why this one is
  actually fixable)
- DDL/DML forms: `CREATE TABLE ... LIKE`, `SELECT ... INTO OUTFILE/DUMPFILE`,
  `SELECT ... INTO @variable`, `UPDATE/DELETE ... LIMIT`
- Invalid MySQL syntax that SQLite would silently accept: negative `LIMIT` /
  `OFFSET` (`LIMIT -1` means "unlimited" in SQLite but is a syntax error in
  MySQL). These return a syntax error instead of running.

These raise an error naming the exact unsupported feature rather than
producing wrong output — this is the correct behavior and needs no fix.

`UPDATE/DELETE ... LIMIT` detection is end-anchored (`LIMIT n` must be the
statement's trailing clause) specifically so a correlated subquery with its
own `LIMIT` — e.g. `UPDATE t SET x = (SELECT y FROM z LIMIT 1)`, which real
MySQL supports fine — isn't false-flagged.

---

## B. Semantic divergences (not fixable within a SQLite-backed architecture)

These are cases where SQLite's own execution semantics differ from MySQL's
and there is no reasonable way to paper over the difference without a real
MySQL engine underneath. Documented rather than "fixed."

- **`ENUM`/`SET` matching is case-sensitive.** The generated `CHECK`
  constraints (see §G) compare members exactly, whereas MySQL's default
  collation matches case-insensitively and stores the declared spelling. A
  value that differs only by case is rejected here instead of normalised.
  Numeric (index-based) `ENUM`/`SET` inserts are not supported.
- **Integer ranges are not enforced.** `TINYINT`, `INT`, ... accept any
  integer SQLite can store; only `UNSIGNED` (non-negative) is enforced.
- **`CAST(x AS SIGNED)` truncates numeric (non-text) operands** where MySQL
  rounds (`CAST(42.9 AS SIGNED)` is `42` here, `43` in MySQL). Text operands
  such as `'42.9'` truncate in both.
- **Numeric UDF results are REAL in SQLite.** `sql.js` always returns
  JavaScript numbers as floating point. Whole-number functions (`YEAR`,
  `DAY`, `CHAR_LENGTH`, ...) are cast back to integers wherever they feed
  `CONCAT`, `CONCAT_WS`, `GROUP_CONCAT` or `CAST(... AS CHAR)`, but
  `typeof(YEAR(d))` still reports `real`.
- **Integer division and numeric edge cases** can differ between MySQL and
  SQLite's type-affinity model in corner cases (e.g. implicit
  float-vs-integer coercion rules).
- **String comparison / `LIKE` case-sensitivity** follows SQLite's rules
  (ASCII-only case-insensitivity for `LIKE`, case-sensitive `=` on TEXT by
  default) rather than MySQL's default collation (`utf8mb4_general_ci` /
  `_0900_ai_ci`), which is case- and (partially) accent-insensitive for both
  `=` and `LIKE`.
- **`DATE`/`DATETIME`/`TIMESTAMP` are stored as `TEXT`.** There is no
  type-level validation of date values, and MySQL's automatic
  `TIMESTAMP`-column update-on-row-change behavior isn't replicated.
- **No `DELIMITER` statement support** — this is intentional, not a gap.
  `DELIMITER` is a MySQL *CLI client* convenience for typing multi-statement
  routine bodies interactively; it isn't server syntax, and the app drives
  SQL programmatically (whole statements arrive pre-split), so there's
  nothing for it to do here.
- **`ANY`/`ALL` empty sets.** Comparisons are rewritten with `EXISTS` /
  `NOT EXISTS` guards so `= ALL` and `> ALL` on an empty subquery are TRUE
  and `> ANY` on an empty subquery is FALSE. NULL rows in the subquery are
  approximated with extra `IS NULL` probes; correlated subqueries that the
  rewriter cannot analyze are left for SQLite to reject.
- **`JSON_EXTRACT()` needs no translation — it already works natively**
  (`sql.js` is built with the JSON1 extension) — but its return-value
  quoting differs subtly from MySQL: `JSON_EXTRACT('{"a":"hi"}', '$.a')`
  returns the SQL text value `hi` (type `TEXT`) in SQLite, whereas real
  MySQL returns the *JSON* value `"hi"` (still quoted, type `JSON`) unless
  you also apply `JSON_UNQUOTE()`. Anyone comparing a `JSON_EXTRACT()`
  result to a quoted string literal will see different behavior than real
  MySQL.
- **`SHOW OPEN TABLES`'s `In_use`/`Name_locked` columns are always `0`** —
  there's no real lock manager to report on, so this isn't "fake data" so
  much as "the only truthful value in an architecture with no table
  locking."

---

## C. Simulated / approximate output for admin & introspection commands

For a *learning* tool, the worst failure mode isn't an error — it's
plausible-looking fake data with no signal that it's fake. Where MySQL's own
result schema has room for it, these commands now include an explicit
disclosure. Where the schema is rigid (MySQL clients/scripts expect an exact
column shape), the disclosure is an extra row instead of an extra column, or
the values themselves are already self-describing.

| Command | Where | Status |
|---|---|---|
| `SHOW VARIABLES` | `translation/admin-commands.ts` | Fixed row set plus a `querycraft_emulation_notice` row. |
| `SHOW STATUS` | `translation/admin-commands.ts` | `Uptime` plus a `querycraft_emulation_notice` row. |
| `SHOW [FULL] PROCESSLIST` | `translation/admin-commands.ts` | Single synthetic row. `State` says no real process list is tracked. |
| `SHOW ENGINES` | `translation/admin-commands.ts` | `Comment` says `SQLite WASM backend (MySQL-compatible mode)`. |
| `SHOW GRANTS` | `commands/user-dcl-commands.ts` | Real in-memory grant state. |
| `SHOW CHARACTER SET` / `SHOW COLLATION` | `commands/schema-show-commands.ts` | Three real charsets (`utf8mb4`, `utf8`, `latin1`), not MySQL's full list. |
| `SHOW PLUGINS` | `commands/schema-introspection-commands.ts` | One `querycraft_emulator` row. |
| `OPTIMIZE`/`CHECK`/`REPAIR TABLE` | `translation/admin-commands.ts` | Simulated OK when the table exists; missing tables error. |

---

## D. Partial function support: `DATE_FORMAT()` / `STR_TO_DATE()`

Both are JavaScript UDFs in `translation/functions/date-format.ts`. Unsupported
specifiers throw inside the UDF, which sql.js reports as a statement error.
`%c` and `%e` are unpadded (`3`, `5`). `STR_TO_DATE` still accepts only
fixed-width specifiers and requires a year; variable-width specifiers throw.

**`DATE_FORMAT()` supported specifiers:** `%Y %y %m %c %d %e %H %h %I %i %s
%S %p %j %w %M %b %W %a %%`

**`DATE_FORMAT()` unsupported (left untranslated):** `%U %u %V %v %X %x`
(MySQL/ISO week-numbering variants — no direct SQLite equivalent without
reimplementing MySQL's several week-numbering modes).

**`STR_TO_DATE()` supported:** only **fixed-width** field specifiers —
`%Y` (4 chars), `%y %m %d %H %i %s` (2 chars each) — because the
implementation works by slicing the input string at fixed character offsets
computed from the literal format string at translate time. A year field is
required (`%Y` or `%y`); date-only or full datetime formats both work.

**`STR_TO_DATE()` unsupported:** any variable-width or name-based specifier
(`%c %e %M %b %W %a %p %j`, etc.) — these can't be positionally sliced, so
the call is left untranslated.

Both are covered by regression tests in
`tests/sql/executor/core/sql-executor-mysql-audit.test.ts` (the "Pass 6"
`describe` block), including one test per function asserting the
unsupported-specifier case fails loudly rather than returning silently wrong
data.

---

## E. Confirmed working natively (don't re-litigate these)

Verified directly against the `sql.js` build this project uses — no
translation layer needed:

- **Window functions** (`SUM(...) OVER (...)`, etc.) — SQLite's native
  window-function support is close enough to MySQL 8+ that these pass
  through untranslated and work correctly.
- **`WITH RECURSIVE`** — passes through untranslated; SQLite's recursive CTE
  support is standard-SQL-compatible with MySQL's.
- **`JSON_EXTRACT()`** and the rest of SQLite's JSON1 functions — present in
  this `sql.js` build (see the quoting caveat in §B).

---

## F. Ideas for future fixes (not yet done)

Things that are **not** fundamental SQLite limitations — just not
implemented yet:

- **`REGEXP`/`RLIKE`** is currently in the hard-rejected list
  (`UNSUPPORTED_MYSQL_PATTERNS`), but this is *not* a real SQLite
  limitation — `sql.js` supports registering a custom SQL function via
  `db.create_function('REGEXP', (pattern, value) => ...)`, confirmed working
  in this build. Registering a JS-`RegExp`-backed `REGEXP` function on every
  `SqlJsDatabase` at creation time (in `SqlExecutor`'s DB-init path) would
  let this be a real, correct feature instead of a rejection. Moderate
  effort, high value — likely the best next fix.
- **Integer range checks** (`TINYINT` -128..127, `INT`, ...) via the same
  generated `CHECK` mechanism as `UNSIGNED` (§G).
- **Case-insensitive `ENUM`/`SET` matching** to mirror MySQL's default collation.
- **`DATE_FORMAT` week specifiers** (`%U %u %V %v %X %x`) and `WEEK(d, mode)`.
- **Fuller `SHOW CHARACTER SET`/`SHOW COLLATION`/`SHOW PLUGINS` lists** — not
  misleading today, just thin. Could be expanded to a larger static table if
  it turns out to matter for any lesson content.
- **`MATCH ... AGAINST` full-text search** — SQLite has FTS5 as a virtual
  table module, but mapping `MATCH ... AGAINST` onto it would require
  restructuring the target table as (or alongside) an FTS5 virtual table at
  `CREATE TABLE` time. Substantial architectural change, not a quick fix.

---

## G. Strict MySQL constraints enforced through generated `CHECK`s

`translation/ddl-rewriter.ts` (via `translation/ddl-column-checks.ts`) adds an
inline column `CHECK` whenever it rewrites a column definition, so the rules
apply to `CREATE TABLE` and `ALTER TABLE ... ADD/MODIFY/CHANGE COLUMN` alike
and survive `DROP COLUMN` / `RENAME COLUMN` / table rebuilds (a renamed column
is also renamed inside its own `CHECK`). `DESCRIBE` still reports the plain
SQLite type (`TEXT`, `INTEGER`, `REAL`).

| Declaration | Enforced as | Error |
|---|---|---|
| `VARCHAR(n)`, `CHAR(n)`, `NVARCHAR(n)`, `NCHAR(n)` | `length(CAST(col AS TEXT)) <= n` | `Data too long for column 'col'` |
| `ENUM('a', 'b')` | `col IN ('a', 'b')` | `Data truncated for column 'col' ... ENUM members` |
| `SET('a', 'b')` | `__qc_valid_set(col, '["a","b"]')` (UDF; `''` is the empty set) | `Data truncated for column 'col' ... SET members` |
| `... UNSIGNED` on `TINYINT`/`SMALLINT`/`MEDIUMINT`/`INT`/`BIGINT`/`DECIMAL`/`NUMERIC`/`FLOAT`/`DOUBLE`/`REAL` | `col >= 0` | `Out of range value for column 'col'` |

`NULL` always passes (nullability is the job of `NOT NULL`). A bare `CHAR`
means `CHAR(1)`; `VARCHAR` without a length, a negative or non-integer length,
`VARCHAR(n > 65535)`, `CHAR(n > 255)`, empty `ENUM()`/`SET()`, and unquoted
members are rejected when the table is defined. Value violations report
`category: 'constraint'` and invalid definitions `category: 'syntax'`;
`sql-error-constraints.ts` rewrites SQLite's `CHECK constraint failed: ...`
text so the internal helper names never reach the user. `UNIQUE`, `NOT NULL`
and `FOREIGN KEY` failures are phrased like MySQL's (`Duplicate entry`,
`Column 'x' cannot be null`, `a foreign key constraint fails`).

`ALTER TABLE` operations and their behaviour:

- `ADD/MODIFY/CHANGE/DROP/RENAME COLUMN`, `ADD/DROP INDEX|KEY`,
  `RENAME INDEX|KEY a TO b`, `RENAME [TO|AS] t`, `ALTER COLUMN ... SET/DROP DEFAULT`.
- `ADD PRIMARY KEY` (fails with `Multiple primary key defined` if one exists),
  `DROP PRIMARY KEY` (the columns stay `NOT NULL`; fails if there is none).
- `ADD [CONSTRAINT n] UNIQUE [KEY] [name] (cols)` creates a named unique index
  (default name: the first column) so `DROP INDEX name` works; inline and
  table-level `UNIQUE` constraints can also be dropped with `DROP INDEX col`.
- `ADD [CONSTRAINT n] FOREIGN KEY` keeps its name and validates existing rows;
  `DROP FOREIGN KEY n`, `DROP CONSTRAINT n`, `DROP CHECK n` match explicit
  names or the names MySQL generates (`t_ibfk_1`, `t_chk_1`) and fail with
  `Can't DROP ...` when nothing matches.
- Table-option-only clauses (`ENGINE`, `AUTO_INCREMENT = n`, `[DEFAULT] CHARSET`,
  `COLLATE`, `COMMENT`, `ROW_FORMAT`, `CONVERT TO CHARACTER SET`, ...) are
  accepted; `AUTO_INCREMENT = n` moves the next id (never below the current max).
- `CREATE TABLE IF NOT EXISTS t (..., INDEX i (c))` is a no-op when `t` exists.
- `TRUNCATE TABLE` restarts `AUTO_INCREMENT` at 1.

---

## H. Supported syntax rewrites and function library

Rewrites are code-segment aware (string literals, comments and backtick
identifiers are never touched) and live in `translation/rewrite-*.ts`:

- `CAST(x AS type)`, `CONVERT(x, type)`, `CONVERT(x USING cs)`: `SIGNED` /
  `UNSIGNED` -> `INTEGER`, `CHAR(n)`, `DECIMAL(p,s)` (rounded), `FLOAT`/`DOUBLE`,
  `DATE`, `DATETIME`, `TIME`, `BINARY`, `JSON`. Result columns keep the MySQL text.
- `POSITION(a IN b)`, `SUBSTRING|SUBSTR(s FROM p [FOR n])`,
  `TRIM([BOTH|LEADING|TRAILING] [rem] FROM s)` (a multi-character `rem` follows
  MySQL, not SQLite's character-set trim), `CURRENT_TIMESTAMP()` /
  `CURRENT_DATE()` / `CURRENT_TIME()`.
- `expr +/- INTERVAL amount unit` (amount may be any expression or column),
  `DATE_ADD/DATE_SUB/ADDDATE/SUBDATE`, `TIMESTAMPADD(unit, n, dt)`,
  `TIMESTAMPDIFF(unit, a, b)`. Implemented by the `__qc_date_add` /
  `__qc_date_sub` / `__qc_timestampdiff` UDFs, so month ends clamp
  (`'2024-01-31' + INTERVAL 1 MONTH` is `2024-02-29`), date-only inputs with date
  units stay `DATE`, and compound units such as `HOUR_MINUTE` work.
- `FROM DUAL` -> a one-row derived table (a real table/view named `dual` wins;
  DUAL never needs a `SELECT` privilege).
- `IS [NOT] UNKNOWN`, `a XOR b` (three-valued, binds between `AND` and `OR`),
  `a SOUNDS LIKE b` (`SOUNDEX(a) = SOUNDEX(b)`), `GREATEST`/`LEAST` (NULL if any
  argument is NULL), `FIELD`, `ELT`.
- `SHOW ... WHERE cond` for `DATABASES`, `[FULL] TABLES`, `[FULL] COLUMNS|FIELDS`,
  `TABLE STATUS`, `TRIGGERS`, `VARIABLES`, `STATUS`, `CHARACTER SET`, `COLLATION`,
  `INDEX`, `OPEN TABLES` (`commands/show-filter.ts`: `= != <> < > <= >=`,
  `[NOT] LIKE`, `[NOT] IN (...)`, `IS [NOT] NULL`, `NOT`, `AND`, `OR`, parentheses;
  unknown columns are an error).

`translation/functions/` (all fixed-arity UDFs, because `sql.js` binds the SQLite
arity to `fn.length`):

| Module | Functions |
|---|---|
| `date-functions.ts` | `NOW SYSDATE LOCALTIME LOCALTIMESTAMP UTC_TIMESTAMP UTC_DATE UTC_TIME CURDATE CURTIME` (optional precision accepted, whole seconds only), `YEAR MONTH DAY DAYOFMONTH HOUR MINUTE SECOND QUARTER WEEK DAYOFWEEK DAYOFYEAR WEEKDAY DATEDIFF UNIX_TIMESTAMP FROM_UNIXTIME DATE_FORMAT STR_TO_DATE` |
| `calendar-functions.ts` | `MONTHNAME DAYNAME LAST_DAY MAKEDATE MAKETIME TO_DAYS FROM_DAYS TIME_TO_SEC SEC_TO_TIME ADDTIME SUBTIME TIMEDIFF` (MySQL `[-]HH:MM:SS`), `__qc_timestampdiff` |
| `date-arithmetic.ts` | `__qc_date_add`, `__qc_date_sub` |
| `string-functions.ts` | `CHAR_LENGTH CHARACTER_LENGTH BIT_LENGTH LEFT RIGHT MID SUBSTRING_INDEX LOCATE REPEAT SPACE LPAD RPAD FIND_IN_SET LCASE UCASE STRCMP ASCII ORD FORMAT SOUNDEX` (MySQL flavour, not truncated to 4 characters), `__qc_valid_set`, `__qc_trim` |
| `math-misc-functions.ts` | `POW CEILING LN LOG` (natural log; `LOG(b, x)` too) `LOG2 TRUNCATE MOD RAND` (`RAND(seed)` is deterministic) `BIN OCT CONV CRC32 MD5 UUID INET_ATON INET_NTOA NVL ISNULL` |
| `json-functions.ts` | `JSON_UNQUOTE JSON_LENGTH JSON_KEYS JSON_CONTAINS JSON_CONTAINS_PATH` (paths `$`, `.key`, `."key"`, `[n]`; invalid JSON raises an error) |
| `index.ts` | `DATABASE SCHEMA USER CURRENT_USER VERSION ROW_COUNT` hooks and `registerMySqlFunctions()` |

String functions that depend on collation (`LOCATE`, `FIND_IN_SET`, `STRCMP`)
compare case-insensitively like MySQL's default collation; `=` does not (§B).
