'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TableSchema } from '@/types/database';
import { Keyboard } from 'lucide-react';
import { getTextareaCaretCoordinates } from '@/shared/lib/textarea-caret';

interface CompletionItem {
  label: string;
  insert: string;
  detail: string;
  kind: 'keyword' | 'operator' | 'table' | 'column' | 'template';
}

const BASE_COMPLETIONS: CompletionItem[] = [
  { label: 'exists', insert: '∃', detail: 'Existential quantifier', kind: 'keyword' },
  { label: 'forall', insert: '∀', detail: 'Universal quantifier', kind: 'keyword' },
  { label: 'and', insert: ' ∧ ', detail: 'Logical conjunction', kind: 'operator' },
  { label: 'or', insert: ' ∨ ', detail: 'Logical disjunction', kind: 'operator' },
  { label: 'not', insert: '¬', detail: 'Logical negation', kind: 'operator' },
  { label: 'template set', insert: '{ t | relation(t) }', detail: 'Basic TRC set form', kind: 'template' },
  {
    label: 'template projection',
    insert: '{ <t.col1, t.col2> | relation(t) ∧ t.col1 > 0 }',
    detail: 'Projected tuple form',
    kind: 'template',
  },
  {
    label: 'template existential',
    insert: '{ t | relation(t) ∧ ∃u (other(u) ∧ u.id = t.id) }',
    detail: 'Query with existential quantifier',
    kind: 'template',
  },
  {
    label: 'template universal',
    insert: '{ t | relation(t) ∧ ∀u (other(u) ∨ u.id = t.id) }',
    detail: 'Query with universal quantifier',
    kind: 'template',
  },
];

const BRACKET_PAIRS: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
const QUOTE_CHARS = new Set(["'", '"']);
const CLOSE_CHARS = new Set(['}', ']', ')', "'", '"']);

const TOKEN_GROUPS = [
  {
    title: 'Set',
    tokens: [
      { label: '{ | }', insert: '{ t |  }', title: 'Set builder { target | formula }' },
      { label: '⟨⟩', insert: '<>', title: 'Projection list <t.a, t.b>' },
    ],
  },
  {
    title: 'Quantifiers',
    tokens: [
      { label: '∃', insert: '∃', title: 'Exists' },
      { label: '∀', insert: '∀', title: 'For all' },
    ],
  },
  {
    title: 'Logic',
    tokens: [
      { label: '∧', insert: ' ∧ ', title: 'And' },
      { label: '∨', insert: ' ∨ ', title: 'Or' },
      { label: '¬', insert: '¬', title: 'Not' },
    ],
  },
];

interface TupleCalculusInputProps {
  value: string;
  onChange: (value: string) => void;
  onEvaluate: () => void;
  tables?: TableSchema[];
  historyExpressions?: string[];
  executionFeedback?: 'idle' | 'success' | 'error';
  focusRequestKey?: number;
}

function rankCompletion(item: CompletionItem, query: string): number {
  const q = query.trim().toLowerCase();
  const haystack = `${item.label} ${item.detail}`.toLowerCase();
  if (!q) return item.kind === 'template' ? 20 : 40;
  if (item.label.toLowerCase() === q) return 0;
  if (item.label.toLowerCase().startsWith(q)) return 10;
  if (haystack.startsWith(q)) return 20;
  if (item.label.toLowerCase().includes(q)) return 30;
  if (haystack.includes(q)) return 40;
  return 999;
}

export function TupleCalculusInput({
  value,
  onChange,
  onEvaluate,
  tables = [],
  historyExpressions = [],
  executionFeedback = 'idle',
  focusRequestKey,
}: TupleCalculusInputProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [showComplete, setShowComplete] = useState(false);
  const [completions, setCompletions] = useState<CompletionItem[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [dropdownPos, setDropdownPos] = useState({ left: 0, top: 0 });
  const [isMac] = useState(() =>
    typeof navigator !== 'undefined' ? /Mac|iPhone|iPad|iPod/.test(navigator.platform) : false,
  );
  const historyIndexRef = useRef<number | null>(null);
  const historyDraftRef = useRef('');

  const tableCompletions = useMemo<CompletionItem[]>(() => {
    return tables.map((table) => ({
      label: table.name,
      insert: `${table.name}(t)`,
      detail: 'Relation predicate',
      kind: 'table',
    }));
  }, [tables]);

  const columnCompletions = useMemo<CompletionItem[]>(() => {
    const unique = new Set<string>();
    const items: CompletionItem[] = [];
    for (const table of tables) {
      for (const column of table.columns) {
        const key = column.name.toLowerCase();
        if (unique.has(key)) continue;
        unique.add(key);
        items.push({
          label: column.name,
          insert: `t.${column.name}`,
          detail: 'Tuple attribute',
          kind: 'column',
        });
      }
    }
    return items;
  }, [tables]);

  const allCompletions = useMemo(
    () => [...BASE_COMPLETIONS, ...tableCompletions, ...columnCompletions],
    [tableCompletions, columnCompletions],
  );

  const applyCompletion = useCallback(
    (item: CompletionItem) => {
      const el = inputRef.current;
      if (!el) return;

      const cursor = el.selectionStart;
      let wordStart = cursor;
      while (wordStart > 0 && /[\w]/.test(value[wordStart - 1])) {
        wordStart--;
      }

      let insertText = item.insert;
      const before = wordStart > 0 ? value[wordStart - 1] : '';
      if (before === '' || before === ' ') {
        insertText = insertText.replace(/^ /, '');
      }

      const nextValue = value.slice(0, wordStart) + insertText + value.slice(cursor);
      onChange(nextValue);
      setShowComplete(false);

      requestAnimationFrame(() => {
        el.focus();
        const pos = wordStart + insertText.length;
        el.setSelectionRange(pos, pos);
      });
    },
    [onChange, value],
  );

  const updateCompletions = useCallback(
    (force = false) => {
      const el = inputRef.current;
      if (!el) return;

      const cursor = el.selectionStart;
      let wordStart = cursor;
      while (wordStart > 0 && /[\w]/.test(value[wordStart - 1])) {
        wordStart--;
      }
      const word = value.slice(wordStart, cursor).toLowerCase();

      if (!force && word.length === 0) {
        setShowComplete(false);
        return;
      }

      const ranked = allCompletions
        .map((item) => ({ item, rank: rankCompletion(item, word) }))
        .filter((entry) => force || entry.rank < 999)
        .sort((a, b) => a.rank - b.rank || a.item.label.localeCompare(b.item.label))
        .slice(0, 8)
        .map((entry) => entry.item);

      if (ranked.length === 0) {
        setShowComplete(false);
        return;
      }

      if (inputRef.current && containerRef.current) {
        const el = inputRef.current;
        const caret = getTextareaCaretCoordinates(el, el.selectionStart);
        const containerWidth = containerRef.current.clientWidth;
        const maxLeft = Math.max(8, containerWidth - 8 - 576);
        setDropdownPos({
          left: Math.min(caret.left - el.scrollLeft, maxLeft),
          top: caret.top - el.scrollTop + caret.lineHeight + 6,
        });
      }

      setCompletions(ranked);
      setSelectedIdx(0);
      setShowComplete(true);
    },
    [allCompletions, value],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ' ') {
        e.preventDefault();
        updateCompletions(true);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        onEvaluate();
        return;
      }

      const closing = BRACKET_PAIRS[e.key];
      if (closing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = inputRef.current;
        if (el) {
          e.preventDefault();
          const start = el.selectionStart;
          const end = el.selectionEnd;
          const selected = value.slice(start, end);
          const nextValue = value.slice(0, start) + e.key + selected + closing + value.slice(end);
          onChange(nextValue);
          requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(start + 1, start + 1 + selected.length);
          });
          return;
        }
      }

      if (QUOTE_CHARS.has(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = inputRef.current;
        if (el) {
          const start = el.selectionStart;
          const end = el.selectionEnd;
          if (start === end && value[start] === e.key) {
            e.preventDefault();
            el.setSelectionRange(start + 1, start + 1);
            return;
          }
          e.preventDefault();
          const selected = value.slice(start, end);
          const nextValue = value.slice(0, start) + e.key + selected + e.key + value.slice(end);
          onChange(nextValue);
          requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(start + 1, start + 1 + selected.length);
          });
          return;
        }
      }

      if (CLOSE_CHARS.has(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = inputRef.current;
        if (el) {
          const pos = el.selectionStart;
          if (value[pos] === e.key) {
            e.preventDefault();
            el.setSelectionRange(pos + 1, pos + 1);
            return;
          }
        }
      }

      if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = inputRef.current;
        if (el) {
          const pos = el.selectionStart;
          if (pos > 0 && pos === el.selectionEnd) {
            const before = value[pos - 1];
            const after = value[pos];
            const pair = BRACKET_PAIRS[before];
            const isPair = pair === after || (QUOTE_CHARS.has(before) && before === after);
            if (isPair) {
              e.preventDefault();
              const nextValue = value.slice(0, pos - 1) + value.slice(pos + 1);
              onChange(nextValue);
              requestAnimationFrame(() => {
                el.focus();
                el.setSelectionRange(pos - 1, pos - 1);
              });
              return;
            }
          }
        }
      }

      if (showComplete && completions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIdx((prev) => (prev + 1) % completions.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIdx((prev) => (prev - 1 + completions.length) % completions.length);
          return;
        }
        if (e.key === 'Tab' || e.key === 'Enter') {
          e.preventDefault();
          applyCompletion(completions[selectedIdx]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowComplete(false);
          return;
        }
      }

      if (!showComplete && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const history = Array.from(
          new Set(historyExpressions.map((entry) => entry.trim()).filter(Boolean)),
        );
        const el = inputRef.current;
        if (!el || history.length === 0) return;

        const hasLineBeforeCursor = value.slice(0, el.selectionStart).includes('\n');
        const hasLineAfterCursor = value.slice(el.selectionStart).includes('\n');

        if (e.key === 'ArrowUp' && !hasLineBeforeCursor && el.selectionStart === el.selectionEnd) {
          e.preventDefault();
          const nextIndex =
            historyIndexRef.current === null
              ? 0
              : Math.min(historyIndexRef.current + 1, history.length - 1);

          if (historyIndexRef.current === null) {
            historyDraftRef.current = value;
          }

          historyIndexRef.current = nextIndex;
          const nextValue = history[nextIndex] ?? '';
          onChange(nextValue);
          requestAnimationFrame(() => {
            const target = inputRef.current;
            if (!target) return;
            target.focus();
            target.setSelectionRange(nextValue.length, nextValue.length);
          });
          return;
        }

        if (e.key === 'ArrowDown' && !hasLineAfterCursor && el.selectionStart === el.selectionEnd) {
          if (historyIndexRef.current === null) return;
          e.preventDefault();

          const nextIndex = historyIndexRef.current - 1;
          const nextValue = nextIndex < 0 ? historyDraftRef.current : (history[nextIndex] ?? '');
          historyIndexRef.current = nextIndex < 0 ? null : nextIndex;
          onChange(nextValue);
          requestAnimationFrame(() => {
            const target = inputRef.current;
            if (!target) return;
            target.focus();
            target.setSelectionRange(nextValue.length, nextValue.length);
          });
          return;
        }
      }
    },
    [
      applyCompletion,
      completions,
      onChange,
      onEvaluate,
      selectedIdx,
      showComplete,
      updateCompletions,
      value,
      historyExpressions,
    ],
  );

  useEffect(() => {
    updateCompletions(false);
  }, [updateCompletions, value]);

  useEffect(() => {
    if (focusRequestKey === undefined) return;
    const el = inputRef.current;
    if (!el) return;

    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      const pos = input.value.length;
      input.setSelectionRange(pos, pos);
    });
  }, [focusRequestKey]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowComplete(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const insertToken = (insert: string) => {
    const el = inputRef.current;
    if (!el) {
      onChange(value + insert);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    onChange(value.slice(0, start) + insert + value.slice(end));
    // Land inside templates such as "{ t |  }" and "<>".
    const offset = insert === '{ t |  }' ? 6 : insert === '<>' ? 1 : insert.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + offset, start + offset);
    });
  };
  const kindBadge: Record<CompletionItem['kind'], string> = {
    keyword: 'bg-info/15 text-info',
    operator: 'bg-primary/15 text-primary',
    table: 'bg-success/15 text-success',
    column: 'bg-accent/15 text-accent',
    template: 'bg-muted/60 text-foreground/80',
  };

  return (
    <div
      className={`qc-sandbox-editor-shell relative rounded-xl ${executionFeedback === 'success'
          ? 'execute-feedback-success'
          : executionFeedback === 'error'
            ? 'execute-feedback-error'
            : ''
        }`}
    >
      <div
        className="flex items-center gap-3 overflow-x-auto border-b px-3 py-2"
        style={{ borderColor: 'var(--sandbox-border-soft)' }}
      >
        {TOKEN_GROUPS.map((group) => (
          <div key={group.title} className="flex items-center gap-0.5">
            <span className="mr-1 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
              {group.title}
            </span>
            {group.tokens.map((token) => (
              <button
                key={token.label}
                type="button"
                title={token.title}
                onClick={() => insertToken(token.insert)}
                className="flex h-7 min-w-7 items-center justify-center rounded-md border border-border/60 px-1.5 font-mono text-sm font-bold text-foreground/80 transition-all hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
              >
                {token.label}
              </button>
            ))}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setShowHelp((prev) => !prev)}
          title="Syntax help"
          aria-expanded={showHelp}
          className={`ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors ${showHelp ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
        >
          <Keyboard className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Help</span>
        </button>
      </div>

      <div ref={containerRef} className="relative">
        <textarea
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={4}
          className="block min-h-[7.5rem] w-full resize-y bg-transparent px-4 py-3.5 font-mono text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/50"
          placeholder="{ <t.name, t.gpa> | students(t) ∧ t.gpa > 3.5 }"
          autoComplete="off"
          spellCheck={false}
          onClick={() => updateCompletions(showComplete)}
          onKeyUp={() => updateCompletions(showComplete)}
        />

        {showComplete && completions.length > 0 && (
          <div
            ref={dropdownRef}
            className="absolute z-50 max-h-52 w-[min(92vw,36rem)] overflow-y-auto rounded-lg border border-border bg-card shadow-[0_16px_40px_-16px_var(--shadow-color)]"
            style={{ left: dropdownPos.left, top: dropdownPos.top }}
          >
            {completions.map((item, i) => (
              <button
                key={`${item.kind}-${item.label}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyCompletion(item);
                }}
                onMouseEnter={() => setSelectedIdx(i)}
                className={`flex w-full items-center gap-2 px-2.5 py-1 text-left transition-colors ${i === selectedIdx ? 'bg-muted/60' : 'hover:bg-muted/80'
                  }`}
              >
                <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${kindBadge[item.kind]}`}>
                  {item.kind.slice(0, 3)}
                </span>
                <span className="font-mono text-[13px] text-foreground">{item.label}</span>
                <span className="ml-auto hidden max-w-[45%] truncate text-[10px] text-muted-foreground/80 md:block">{item.detail}</span>
              </button>
            ))}
          </div>
        )}

        {showHelp && (
          <div
            className="space-y-2.5 border-t px-4 py-3 text-xs text-muted-foreground"
            style={{ borderColor: 'var(--sandbox-border-soft)' }}
          >
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <span>
                <kbd className="qc-kbd rounded px-1.5 py-0.5 font-mono text-[10px]">{isMac ? '⌘' : 'Ctrl'} Enter</kbd>{' '}
                evaluate
              </span>
              <span>
                <kbd className="qc-kbd rounded px-1.5 py-0.5 font-mono text-[10px]">{isMac ? '⌘' : 'Ctrl'} Space</kbd>{' '}
                suggestions
              </span>
              <span>
                <kbd className="qc-kbd rounded px-1.5 py-0.5 font-mono text-[10px]">↑ ↓</kbd> history
              </span>
            </div>
            <p className="leading-relaxed">
              Write a set: <span className="font-mono text-foreground/90">{'{ target | formula }'}</span>. Bind a tuple with{' '}
              <span className="font-mono text-foreground/90">relation(t)</span>, read attributes as{' '}
              <span className="font-mono text-foreground/90">t.column</span>, project with{' '}
              <span className="font-mono text-foreground/90">{'<t.a, t.b>'}</span>, and quantify with{' '}
              <span className="font-mono text-foreground/90">∃</span> / <span className="font-mono text-foreground/90">∀</span>.
              Typing <span className="font-mono text-foreground/90">exists</span>, <span className="font-mono text-foreground/90">and</span>… suggests the symbol.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
