import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

/**
 * CodeMirror colors driven entirely by the active theme's CSS variables, so the
 * editor matches every palette (and switches with it) without being rebuilt.
 */
const highlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: 'var(--syntax-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--syntax-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syntax-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--syntax-comment)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.standard(t.name)], color: 'var(--syntax-func)' },
  { tag: [t.typeName, t.className, t.standard(t.typeName)], color: 'var(--syntax-type)' },
  { tag: [t.variableName, t.name, t.special(t.name)], color: 'var(--syntax-variable)' },
  { tag: [t.propertyName, t.attributeName, t.labelName], color: 'var(--syntax-property)' },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: 'var(--syntax-operator)' },
  { tag: t.invalid, color: 'var(--danger)' },
]);

const baseTheme = EditorView.theme({
  '&': {
    color: 'var(--foreground)',
    backgroundColor: 'transparent',
  },
  '.cm-content': {
    caretColor: 'var(--primary)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--primary)',
    borderLeftWidth: '2px',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--selection) !important',
  },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'color-mix(in oklab, var(--primary) 18%, transparent)',
    outline: '1px solid color-mix(in oklab, var(--primary) 40%, transparent)',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--sandbox-editor-gutter)',
    border: 'none',
  },
  '.cm-activeLineGutter': {
    color: 'var(--muted-foreground)',
  },
  '.cm-placeholder': {
    color: 'var(--dim-foreground)',
  },
});

export const queryCraftEditorTheme = [baseTheme, syntaxHighlighting(highlightStyle)];
