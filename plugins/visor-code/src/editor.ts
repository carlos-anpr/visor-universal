import { Compartment, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers,
  type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import type { Theme } from './contract.ts';

const color = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.definitionKeyword, tags.controlKeyword, tags.operatorKeyword], class: 'uvcode-token-keyword' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.attributeValue], class: 'uvcode-token-string' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], class: 'uvcode-token-number' },
  { tag: [tags.propertyName, tags.attributeName, tags.labelName], class: 'uvcode-token-property' },
  { tag: [tags.typeName, tags.className, tags.tagName, tags.function(tags.variableName)], class: 'uvcode-token-type' },
  { tag: [tags.lineComment, tags.blockComment, tags.docComment, tags.processingInstruction], class: 'uvcode-token-comment' },
  { tag: [tags.punctuation, tags.operator, tags.bracket, tags.separator], class: 'uvcode-token-punctuation' },
  { tag: tags.invalid, class: 'uvcode-token-invalid' },
]);
export type Match = { from: number; to: number; substitute?: string };
const markMatches = StateEffect.define<{ matches: Match[]; active: number }>();
const searchMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (!effect.is(markMatches)) continue;
      const { matches, active } = effect.value;
      const visible = matches.slice(0, 2500).map((range, index) => ({ range, index }));
      if (active >= visible.length && matches[active]) visible.push({ range: matches[active], index: active });
      return Decoration.set(visible.filter(({ range }) => range.from < range.to).map(({ range, index }) => Decoration.mark({
        class: index === active ? 'uvcode-match-current' : 'uvcode-match',
      }).range(range.from, range.to)));
    }
    return value.map(transaction.changes);
  },
  provide: field => EditorView.decorations.from(field),
});

// WebKitGTK no repinta la columna fija de números de línea (position: sticky) tras un
// salto grande de scroll (resultado de búsqueda, ir a línea, Ctrl+Fin…): queda en blanco
// hasta el siguiente evento de scroll. Tras cada salto se desplaza 1 px y se vuelve, una
// vez que CodeMirror ya ha dibujado la nueva zona. Chromium (WebView2) no lo necesita.
const isWebKitOnly = typeof navigator !== 'undefined'
  && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Edg\//.test(navigator.userAgent);
const stickyGutterRepaint = isWebKitOnly ? ViewPlugin.fromClass(class {
  last: number;
  frame = 0;
  readonly listener = () => this.onScroll();
  constructor(readonly view: EditorView) {
    this.last = view.scrollDOM.scrollTop;
    view.scrollDOM.addEventListener('scroll', this.listener, { passive: true });
  }
  onScroll() {
    const scroller = this.view.scrollDOM, top = scroller.scrollTop;
    const jump = Math.abs(top - this.last) > scroller.clientHeight;
    this.last = top;
    if (!jump) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.frame = requestAnimationFrame(() => {
        const step = scroller.scrollTop > 0 ? -1 : 1;
        scroller.scrollTop += step;
        scroller.scrollTop -= step;
      });
    });
  }
  destroy() {
    cancelAnimationFrame(this.frame);
    this.view.scrollDOM.removeEventListener('scroll', this.listener);
  }
}) : [];

export function editor(parent: HTMLElement, doc: string, syntax: Extension, theme: Theme, wrap: boolean, update: (value: ViewUpdate) => void) {
  const language = new Compartment(), scheme = new Compartment(), wrapping = new Compartment();
  const themeExtension = (theme: Theme) => EditorView.theme({}, { dark: theme === 'dark' });
  const wrapExtension = (wrap: boolean) => wrap ? EditorView.lineWrapping : [];
  const editor = new EditorView({
    parent, state: EditorState.create({ doc, extensions: [
      EditorState.tabSize.of(2), indentUnit.of('  '), lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(),
      bracketMatching(), drawSelection(), history(), searchMarks, highlightSelectionMatches(), stickyGutterRepaint,
      foldGutter({ openText: '⌄', closedText: '›', markerDOM(open) {
        const node = document.createElement('span');
        node.textContent = open ? '⌄' : '›';
        node.title = open ? 'Plegar bloque' : 'Desplegar bloque';
        return node;
      } }),
      EditorState.phrases.of({ 'Fold line': 'Plegar bloque', 'Unfold line': 'Desplegar bloque',
        'folded code': 'Código plegado', 'unfold': 'Desplegar', 'to': 'a', 'Control character': 'Carácter de control' }),
      language.of(syntax), scheme.of(themeExtension(theme)), wrapping.of(wrapExtension(wrap)),
      syntaxHighlighting(color), keymap.of([indentWithTab, ...foldKeymap, ...historyKeymap, ...defaultKeymap]),
      EditorView.contentAttributes.of({ 'aria-label': 'Editor de código', spellcheck: 'false', autocapitalize: 'off' }),
      EditorView.updateListener.of(update),
    ] }),
  });
  return {
    view: editor,
    setLanguage(syntax: Extension) { editor.dispatch({ effects: language.reconfigure(syntax) }); },
    setTheme(theme: Theme) { editor.dispatch({ effects: scheme.reconfigure(themeExtension(theme)) }); },
    setWrap(wrap: boolean) { editor.dispatch({ effects: wrapping.reconfigure(wrapExtension(wrap)) }); },
  };
}

export function paintMatches(view: EditorView, matches: Match[], active: number) {
  view.dispatch({ effects: markMatches.of({ matches, active }) });
}
export function reveal(view: EditorView, from: number, to = from, focus = false) {
  view.dispatch({ selection: { anchor: from, head: to } });
  if (focus) view.focus();
  view.requestMeasure({
    read(current) { return current.lineBlockAt(from).top; },
    write(top, current) {
      current.scrollDOM.scrollTop = Math.max(0, top - current.scrollDOM.clientHeight * 0.3);
      current.requestMeasure({
        read(view) { return { caret: view.coordsAtPos(from), scroll: view.scrollDOM.getBoundingClientRect() }; },
        write({ caret, scroll }, view) {
          if (!caret) return;
          const inset = view.dom.querySelector('.cm-gutters')?.getBoundingClientRect().width ?? 0;
          if (caret.left < scroll.left + inset + 8) view.scrollDOM.scrollLeft += caret.left - scroll.left - inset - 16;
          else if (caret.right > scroll.right - 20) view.scrollDOM.scrollLeft += caret.right - scroll.right + 30;
        },
      });
    },
  });
}
