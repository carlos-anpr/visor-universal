import { EditorState, EditorSelection, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet, keymap, lineNumbers, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, insertTab } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

export interface Match { from: number; to: number }
const displayMatches = StateEffect.define<{ matches: Match[]; active: number }>();
const findField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (!effect.is(displayMatches)) continue;
      const { matches, active } = effect.value;
      const list = matches.slice(0, 5000).map((range, index) => Decoration.mark({
        class: index === active ? 'uvmd-find-active' : 'uvmd-find-match',
      }).range(range.from, range.to));
      if (active >= list.length && matches[active]) {
        list.push(Decoration.mark({ class: 'uvmd-find-active' }).range(matches[active].from, matches[active].to));
      }
      return Decoration.set(list);
    }
    return value.map(transaction.changes);
  },
  provide: field => EditorView.decorations.from(field),
});

export function paintMatches(view: EditorView, matches: Match[], active: number) {
  view.dispatch({ effects: displayMatches.of({ matches, active }) });
}

const syntax = HighlightStyle.define([
  { tag: [tags.heading, tags.heading1, tags.heading2, tags.heading3], class: 'uvmd-token-heading' },
  { tag: tags.strong, class: 'uvmd-token-bold' }, { tag: tags.emphasis, class: 'uvmd-token-italic' },
  { tag: tags.strikethrough, class: 'uvmd-token-strike' },
  { tag: [tags.link, tags.url, tags.processingInstruction], class: 'uvmd-token-link' },
  { tag: tags.monospace, class: 'uvmd-token-code' }, { tag: tags.quote, class: 'uvmd-token-quote' },
]);

export function editorExtensions(): Extension[] {
  return [lineNumbers(), drawSelection(), history(), markdown({ base: markdownLanguage }),
    syntaxHighlighting(syntax), findField, EditorState.tabSize.of(4),
    EditorView.contentAttributes.of({ 'aria-label': 'Editor Markdown', spellcheck: 'true' }),
    keymap.of([
      { key: 'Tab', run: view => changeListLevel(view, false) || (view.state.selection.main.empty ? insertTab(view) : indentMore(view)) },
      { key: 'Shift-Tab', run: view => changeListLevel(view, true) || indentLess(view) },
      ...markdownKeymap, ...historyKeymap, ...defaultKeymap,
    ]),
  ];
}

const listPattern = /^(\s*)(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const affectedLines = (view: EditorView) => {
  const { doc, selection } = view.state;
  const { from, to } = selection.main;
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(Math.max(from, to - 1)).number;
  return Array.from({ length: last - first + 1 }, (_, index) => doc.line(first + index));
};

function changeListLevel(view: EditorView, back: boolean) {
  const lines = affectedLines(view);
  if (!lines.every(line => listPattern.test(line.text))) return false;
  const changes = lines.map(line => back ? { from: line.from, to: line.from + (/^(?:\t| {1,2})/.exec(line.text)?.[0].length ?? 0) }
    : { from: line.from, insert: '  ' });
  view.dispatch({ changes, userEvent: 'input.indent' });
  return true;
}

export function surround(view: EditorView, marker: string) {
  const { state } = view;
  view.dispatch({
    ...state.changeByRange(range => {
      const word = range.empty ? state.wordAt(range.from) : range;
      const from = word?.from ?? range.from, to = word?.to ?? range.to;
      const text = state.sliceDoc(from, to);
      const n = marker.length;
      const left = state.sliceDoc(Math.max(0, from - n), from);
      const right = state.sliceDoc(to, Math.min(state.doc.length, to + n));
      if (text.startsWith(marker) && text.endsWith(marker) && text.length >= n * 2) {
        return { changes: { from, to, insert: text.slice(n, -n) }, range: EditorSelection.range(from, to - n * 2) };
      }
      if (left === marker && right === marker) {
        return { changes: [{ from: from - n, to: from }, { from: to, to: to + n }], range: EditorSelection.range(from - n, to - n) };
      }
      return { changes: { from, to, insert: marker + text + marker }, range: EditorSelection.range(from + n, to + n) };
    }),
    userEvent: 'input.format', scrollIntoView: true,
  });
  view.focus();
}

export function formatLines(view: EditorView, prefix: string, pattern: RegExp, numbered = false) {
  const lines = affectedLines(view);
  const remove = lines.every(line => numbered ? /^\s*\d+[.)]\s/.test(line.text) : line.text.trimStart().startsWith(prefix));
  const changes = lines.map((line, index) => {
    const indent = /^[ \t]*/.exec(line.text)?.[0] ?? '';
    const rest = line.text.slice(indent.length).replace(pattern, '');
    const next = remove ? rest : (numbered ? (index + 1) + '. ' : prefix) + rest;
    return { from: line.from, to: line.to, insert: indent + next };
  });
  view.dispatch({ changes, userEvent: 'input.format', scrollIntoView: true });
  view.focus();
}

export function insertAtSelection(view: EditorView, text: string, select?: { start: number; end: number }) {
  const { from, to } = view.state.selection.main;
  view.dispatch({ changes: { from, to, insert: text },
    selection: select ? { anchor: from + select.start, head: from + select.end } : { anchor: from + text.length },
    userEvent: 'input.format', scrollIntoView: true });
  view.focus();
}

export function insertBlock(view: EditorView, content: string, select?: { start: number; end: number }) {
  const { doc, selection } = view.state;
  const { from, to } = selection.main;
  const before = from > 0 && !doc.sliceString(0, from).endsWith('\n\n') ?
    (doc.sliceString(from - 1, from) === '\n' ? '\n' : '\n\n') : '';
  const after = to < doc.length && !doc.sliceString(to, to + 2).startsWith('\n\n') ?
    (doc.sliceString(to, to + 1) === '\n' ? '\n' : '\n\n') : '\n';
  insertAtSelection(view, before + content + after, select && { start: before.length + select.start, end: before.length + select.end });
}
