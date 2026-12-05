import type { Presentation, Slide } from './pptx-parser';
import { serialize, xml } from './xml';
import type { Transition } from './presenter';

type SlideSnapshot = Omit<Slide,'doc'|'rels'> & { doc: string; rels: string };
type Snapshot = { slides: SlideSnapshot[]; active: number; revision: number };
export class History {
  private before: Snapshot[] = [];
  private after: Snapshot[] = [];
  private revision = 0;
  private sequence = 0;
  saved = 0;

  get version() { return this.revision; }
  get dirty() { return this.revision !== this.saved; }
  get canUndo() { return this.before.length > 0; }
  get canRedo() { return this.after.length > 0; }

  capture(deck: Presentation, active: number): Snapshot {
    return { slides:deck.slides.map(slide => ({ ...slide,doc:serialize(slide.doc),rels:serialize(slide.rels) })),
      active,revision:this.revision };
  }
  change(snapshot: Snapshot) {
    this.before.push(snapshot);
    if (this.before.length > 40) this.before.shift();
    this.after = [];
    this.revision = ++this.sequence;
  }
  shift(deck: Presentation, active: number, redo: boolean) {
    const source = redo ? this.after : this.before;
    const dest = redo ? this.before : this.after;
    const state = source.pop();
    if (!state) return undefined;
    dest.push(this.capture(deck,active));
    this.revision = state.revision;
    deck.slides = state.slides.map(slide => ({ ...slide,doc:xml(slide.doc),rels:xml(slide.rels) }));
    return state.active;
  }
}

export type DocumentState = { zoom: number; slideIndex: number; autoSeconds: number; loop: boolean; transition: Transition };
const stateKey = 'uvpptx:docState';
const defaultState: DocumentState = { zoom:0,slideIndex:0,autoSeconds:5,loop:false,transition:'fade' };
function readAll(): [string,DocumentState][] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(stateKey) ?? '[]');
    return Array.isArray(items) ? items.filter(item => Array.isArray(item) && typeof item[0] === 'string' &&
      item[1] && typeof item[1] === 'object').slice(0,40) : [];
  } catch { return []; }
}
export function readState(path: string): DocumentState {
  const prior = readAll().find(entry => entry[0] === path)?.[1];
  if (!prior) return { ...defaultState };
  return {
    zoom: Number.isFinite(prior.zoom) && prior.zoom >= 50 && prior.zoom <= 200 ? prior.zoom : 0,
    slideIndex: Number.isInteger(prior.slideIndex) && prior.slideIndex >= 0 ? prior.slideIndex : 0,
    autoSeconds: Number.isFinite(prior.autoSeconds) && prior.autoSeconds >= 1 && prior.autoSeconds <= 3600 ? prior.autoSeconds : 5,
    loop: prior.loop === true,
    transition: prior.transition === 'slide' || prior.transition === 'none' ? prior.transition : 'fade',
  };
}
export function writeState(path: string,state: DocumentState) {
  try {
    const items = [[path,state],...readAll().filter(entry => entry[0] !== path)].slice(0,40);
    localStorage.setItem(stateKey,JSON.stringify(items));
  } catch { /* La sesión se puede usar sin almacenamiento. */ }
}
