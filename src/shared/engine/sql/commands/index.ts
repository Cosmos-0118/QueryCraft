import type { QueryResult } from '@/types/database';
import { handleAlterTable } from './alter-table';
import type { SqlCommandContext } from './command-context';
import { handleDatabaseLifecycleCommand } from './database-lifecycle-commands';
import { handleRoutineCommand } from './routine-commands';
import { handleSchemaIntrospectionCommand } from './schema-introspection-commands';
import { handleUserDclCommand } from './user-dcl-commands';
import { okResult } from '../utils';

export function handleDatabaseCommand(ctx: SqlCommandContext): QueryResult | null {
  if (!ctx.cleaned.trim()) return okResult(ctx.startTime);
  return (
    handleUserDclCommand(ctx)
    ?? handleDatabaseLifecycleCommand(ctx)
    ?? handleSchemaIntrospectionCommand(ctx)
    ?? handleRoutineCommand(ctx)
  );
}

export function handleAlterTableCompatibility(ctx: SqlCommandContext): QueryResult | null {
  return handleAlterTable(ctx);
}
