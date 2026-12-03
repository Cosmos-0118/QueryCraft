'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/shared/lib/cn';
import {
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Database,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sigma,
  Terminal,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';

/* ──────────────────── Types ──────────────────── */

interface CommandEntry {
  command: string;
  description: string;
  example: string;
}

interface Section {
  id: string;
  title: string;
  shortTitle: string;
  icon: ReactNode;
  commands: CommandEntry[];
}

type IndexedCommand = {
  section: Section;
  command: CommandEntry;
};

type SearchHit = IndexedCommand & {
  score: number;
};

/* ──────────────────── Data ──────────────────── */

const SECTIONS: Section[] = [
  {
    id: 'ddl',
    title: 'Data Definition Language (DDL)',
    shortTitle: 'DDL',
    icon: <Database size={15} />,
    commands: [
      { command: 'CREATE DATABASE', description: 'Creates a new database.', example: 'CREATE DATABASE school;' },
      { command: 'CREATE DATABASE IF NOT EXISTS', description: 'Creates a database only if it does not already exist.', example: 'CREATE DATABASE IF NOT EXISTS analytics;' },
      { command: 'DROP DATABASE', description: 'Deletes an entire database and all its tables.', example: 'DROP DATABASE school;' },
      { command: 'DROP DATABASE IF EXISTS', description: 'Drops a database only if it exists.', example: 'DROP DATABASE IF EXISTS analytics;' },
      { command: 'USE', description: 'Switches the active database for subsequent commands.', example: 'USE school;' },
      {
        command: 'CREATE TABLE',
        description: 'Creates a new table with defined columns and data types.',
        example: `CREATE TABLE students (\n  id INT PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n  age INT,\n  gpa DECIMAL(3,2)\n);`,
      },
      { command: 'ALTER TABLE — ADD', description: 'Adds a new column to an existing table.', example: 'ALTER TABLE students ADD email VARCHAR(255);' },
      { command: 'ALTER TABLE — MODIFY', description: 'Changes the data type or constraints of an existing column.', example: 'ALTER TABLE students MODIFY name VARCHAR(200) NOT NULL;' },
      { command: 'ALTER TABLE — DROP COLUMN', description: 'Removes a column from a table.', example: 'ALTER TABLE students DROP COLUMN age;' },
      { command: 'DROP TABLE', description: 'Deletes a table and all its data permanently.', example: 'DROP TABLE students;' },
      { command: 'DROP TABLE IF EXISTS', description: 'Drops a table only if it exists.', example: 'DROP TABLE IF EXISTS students_archive;' },
      { command: 'TRUNCATE TABLE', description: 'Removes all rows from a table but keeps the table structure.', example: 'TRUNCATE TABLE students;' },
      { command: 'RENAME TABLE', description: 'Renames an existing table.', example: 'ALTER TABLE students RENAME TO learners;' },
      { command: 'CREATE INDEX', description: 'Creates an index to speed up lookups.', example: 'CREATE INDEX idx_students_name ON students(name);' },
      { command: 'CREATE UNIQUE INDEX', description: 'Creates an index that enforces uniqueness.', example: 'CREATE UNIQUE INDEX idx_students_email ON students(email);' },
      { command: 'DROP INDEX', description: 'Removes an index from a table.', example: 'DROP INDEX idx_students_name;' },
    ],
  },
  {
    id: 'constraints',
    title: 'Constraints',
    shortTitle: 'Constraints',
    icon: <Shield size={15} />,
    commands: [
      {
        command: 'PRIMARY KEY',
        description: 'Uniquely identifies each row. Cannot be NULL or duplicate.',
        example: `CREATE TABLE courses (\n  id INT PRIMARY KEY,\n  title VARCHAR(100)\n);`,
      },
      {
        command: 'FOREIGN KEY',
        description: 'Links a column to the primary key of another table.',
        example: `CREATE TABLE enrollments (\n  student_id INT,\n  course_id INT,\n  FOREIGN KEY (student_id) REFERENCES students(id),\n  FOREIGN KEY (course_id) REFERENCES courses(id)\n);`,
      },
      { command: 'NOT NULL', description: 'Ensures a column cannot contain NULL values.', example: 'name VARCHAR(100) NOT NULL' },
      { command: 'UNIQUE', description: 'Ensures all values in a column are distinct.', example: 'email VARCHAR(255) UNIQUE' },
      { command: 'CHECK', description: 'Ensures column values satisfy a given condition.', example: 'age INT CHECK (age >= 18)' },
      { command: 'DEFAULT', description: 'Sets a default value when no value is provided.', example: "status VARCHAR(20) DEFAULT 'active'" },
      { command: 'AUTO_INCREMENT', description: 'Automatically generates a unique incrementing number for new rows.', example: 'id INT PRIMARY KEY AUTO_INCREMENT' },
    ],
  },
  {
    id: 'dml',
    title: 'Data Manipulation Language (DML)',
    shortTitle: 'DML',
    icon: <Terminal size={15} />,
    commands: [
      {
        command: 'INSERT INTO',
        description: 'Adds a new row to a table.',
        example: `INSERT INTO students (id, name, age, gpa)\nVALUES (1, 'Alice', 21, 3.80);`,
      },
      {
        command: 'INSERT — Multiple Rows',
        description: 'Inserts several rows in a single statement.',
        example: `INSERT INTO students (id, name, age, gpa) VALUES\n  (2, 'Bob', 22, 3.50),\n  (3, 'Carol', 20, 3.90);`,
      },
      {
        command: 'UPDATE',
        description: 'Modifies existing rows that match a condition.',
        example: `UPDATE students\nSET gpa = 3.95\nWHERE name = 'Alice';`,
      },
      { command: 'DELETE', description: 'Removes rows that match a condition.', example: `DELETE FROM students\nWHERE gpa < 2.0;` },
    ],
  },
  {
    id: 'queries',
    title: 'SELECT Queries',
    shortTitle: 'SELECT',
    icon: <Search size={15} />,
    commands: [
      { command: 'SELECT', description: 'Retrieves specific columns from a table.', example: 'SELECT name, gpa FROM students;' },
      { command: 'SELECT *', description: 'Retrieves all columns from a table.', example: 'SELECT * FROM students;' },
      { command: 'SELECT DISTINCT', description: 'Returns only unique values, removing duplicates.', example: 'SELECT DISTINCT department FROM professors;' },
      { command: 'WHERE', description: 'Filters rows based on a condition.', example: `SELECT * FROM students\nWHERE age > 20;` },
      { command: 'AND / OR / NOT', description: 'Combines multiple conditions in a WHERE clause.', example: `SELECT * FROM students\nWHERE gpa > 3.5 AND age < 25;` },
      { command: 'IN', description: 'Matches any value in a list.', example: `SELECT * FROM students\nWHERE department IN ('CS', 'Math', 'Physics');` },
      { command: 'BETWEEN', description: 'Matches values within a range (inclusive).', example: `SELECT * FROM students\nWHERE gpa BETWEEN 3.0 AND 4.0;` },
      { command: 'LIKE', description: 'Pattern matching with % (any chars) and _ (single char).', example: `SELECT * FROM students\nWHERE name LIKE 'A%';` },
      { command: 'IS NULL / IS NOT NULL', description: 'Checks for NULL (missing) values.', example: `SELECT * FROM students\nWHERE email IS NULL;` },
      { command: 'ORDER BY', description: 'Sorts results in ascending (ASC) or descending (DESC) order.', example: `SELECT * FROM students\nORDER BY gpa DESC;` },
      { command: 'LIMIT', description: 'Restricts the number of rows returned.', example: `SELECT * FROM students\nORDER BY gpa DESC\nLIMIT 5;` },
      { command: 'AS (Alias)', description: 'Gives a temporary name to a column or table.', example: `SELECT name AS student_name, gpa AS score\nFROM students;` },
    ],
  },
  {
    id: 'aggregates',
    title: 'Aggregate Functions & Grouping',
    shortTitle: 'Aggregates',
    icon: <Sigma size={15} />,
    commands: [
      { command: 'COUNT', description: 'Returns the number of rows.', example: 'SELECT COUNT(*) FROM students;' },
      { command: 'SUM', description: 'Returns the total of a numeric column.', example: 'SELECT SUM(credits) FROM courses;' },
      { command: 'AVG', description: 'Returns the average of a numeric column.', example: 'SELECT AVG(gpa) FROM students;' },
      { command: 'MIN / MAX', description: 'Returns the smallest or largest value.', example: 'SELECT MIN(gpa), MAX(gpa) FROM students;' },
      {
        command: 'GROUP BY',
        description: 'Groups rows sharing a value, often used with aggregate functions.',
        example: `SELECT department, AVG(gpa) AS avg_gpa\nFROM students\nGROUP BY department;`,
      },
      {
        command: 'HAVING',
        description: 'Filters groups after GROUP BY (like WHERE but for aggregates).',
        example: `SELECT department, COUNT(*) AS total\nFROM students\nGROUP BY department\nHAVING COUNT(*) > 10;`,
      },
    ],
  },
  {
    id: 'joins',
    title: 'Joins',
    shortTitle: 'Joins',
    icon: <Database size={15} />,
    commands: [
      {
        command: 'INNER JOIN',
        description: 'Returns only rows with matching values in both tables.',
        example: `SELECT s.name, c.title\nFROM students s\nINNER JOIN enrollments e ON s.id = e.student_id\nINNER JOIN courses c ON e.course_id = c.id;`,
      },
      {
        command: 'LEFT JOIN',
        description: 'Returns all rows from the left table and matching rows from the right.',
        example: `SELECT s.name, e.course_id\nFROM students s\nLEFT JOIN enrollments e ON s.id = e.student_id;`,
      },
      {
        command: 'RIGHT JOIN',
        description: 'Returns all rows from the right table and matching rows from the left.',
        example: `SELECT e.course_id, s.name\nFROM enrollments e\nRIGHT JOIN students s ON e.student_id = s.id;`,
      },
      {
        command: 'FULL OUTER JOIN',
        description: 'Returns all rows from both tables, with NULLs where there is no match.',
        example: `SELECT s.name, c.title\nFROM students s\nFULL OUTER JOIN enrollments e ON s.id = e.student_id;`,
      },
      {
        command: 'CROSS JOIN',
        description: 'Returns the cartesian product — every combination of rows.',
        example: `SELECT s.name, c.title\nFROM students s\nCROSS JOIN courses c;`,
      },
      {
        command: 'SELF JOIN',
        description: 'Joins a table with itself using aliases.',
        example: `SELECT a.name AS employee, b.name AS manager\nFROM employees a\nJOIN employees b ON a.manager_id = b.id;`,
      },
      {
        command: 'NATURAL JOIN',
        description: 'Automatically joins on columns with the same name in both tables.',
        example: `SELECT * FROM students\nNATURAL JOIN departments;`,
      },
    ],
  },
  {
    id: 'subqueries',
    title: 'Subqueries & Views',
    shortTitle: 'Subqueries',
    icon: <Terminal size={15} />,
    commands: [
      {
        command: 'Subquery in WHERE',
        description: 'Uses the result of an inner query as a filter.',
        example: `SELECT name FROM students\nWHERE gpa > (SELECT AVG(gpa) FROM students);`,
      },
      {
        command: 'Subquery with IN',
        description: 'Filters based on a list returned by a subquery.',
        example: `SELECT name FROM students\nWHERE id IN (\n  SELECT student_id FROM enrollments\n  WHERE course_id = 101\n);`,
      },
      {
        command: 'EXISTS',
        description: 'Returns TRUE if the subquery returns any rows.',
        example: `SELECT name FROM students s\nWHERE EXISTS (\n  SELECT 1 FROM enrollments e\n  WHERE e.student_id = s.id\n);`,
      },
      {
        command: 'CREATE VIEW',
        description: 'Creates a virtual table based on a SELECT query.',
        example: `CREATE VIEW honor_roll AS\nSELECT name, gpa FROM students\nWHERE gpa >= 3.5;`,
      },
      { command: 'DROP VIEW', description: 'Deletes a view.', example: 'DROP VIEW honor_roll;' },
    ],
  },
  {
    id: 'set-ops',
    title: 'Set Operations',
    shortTitle: 'Set Ops',
    icon: <Sigma size={15} />,
    commands: [
      {
        command: 'UNION',
        description: 'Combines results of two queries, removing duplicates.',
        example: `SELECT name FROM students\nUNION\nSELECT name FROM professors;`,
      },
      {
        command: 'UNION ALL',
        description: 'Combines results of two queries, keeping duplicates.',
        example: `SELECT name FROM students\nUNION ALL\nSELECT name FROM professors;`,
      },
      {
        command: 'INTERSECT',
        description: 'Returns only rows present in both queries.',
        example: `SELECT course_id FROM fall_courses\nINTERSECT\nSELECT course_id FROM spring_courses;`,
      },
      {
        command: 'EXCEPT / MINUS',
        description: 'Returns rows from the first query that are not in the second.',
        example: `SELECT course_id FROM fall_courses\nEXCEPT\nSELECT course_id FROM spring_courses;`,
      },
    ],
  },
  {
    id: 'tcl',
    title: 'Transactions (TCL)',
    shortTitle: 'Transactions',
    icon: <Shield size={15} />,
    commands: [
      { command: 'BEGIN / START TRANSACTION', description: 'Starts a new transaction block.', example: 'START TRANSACTION;' },
      {
        command: 'COMMIT',
        description: 'Saves all changes made during the current transaction.',
        example: `START TRANSACTION;\nUPDATE accounts SET balance = balance - 500 WHERE id = 1;\nUPDATE accounts SET balance = balance + 500 WHERE id = 2;\nCOMMIT;`,
      },
      {
        command: 'ROLLBACK',
        description: 'Undoes all changes made during the current transaction.',
        example: `START TRANSACTION;\nDELETE FROM students WHERE gpa < 1.0;\nROLLBACK;  -- no rows are actually deleted`,
      },
      {
        command: 'SAVEPOINT',
        description: 'Sets a named point within a transaction to rollback to.',
        example: `SAVEPOINT before_delete;\nDELETE FROM students WHERE id = 5;\nROLLBACK TO before_delete;`,
      },
      {
        command: 'ROLLBACK TO SAVEPOINT',
        description: 'Rolls back to a named savepoint without canceling the whole transaction.',
        example: 'ROLLBACK TO SAVEPOINT before_delete;',
      },
      {
        command: 'RELEASE SAVEPOINT',
        description: 'Releases a previously created savepoint.',
        example: 'RELEASE SAVEPOINT before_delete;',
      },
    ],
  },
  {
    id: 'plsql',
    title: 'MySQL Routines, Cursors & Triggers',
    shortTitle: 'MySQL Routines',
    icon: <Terminal size={15} />,
    commands: [
      {
        command: 'DELIMITER',
        description: 'Changes the statement terminator so MySQL routine and trigger bodies can contain semicolons safely.',
        example: `DELIMITER $$\nCREATE PROCEDURE proc_demo()\nBEGIN\n  SELECT 1;\nEND$$\nDELIMITER ;`,
      },
      {
        command: 'CREATE PROCEDURE',
        description: 'Creates a MySQL-style stored procedure with IN parameters and a BEGIN ... END body.',
        example: `DELIMITER $$\nCREATE PROCEDURE raise_gpa(IN sid INT, IN amount DECIMAL(3,2))\nBEGIN\n  UPDATE students\n  SET gpa = gpa + amount\n  WHERE id = sid;\nEND$$\nDELIMITER ;`,
      },
      { command: 'CALL', description: 'Executes a stored procedure.', example: 'CALL raise_gpa(1, 0.10);' },
      { command: 'DROP PROCEDURE', description: 'Deletes a stored procedure.', example: 'DROP PROCEDURE raise_gpa;' },
      { command: 'DROP PROCEDURE IF EXISTS', description: 'Deletes a stored procedure only if it exists.', example: 'DROP PROCEDURE IF EXISTS raise_gpa;' },
      { command: 'SHOW PROCEDURE STATUS', description: 'Lists stored procedures visible in the current context.', example: 'SHOW PROCEDURE STATUS;' },
      { command: 'SHOW CREATE PROCEDURE', description: 'Shows the CREATE statement for a procedure.', example: 'SHOW CREATE PROCEDURE raise_gpa;' },
      {
        command: 'DECLARE variable',
        description: 'Declares a local variable inside a routine or cursor batch, optionally with a DEFAULT value.',
        example: `DECLARE done INT DEFAULT 0;\nDECLARE student_name VARCHAR(100);`,
      },
      {
        command: 'DECLARE CURSOR',
        description: 'Declares a MySQL cursor for row-by-row reads inside a procedure or direct sandbox batch.',
        example: 'DECLARE cur_students CURSOR FOR SELECT name FROM students ORDER BY id;',
      },
      {
        command: 'DECLARE CONTINUE HANDLER',
        description: 'Adds a MySQL handler for cursor exhaustion or other routine conditions.',
        example: 'DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;',
      },
      {
        command: 'OPEN / FETCH / CLOSE',
        description: 'Runs the cursor lifecycle and fetches row values into variables or MySQL session variables.',
        example: `SET @student_name = NULL;\nOPEN cur_students;\nFETCH cur_students INTO @student_name;\nCLOSE cur_students;`,
      },
      {
        command: 'SHOW CURSORS',
        description: 'Lists cursor declarations that were discovered inside stored procedures.',
        example: 'SHOW CURSORS;',
      },
      {
        command: 'SHOW CREATE CURSOR',
        description: 'Shows the original declaration captured for a stored cursor.',
        example: 'SHOW CREATE CURSOR raise_gpa.cur_students;',
      },
      {
        command: 'MySQL cursor batch',
        description: 'Runs a direct MySQL-style cursor batch in the sandbox without wrapping it in BEGIN ... END.',
        example: `DECLARE cur_students CURSOR FOR SELECT name FROM students ORDER BY id;\nSET @student_name = NULL;\nOPEN cur_students;\nFETCH cur_students INTO @student_name;\nDBMS_OUTPUT.PUT_LINE(@student_name);\nCLOSE cur_students;`,
      },
      {
        command: 'CREATE TRIGGER',
        description: 'Creates a MySQL-style trigger using DELIMITER and FOR EACH ROW syntax.',
        example: `DELIMITER $$\nCREATE TRIGGER log_update\nAFTER UPDATE ON students\nFOR EACH ROW\nBEGIN\n  INSERT INTO audit_log (action, student_id, changed_at)\n  VALUES ('UPDATE', NEW.id, NOW());\nEND$$\nDELIMITER ;`,
      },
      { command: 'DROP TRIGGER', description: 'Deletes an existing trigger.', example: 'DROP TRIGGER log_update;' },
      { command: 'DROP TRIGGER IF EXISTS', description: 'Deletes a trigger only if it exists.', example: 'DROP TRIGGER IF EXISTS log_update;' },
      { command: 'SHOW TRIGGERS', description: 'Lists triggers in the active database.', example: 'SHOW TRIGGERS;' },
      { command: 'SHOW CREATE TRIGGER', description: 'Shows the CREATE statement for a trigger.', example: 'SHOW CREATE TRIGGER log_update;' },
      {
        command: 'SET',
        description: 'Assigns a scalar value to a local variable or session-style @variable during procedural execution.',
        example: `SET done = 0;\nSET @student_name = 'Alice';`,
      },
      {
        command: 'IF ... ELSE',
        description: 'Conditional logic supported inside routines and anonymous procedural blocks.',
        example: `IF done = 1 THEN\n  DBMS_OUTPUT.PUT_LINE('cursor exhausted');\nELSE\n  DBMS_OUTPUT.PUT_LINE('row fetched');\nEND IF;`,
      },
    ],
  },
  {
    id: 'dcl',
    title: 'Data Control Language (DCL)',
    shortTitle: 'DCL',
    icon: <Shield size={15} />,
    commands: [
      { command: 'CREATE USER', description: 'Creates a new database user account.', example: "CREATE USER 'analyst'@'localhost' IDENTIFIED BY 'pass123';" },
      { command: 'CREATE USER IF NOT EXISTS', description: 'Creates a user only if it does not already exist.', example: "CREATE USER IF NOT EXISTS 'analyst'@'localhost' IDENTIFIED BY 'pass123';" },
      { command: 'DROP USER', description: 'Deletes a database user account.', example: "DROP USER 'analyst'@'localhost';" },
      { command: 'DROP USER IF EXISTS', description: 'Deletes a user only if it exists.', example: "DROP USER IF EXISTS 'analyst'@'localhost';" },
      { command: 'ALTER USER ... IDENTIFIED BY', description: 'Changes a user password.', example: "ALTER USER 'analyst'@'localhost' IDENTIFIED BY 'newpass';" },
      { command: 'RENAME USER', description: 'Renames a user account (optionally with host change).', example: "RENAME USER 'analyst'@'localhost' TO 'reporter'@'localhost';" },
      { command: 'SET PASSWORD FOR', description: 'Sets password for an existing user.', example: "SET PASSWORD FOR 'reporter'@'localhost' = 'secure123';" },
      { command: 'GRANT', description: 'Gives privileges to a user or role.', example: "GRANT SELECT, INSERT ON students TO 'app_user';" },
      { command: 'GRANT ... WITH GRANT OPTION', description: 'Allows a user to grant the same privileges to others.', example: "GRANT SELECT ON main.students TO 'reporter'@'localhost' WITH GRANT OPTION;" },
      { command: 'REVOKE', description: 'Removes previously granted privileges.', example: "REVOKE INSERT ON students FROM 'app_user';" },
      { command: 'SHOW GRANTS', description: 'Displays grants for the current user.', example: 'SHOW GRANTS;' },
      { command: 'SHOW GRANTS FOR', description: 'Displays grants for a specific user.', example: "SHOW GRANTS FOR 'reporter'@'localhost';" },
      { command: 'SHOW USERS', description: 'Lists available users in the SQL runtime.', example: 'SHOW USERS;' },
      { command: 'SET USER', description: 'Switches the active SQL session user.', example: "SET USER 'reporter'@'localhost';" },
      { command: 'CHANGE USER', description: 'Alternative syntax to switch active SQL user.', example: "CHANGE USER 'reporter'@'localhost';" },
      { command: 'FLUSH PRIVILEGES', description: 'Applies privilege changes in the virtual SQL runtime.', example: 'FLUSH PRIVILEGES;' },
    ],
  },
  {
    id: 'metadata',
    title: 'Metadata & Introspection',
    shortTitle: 'Metadata',
    icon: <BookOpen size={15} />,
    commands: [
      { command: 'SHOW DATABASES', description: 'Lists databases visible to the active user.', example: 'SHOW DATABASES;' },
      { command: 'SHOW CREATE DATABASE', description: 'Shows the CREATE statement for a database.', example: 'SHOW CREATE DATABASE main;' },
      { command: 'SHOW TABLES', description: 'Lists tables in the active database.', example: 'SHOW TABLES;' },
      { command: 'SHOW TABLES FROM db', description: 'Lists tables in a specific database.', example: 'SHOW TABLES FROM main;' },
      { command: 'SHOW FULL TABLES', description: 'Shows table list with extended table metadata.', example: 'SHOW FULL TABLES;' },
      { command: 'SHOW COLUMNS FROM', description: 'Lists column metadata for a table.', example: 'SHOW COLUMNS FROM students;' },
      { command: 'SHOW FIELDS FROM', description: 'Alias of SHOW COLUMNS.', example: 'SHOW FIELDS FROM students;' },
      { command: 'DESCRIBE / DESC', description: 'Displays column definitions for a table.', example: 'DESCRIBE students;' },
      { command: 'SHOW CREATE TABLE', description: 'Shows CREATE TABLE statement text.', example: 'SHOW CREATE TABLE students;' },
      { command: 'SHOW INDEX / SHOW KEYS', description: 'Shows indexes defined on a table.', example: 'SHOW INDEX FROM students;' },
      { command: 'SHOW TABLE STATUS', description: 'Shows high-level table status information.', example: 'SHOW TABLE STATUS;' },
      { command: 'SHOW PROCESSLIST', description: 'Shows current process/session list.', example: 'SHOW PROCESSLIST;' },
      { command: 'SHOW VARIABLES', description: 'Displays runtime/session variables.', example: 'SHOW VARIABLES;' },
      { command: 'SHOW STATUS', description: 'Displays runtime/session status counters.', example: 'SHOW STATUS;' },
      { command: 'SHOW WARNINGS / SHOW ERRORS', description: 'Displays warning or error diagnostics.', example: 'SHOW WARNINGS;' },
      { command: 'SHOW ENGINES', description: 'Lists available storage engines.', example: 'SHOW ENGINES;' },
      { command: 'EXPLAIN', description: 'Shows query execution plan.', example: 'EXPLAIN SELECT * FROM students WHERE gpa > 3.5;' },
    ],
  },
  {
    id: 'maintenance',
    title: 'Maintenance & Session Commands',
    shortTitle: 'Maintenance',
    icon: <RefreshCw size={15} />,
    commands: [
      { command: 'SET FOREIGN_KEY_CHECKS', description: 'Enables or disables foreign key checks for the session.', example: 'SET FOREIGN_KEY_CHECKS = 0;' },
      { command: 'SET NAMES / SET CHARACTER SET', description: 'Adjusts connection character settings.', example: 'SET NAMES utf8mb4;' },
      { command: 'LOCK TABLES', description: 'Requests explicit table locks (simulated in this runtime).', example: 'LOCK TABLES students READ;' },
      { command: 'UNLOCK TABLES', description: 'Releases explicit table locks.', example: 'UNLOCK TABLES;' },
      { command: 'ANALYZE TABLE', description: 'Runs table analysis/statistics update.', example: 'ANALYZE TABLE students;' },
      { command: 'OPTIMIZE TABLE', description: 'Runs table optimization routine.', example: 'OPTIMIZE TABLE students;' },
      { command: 'CHECK TABLE', description: 'Checks table integrity/state.', example: 'CHECK TABLE students;' },
      { command: 'REPAIR TABLE', description: 'Attempts table repair in compatible mode.', example: 'REPAIR TABLE students;' },
      { command: 'RESET / FLUSH / KILL / PURGE', description: 'Administrative server commands supported as safe stubs in this runtime.', example: 'RESET MASTER;' },
    ],
  },
  {
    id: 'algebra',
    title: 'Relational Algebra',
    shortTitle: 'Algebra',
    icon: <Sigma size={15} />,
    commands: [
      { command: 'σ (Selection)', description: 'Selects rows that satisfy a condition. Like WHERE in SQL.', example: 'σ[age > 20](Students)' },
      { command: 'π (Projection)', description: 'Selects specific columns. Like SELECT col1, col2 in SQL.', example: 'π[name, gpa](Students)' },
      { command: '∪ (Union)', description: 'Combines rows from two compatible relations, removing duplicates.', example: 'CS_Students ∪ Math_Students' },
      { command: '− (Difference)', description: 'Returns rows in the first relation that are not in the second.', example: 'All_Students − Graduated' },
      { command: '× (Cartesian Product)', description: 'Combines every row of one relation with every row of another.', example: 'Students × Courses' },
      { command: '⋈ (Natural Join)', description: 'Joins on common attribute names, keeping matches only.', example: 'Students ⋈ Enrollments' },
      { command: '⋈[θ] (Theta Join)', description: 'Joins two relations on a specified condition.', example: 'Students ⋈[Students.id = Enrollments.sid] Enrollments' },
      { command: 'ρ (Rename)', description: 'Renames a relation or its attributes.', example: 'ρ[S](Students)' },
      { command: '∩ (Intersection)', description: 'Returns rows present in both relations.', example: 'CS_Students ∩ Dean_List' },
      { command: '÷ (Division)', description: 'Returns rows related to all rows in the divisor.', example: 'Enrollments ÷ Required_Courses' },
      { command: 'γ (Aggregation)', description: 'Groups and aggregates values (SUM, COUNT, AVG, etc.).', example: 'γ[department; AVG(gpa)](Students)' },
      { command: 'τ (Sort)', description: 'Orders the result by given attributes.', example: 'τ[gpa DESC](Students)' },
    ],
  },
  {
    id: 'normalization',
    title: 'Normalization',
    shortTitle: 'Normal Forms',
    icon: <RefreshCw size={15} />,
    commands: [
      { command: '1NF — First Normal Form', description: 'Every cell contains a single atomic value. No repeating groups.', example: '✗ courses: "Math, CS"  →  ✓ one row per course' },
      {
        command: '2NF — Second Normal Form',
        description: '1NF + no partial dependency (non-key attribute depends on part of a composite key).',
        example: '(student_id, course_id) → grade ✓\n(student_id, course_id) → student_name ✗ (depends only on student_id)',
      },
      {
        command: '3NF — Third Normal Form',
        description: '2NF + no transitive dependency (non-key → non-key).',
        example: 'student_id → dept_id → dept_name ✗\nSplit into Students(student_id, dept_id) and Departments(dept_id, dept_name)',
      },
      { command: 'BCNF — Boyce-Codd Normal Form', description: 'Every determinant is a candidate key. Stricter than 3NF.', example: 'If A → B, then A must be a superkey.' },
      { command: 'Functional Dependency (FD)', description: 'A → B means: the value of A uniquely determines the value of B.', example: 'student_id → name, age, gpa' },
      { command: 'Candidate Key', description: 'A minimal set of attributes that uniquely identifies every row.', example: '{student_id} is a candidate key if it determines all other attributes.' },
      { command: 'Closure (A⁺)', description: 'The set of all attributes functionally determined by A under given FDs.', example: 'Given A → B, B → C: A⁺ = {A, B, C}' },
    ],
  },
];

/* ──────────────────── SQL highlighting ──────────────────── */

const SQL_KEYWORDS = new Set(
  `ADD ALL ALTER AND ANY AS ASC AUTO_INCREMENT BEGIN BETWEEN BY CALL CASCADE CASE CHECK CLOSE COLUMN COMMIT
  CONSTRAINT CREATE CROSS CURSOR DATABASE DECLARE DEFAULT DELETE DELIMITER DESC DISTINCT DO DROP EACH ELSE ELSEIF END
  EXCEPT EXISTS FETCH FOR FOREIGN FROM FULL FUNCTION GRANT GROUP HAVING IF IN INDEX INNER INSERT INTERSECT INTO IS
  JOIN KEY LEFT LIKE LIMIT LOOP NOT NULL OF OFFSET ON OPEN OR ORDER OUT OUTER OVER PARTITION PRIMARY PROCEDURE
  REFERENCES RENAME REPLACE RETURN RETURNS REVOKE RIGHT ROLLBACK ROW SAVEPOINT SELECT SET SHOW TABLE THEN TO
  TRANSACTION TRIGGER TRUNCATE UNION UNIQUE UPDATE USE USER USING VALUES VIEW WHEN WHERE WHILE WITH AFTER BEFORE
  ROLE IDENTIFIED START WORK FIRST LAST NO ACTION RECURSIVE TEMPORARY HANDLER CONTINUE EXIT FOUND LEAVE ITERATE
  REPEAT UNTIL MODIFY CHANGE DUAL`.split(/\s+/),
);

const SQL_TYPES = new Set(
  'INT INTEGER BIGINT SMALLINT TINYINT DECIMAL NUMERIC FLOAT DOUBLE REAL BOOLEAN BOOL CHAR VARCHAR TEXT DATE TIME DATETIME TIMESTAMP YEAR BLOB ENUM JSON'.split(
    ' ',
  ),
);

const SQL_TOKEN = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.)*")|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([^\sA-Za-z0-9_'"])/g;

/** Lightweight SQL coloring with the active theme's syntax palette. */
function SqlCode({ code }: { code: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of code.matchAll(SQL_TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(code.slice(last, index));
    const [text, comment, string, number, word, operator] = match;
    if (text === '✓' || text === '✗') {
      const Icon = text === '✓' ? Check : X;
      parts.push(
        <Icon
          key={index}
          size={13}
          strokeWidth={3}
          aria-label={text === '✓' ? 'Valid' : 'Invalid'}
          className={`mx-0.5 inline-block align-[-2px] ${text === '✓' ? 'text-emerald-400' : 'text-rose-400'}`}
        />,
      );
      last = index + text.length;
      continue;
    }
    let color = 'var(--syntax-variable)';
    if (comment) color = 'var(--syntax-comment)';
    else if (string) color = 'var(--syntax-string)';
    else if (number) color = 'var(--syntax-number)';
    else if (operator) color = 'var(--syntax-operator)';
    else if (word) {
      const upper = word.toUpperCase();
      if (SQL_TYPES.has(upper)) color = 'var(--syntax-type)';
      else if (SQL_KEYWORDS.has(upper)) color = 'var(--syntax-keyword)';
      else if (code[index + word.length] === '(') color = 'var(--syntax-func)';
    }
    parts.push(
      <span key={index} style={{ color, fontStyle: comment ? 'italic' : undefined }}>
        {text}
      </span>,
    );
    last = index + text.length;
  }
  if (last < code.length) parts.push(code.slice(last));
  return <code>{parts}</code>;
}

const ALL_COMMANDS: IndexedCommand[] = SECTIONS.flatMap((section) =>
  section.commands.map((command) => ({ section, command }))
);

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const tokenized = (value: string) => normalize(value).split(/\s+/).filter(Boolean);

const wordsOf = (value: string) => value.split(/[^a-z0-9_]+/).filter(Boolean);

const hasOrderedChars = (text: string, queryText: string) => {
  let fromIndex = 0;
  for (const char of queryText) {
    const matchIndex = text.indexOf(char, fromIndex);
    if (matchIndex === -1) return false;
    fromIndex = matchIndex + 1;
  }
  return true;
};

/** Optimal-string-alignment distance (insert/delete/substitute/transpose), early-exit above `max`. */
const editDistance = (a: string, b: string, max: number) => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
};

/** 0..1 — how well one query token matches a field (prefix > substring > typo). */
const tokenQuality = (token: string, text: string, textWords: string[]) => {
  if (textWords.some((w) => w.startsWith(token))) return 1;
  if (text.includes(token)) return 0.8;
  if (token.length < 3) return 0;
  const maxDist = token.length >= 6 ? 2 : 1;
  for (const w of textWords) {
    if (editDistance(token, w, maxDist) <= maxDist) return 0.6;
    if (w.length > token.length && editDistance(token, w.slice(0, token.length), maxDist) <= maxDist) {
      return 0.55;
    }
  }
  return 0;
};

const scoreCommand = (queryText: string, command: CommandEntry, section: Section) => {
  if (!queryText) return 0;

  const name = normalize(command.command);
  const fields = [
    { text: name, weight: 10 },
    { text: normalize(`${section.title} ${section.shortTitle}`), weight: 4 },
    { text: normalize(command.description), weight: 3 },
    { text: normalize(command.example), weight: 1.5 },
  ].map((f) => ({ ...f, words: wordsOf(f.text) }));

  const tokens = tokenized(queryText);
  const required = tokens.length <= 2 ? tokens.length : tokens.length - 1;
  let matched = 0;
  let score = 0;

  for (const token of tokens) {
    let best = 0;
    for (const f of fields) {
      best = Math.max(best, tokenQuality(token, f.text, f.words) * f.weight);
    }
    if (best === 0 && token.length >= 4 && hasOrderedChars(name, token)) best = 3;
    if (best > 0) {
      matched += 1;
      score += best;
    }
  }

  if (matched < required) return 0;

  if (name === queryText) score += 100;
  else if (name.startsWith(queryText)) score += 60;
  else if (name.includes(queryText)) score += 30;

  return score - Math.max(0, name.length - queryText.length) * 0.1;
};

/* ──────────────────── Copy Button ──────────────────── */

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="absolute right-2.5 top-2.5 rounded-md border border-border bg-card p-1.5 opacity-0 transition-all hover:bg-muted group-hover/code:opacity-100"
      title="Copy"
    >
      {copied
        ? <Check size={11} className="text-emerald-400" />
        : <Copy size={11} className="text-muted-foreground" />
      }
    </button>
  );
}

/* ──────────────────── Command Card ──────────────────── */

const COLLAPSED_LINES = 4;

function CommandCard({ cmd }: { cmd: CommandEntry }) {
  const [expanded, setExpanded] = useState(false);
  const lineCount = cmd.example.split('\n').length;
  const collapsible = lineCount > COLLAPSED_LINES;
  const clamped = collapsible && !expanded;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-divider hover:shadow-[0_12px_28px_-18px_var(--shadow-color)]"
    >
      <div className="flex flex-1 flex-col p-4">
        {/* Command badge + description */}
        <div className="mb-3 space-y-2">
          <code className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-semibold tracking-wide text-primary">
            {cmd.command}
          </code>
          <p className="text-[13px] leading-relaxed text-muted-foreground">{cmd.description}</p>
        </div>

        {/* Code panel: fills the remaining card height so every card in a row looks the same size */}
        <div className="group/code relative mt-auto flex flex-1 flex-col">
          <pre
            className={`flex-1 overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-border bg-input px-4 pr-10 font-mono text-xs leading-relaxed ${collapsible ? 'pb-7 pt-3' : 'py-3'}`}
          >
            <code className={clamped ? 'relative block max-h-[calc(4*1.625em)] overflow-hidden' : 'block'}>
              <SqlCode code={cmd.example} />
              {clamped && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-input to-transparent" />
              )}
            </code>
          </pre>
          <CopyButton text={cmd.example} />
          {collapsible && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="absolute bottom-1.5 right-2.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {expanded ? 'Show less' : `Show all ${lineCount} lines`}
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

/* ──────────────────── Page ──────────────────── */

/* ──────────────────── Filter dropdown ──────────────────── */

function FilterMenu({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          'inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors',
          open || selected.length > 0
            ? 'border-primary/30 bg-primary/10 text-foreground'
            : 'border-border bg-card text-muted-foreground hover:text-foreground',
        )}
      >
        <SlidersHorizontal size={14} />
        <span className="hidden sm:inline">{selected.length === 0 ? 'All commands' : 'Filtered'}</span>
        {selected.length > 0 && (
          <span className="rounded-full bg-primary/20 px-1.5 text-[11px] font-bold text-primary">
            {selected.length}
          </span>
        )}
        <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-2 max-h-[min(26rem,70vh)] w-64 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-[0_16px_40px_-16px_var(--shadow-color)]"
        >
          <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              Command types
            </span>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-xs font-medium text-primary hover:underline"
              >
                Show all
              </button>
            )}
          </div>
          {SECTIONS.map((section) => {
            const checked = selected.includes(section.id);
            return (
              <button
                key={section.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                onClick={() => toggle(section.id)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted"
              >
                <span
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center rounded border',
                    checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
                  )}
                >
                  {checked && <Check size={11} strokeWidth={3} />}
                </span>
                <span className="flex-1 truncate">{section.shortTitle}</span>
                <span className="text-xs text-muted-foreground">{section.commands.length}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ──────────────────── Page ──────────────────── */

const CARD_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-3.5';

export default function LearnPage() {
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');

  const query = normalize(search);

  const visibleSections = useMemo(
    () => (selected.length ? SECTIONS.filter((s) => selected.includes(s.id)) : SECTIONS),
    [selected],
  );

  const searchHits = useMemo(() => {
    if (!query) return [] as SearchHit[];
    const ids = new Set(visibleSections.map((s) => s.id));

    return ALL_COMMANDS.filter(({ section }) => ids.has(section.id))
      .map(({ section, command }) => ({
        section,
        command,
        score: scoreCommand(query, command, section),
      }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score || a.command.command.localeCompare(b.command.command));
  }, [query, visibleSections]);

  const isEmpty = query
    ? searchHits.length === 0
    : visibleSections.every((s) => s.commands.length === 0);

  return (
    <div className="relative flex min-h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground/70"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search commands, e.g. left join, crate tabel, null..."
              aria-label="Search commands"
              className="qc-field h-10 w-full rounded-xl py-2 pl-10 pr-9 text-sm outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <FilterMenu selected={selected} onChange={setSelected} />
        </div>
      </div>

      {/* Content */}
      <div className="relative flex-1 overflow-y-auto">
        <div className="px-4 py-5 sm:px-6">
          {isEmpty ? (
            <div className="rounded-xl border border-border/60 bg-card py-20 text-center">
              <Search size={28} className="mx-auto mb-3 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">
                No commands match &ldquo;{search.trim()}&rdquo;
              </p>
              <p className="mt-1 text-xs text-muted-foreground/60">
                Try a shorter term{selected.length > 0 ? ' or show all command types' : ''}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X size={12} /> Clear search
                </button>
                {selected.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelected([])}
                    className="rounded-full border border-border px-4 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Show all types
                  </button>
                )}
              </div>
            </div>
          ) : query ? (
            <div className={CARD_GRID}>
              {searchHits.map(({ section, command }) => (
                <CommandCard key={`${section.id}-${command.command}`} cmd={command} />
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {visibleSections.map((section) => (
                <section key={section.id}>
                  <div className="mb-3 flex items-center gap-2.5">
                    <div className="qc-icon-badge rounded-lg p-1.5">{section.icon}</div>
                    <h2 className="text-sm font-bold tracking-tight">{section.title}</h2>
                    <span className="text-xs text-muted-foreground">{section.commands.length}</span>
                  </div>
                  <div className={CARD_GRID}>
                    {section.commands.map((command) => (
                      <CommandCard key={`${section.id}-${command.command}`} cmd={command} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
