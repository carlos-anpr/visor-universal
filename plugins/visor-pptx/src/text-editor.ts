import {
  applyTextFormat, caret, collapsed, deletionSelection, domToParagraphs, readSelection, replaceSelection,
  restoreSelection, runAt, visibleFormat, writeParagraphs, type SelectionPoints, type TextFormat,
} from './rich-text';
import { child, children } from './xml';

export class TextEditor {
  selection?: SelectionPoints;
  private composing = false;

  constructor(readonly dom: HTMLElement, readonly body: Element, private render: () => HTMLElement,
    private commit: (write: () => void, group?: string) => void,
    private refresh: () => void, private boundary: () => void) {
    dom.contentEditable = 'true';
    dom.spellcheck = false;
    dom.setAttribute('role','textbox');
    dom.setAttribute('aria-multiline','true');
    dom.addEventListener('beforeinput',this.beforeInput);
    dom.addEventListener('input',event => {
      if (!(event as InputEvent).isComposing && !this.composing) this.syncNative();
    });
    dom.addEventListener('compositionstart',() => {
      this.boundary();
      this.composing = true;
    });
    dom.addEventListener('compositionend',() => {
      this.composing = false;
      this.syncNative();
    });
    dom.addEventListener('paste',event => {
      if (!event.clipboardData) return;
      event.preventDefault();
      this.insert(event.clipboardData.getData('text/plain'));
    });
    dom.addEventListener('dragover',event => event.preventDefault());
    dom.addEventListener('drop',event => {
      event.preventDefault();
      if (event.dataTransfer?.types.includes('text/plain')) this.insert(event.dataTransfer.getData('text/plain'));
    });
    dom.addEventListener('pointerdown',this.boundary);
    dom.addEventListener('keydown',event => {
      if (/^(Arrow|Page|Home|End|Tab)/.test(event.key)) this.boundary();
    });
  }

  remember() {
    const selection = readSelection(this.dom);
    if (selection) this.selection = selection;
  }

  private read() { return domToParagraphs(this.dom,children(this.body,'p')); }

  formatAtCursor(): TextFormat {
    const point = this.selection?.focus;
    if (!point) return {};
    const block = this.dom.children[point.paragraph];
    if (!(block instanceof HTMLElement)) return {};
    let offset = point.offset;
    let run: HTMLElement = block;
    const selection = this.dom.ownerDocument.getSelection();
    const focus = selection?.focusNode;
    const focusElement = focus instanceof Element ? focus : focus?.parentElement;
    const span = focusElement?.closest<HTMLElement>('span:not(.uvppt-bullet)');
    if (span && block.contains(span)) run = span;
    else {
      for (const candidate of block.children) {
        if (!(candidate instanceof HTMLElement) || candidate.classList.contains('uvppt-bullet')) continue;
        const length = candidate.tagName === 'BR' ? 1 : candidate.textContent?.length ?? 0;
        if (candidate.tagName !== 'BR' && length) {
          run = candidate;
          if (offset <= length) break;
        }
        offset -= length;
      }
    }
    const align = {center:'ctr',right:'r',end:'r',justify:'just',left:'l',start:'l'}[block.style.textAlign] ?? 'l';
    return { ...visibleFormat(run),align,bullet:!!block.querySelector('.uvppt-bullet') };
  }

  apply(format: TextFormat) {
    this.remember();
    if (!this.selection || this.composing) return;
    const paragraphs = this.read();
    applyTextFormat(paragraphs,this.selection,format);
    this.write(paragraphs,this.selection,true);
  }

  flush() {
    if (!this.composing) return;
    this.composing = false;
    this.syncNative();
  }

  private write(paragraphs: ReturnType<TextEditor['read']>, where: SelectionPoints | undefined,
    focus: boolean, group?: string) {
    const candidate = this.body.cloneNode(true) as Element;
    writeParagraphs(candidate,paragraphs);
    if (candidate.isEqualNode(this.body)) return;
    this.commit(() => {
      for (const paragraph of children(this.body,'p')) paragraph.remove();
      this.body.append(...children(candidate,'p'));
    },group);
    this.dom.replaceChildren(...this.render().childNodes);
    this.selection = where;
    if (where && (focus || this.dom === document.activeElement)) restoreSelection(this.dom,where,focus);
    this.refresh();
  }

  private position(target?: StaticRange) {
    return readSelection(this.dom,target) ?? this.selection ?? caret({paragraph:0,offset:0});
  }

  private syncNative() {
    const paragraphs = this.read();
    this.write(paragraphs,this.position(),false);
  }

  private insert(text: string, group?: string, target?: StaticRange, soft = false) {
    const paragraphs = this.read();
    const selection = this.position(target);
    const start = paragraphs[selection.focus.paragraph];
    const currentRun = collapsed(selection) ? runAt(start,selection.focus.offset,selection.focus.forward) : undefined;
    const ending = collapsed(selection) && !currentRun ? child(start.source,'endParaRPr') : undefined;
    const format = ending ? {source:ending,text:'',kind:'text' as const} : undefined;
    const updated = replaceSelection(paragraphs,selection,text,soft,format);
    this.write(paragraphs,updated,true,group);
  }

  private beforeInput = (event: InputEvent) => {
    if (event.isComposing || this.composing) return;
    switch (event.inputType) {
      case 'insertText':
      case 'insertReplacementText': {
        if (event.data === null && !event.dataTransfer) return;
        event.preventDefault();
        const text = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
        if (text) this.insert(text,event.inputType === 'insertText' && !/[\r\n]/.test(text) ? 'typing' : undefined,
          event.inputType === 'insertReplacementText' ? event.getTargetRanges()[0] : undefined);
        break;
      }
      case 'insertParagraph':
      case 'insertLineBreak':
        event.preventDefault();
        this.insert('\n',undefined,undefined,event.inputType === 'insertLineBreak');
        break;
      case 'insertFromPaste':
      case 'insertFromDrop':
      case 'insertFromYank':
        event.preventDefault();
        if (event.dataTransfer?.types.includes('text/plain')) this.insert(event.dataTransfer.getData('text/plain'));
        break;
      case 'deleteContentBackward':
      case 'deleteContentForward':
      case 'deleteWordBackward':
      case 'deleteWordForward':
      case 'deleteByCut':
      case 'deleteByDrag': {
        event.preventDefault();
        const selected = this.position();
        const paragraphs = this.read();
        const key = event.inputType;
        const range = key.startsWith('deleteBy') ? selected :
          deletionSelection(paragraphs,selected,key.endsWith('Backward'),key.startsWith('deleteWord'));
        if (collapsed(range)) break;
        this.write(paragraphs,replaceSelection(paragraphs,range,''),true,collapsed(selected) ? key : undefined);
        break;
      }
      default:
        if (event.inputType.startsWith('format') || event.inputType.startsWith('history')) event.preventDefault();
    }
  };
}
