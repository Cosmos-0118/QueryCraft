import type { QueryResult } from '@/types/database';
import type { SqlErrorDetails } from '@/types/sql-error';
import { classifyError, parsePosition } from './sql-error-classifier';

interface BuildOptions {
  sql: string;
  translatedSql?: string;
  startTime: number;
}

export class SqlErrorEngine {
  private resolveTopLevelErrorMessage(details: SqlErrorDetails): string {
    if (details.code === 'QC_UNSUPPORTED_FEATURE') {
      const raw = details.rawMessage.trim();
      if (raw && raw !== details.message) {
        return `${details.message} ${raw}`;
      }
    }

    return details.message;
  }

  fromUnknownError(error: unknown, options: BuildOptions): QueryResult {
    const rawMessage = error instanceof Error ? error.message : String(error);
    return this.fromMessage(rawMessage, options);
  }

  fromMessage(message: string, options: BuildOptions): QueryResult {
    const details = this.buildDetails(message, options);
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      executionTimeMs: performance.now() - options.startTime,
      error: this.resolveTopLevelErrorMessage(details),
      errorDetails: details,
    };
  }

  enrichResultWithError(
    result: QueryResult,
    options: Omit<BuildOptions, 'startTime'>,
  ): QueryResult {
    if (!result.error) return result;
    const details = this.buildDetails(result.error, {
      ...options,
      startTime: performance.now() - result.executionTimeMs,
    });

    return {
      ...result,
      error: this.resolveTopLevelErrorMessage(details),
      errorDetails: details,
    };
  }

  private buildDetails(rawMessage: string, options: BuildOptions): SqlErrorDetails {
    const classification = classifyError(rawMessage, options.sql);
    const location = parsePosition(rawMessage, options.sql) ?? (options.translatedSql ? parsePosition(rawMessage, options.translatedSql) : undefined);

    return {
      code: classification.code,
      category: classification.category,
      severity: 'error',
      title: classification.title,
      message: classification.message,
      hint: classification.hint,
      rawMessage: rawMessage.trim(),
      location,
      recoverable: classification.recoverable,
    };
  }
}

export const sqlErrorEngine = new SqlErrorEngine();
