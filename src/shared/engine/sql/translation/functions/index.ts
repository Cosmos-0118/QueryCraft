import type { SqlJsDatabase } from '../../types';
import { registerCalendarFunctions } from './calendar-functions';
import { registerDateArithmetic } from './date-arithmetic';
import { registerDateFunctions } from './date-functions';
import { register, type MySqlFunctionHooks } from './function-types';
import { registerJsonFunctions } from './json-functions';
import { registerMathMiscFunctions } from './math-misc-functions';
import { registerStringFunctions } from './string-functions';

export type { MySqlFunctionHooks } from './function-types';
export { formatMySqlDate, parseMySqlDate } from './date-format';

/** Session/runtime functions backed by executor state. */
function registerRuntimeHooks(db: SqlJsDatabase, hooks: MySqlFunctionHooks): void {
  register(db, 'database', () => hooks.getDatabase());
  register(db, 'schema', () => hooks.getDatabase());
  register(db, 'user', () => hooks.getUser());
  register(db, 'current_user', () => hooks.getUser());
  register(db, 'version', () => hooks.getVersion());
  register(db, 'row_count', () => hooks.getRowCount());
}

export function registerMySqlFunctions(db: SqlJsDatabase, hooks: MySqlFunctionHooks): void {
  registerRuntimeHooks(db, hooks);
  registerDateFunctions(db);
  registerCalendarFunctions(db);
  registerDateArithmetic(db);
  registerStringFunctions(db);
  registerMathMiscFunctions(db);
  registerJsonFunctions(db);
}
