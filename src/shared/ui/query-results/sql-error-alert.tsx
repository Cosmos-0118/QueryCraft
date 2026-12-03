'use client';

import { useState } from 'react';
import { AlertTriangle, Check, ChevronRight, Copy, Lightbulb, OctagonX } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { SqlErrorDetails } from '@/types/sql-error';

interface SqlErrorAlertProps {
  error: string;
  details?: SqlErrorDetails;
  compact?: boolean;
  className?: string;
  /** Heading when `details` has none, e.g. "Invalid expression". */
  title?: string;
}

/**
 * Inline error note for a failed statement. Errors that belong to a piece of
 * content stay next to it and persist until the next run; transient feedback
 * goes through the toaster instead.
 */
export function SqlErrorAlert({ error, details, compact = false, className, title: fallbackTitle }: SqlErrorAlertProps) {
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  const isWarning = details?.severity === 'warning';
  const title = details?.title ?? fallbackTitle ?? 'Query failed';
  const message = details?.message ?? error;
  const hint = details?.hint;
  const rawMessage = details?.rawMessage ?? error;
  const location = details?.location;
  const hasDetails = Boolean(details?.code) || (rawMessage && rawMessage.trim() !== message.trim());

  const copy = () => {
    void navigator.clipboard?.writeText(rawMessage || message);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const Icon = isWarning ? AlertTriangle : OctagonX;

  return (
    <div
      role="alert"
      className={cn(
        'relative overflow-hidden rounded-lg border',
        isWarning ? 'border-amber-500/30 bg-amber-500/[0.06]' : 'border-red-500/30 bg-red-500/[0.06]',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn('absolute inset-y-0 left-0 w-[3px]', isWarning ? 'bg-amber-500' : 'bg-red-500')}
      />

      <div className={cn('flex items-start gap-3', compact ? 'px-3.5 py-2.5' : 'px-4 py-3')}>
        <Icon
          size={compact ? 15 : 16}
          className={cn('mt-0.5 shrink-0', isWarning ? 'text-amber-400' : 'text-red-400')}
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <p className={cn('font-semibold text-foreground', compact ? 'text-[13px]' : 'text-sm')}>{title}</p>
            {location && (
              <span className="font-mono text-[11px] text-muted-foreground">
                Ln {location.line}, Col {location.column}
              </span>
            )}
          </div>

          <p className={cn('mt-0.5 leading-relaxed text-muted-foreground', compact ? 'text-xs' : 'text-[13px]')}>
            {message}
          </p>

          {hint && (
            <p className={cn('mt-1.5 flex items-start gap-1.5 text-foreground/85', compact ? 'text-xs' : 'text-[13px]')}>
              <Lightbulb size={13} className="mt-[3px] shrink-0 text-amber-400" />
              <span>{hint}</span>
            </p>
          )}

          {hasDetails && (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                aria-expanded={showDetails}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronRight size={12} className={cn('transition-transform', showDetails && 'rotate-90')} />
                {showDetails ? 'Hide details' : 'Show details'}
              </button>

              {showDetails && (
                <div className="mt-1.5 rounded-md border border-border bg-[var(--sandbox-editor-bg)] px-3 py-2">
                  {details?.code && (
                    <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[color:var(--dim-foreground)]">
                      {details.code}
                    </p>
                  )}
                  <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/85">
                    {rawMessage}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={copy}
          title="Copy error"
          aria-label="Copy error"
          className="-mr-1 -mt-0.5 shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
        </button>
      </div>
    </div>
  );
}
