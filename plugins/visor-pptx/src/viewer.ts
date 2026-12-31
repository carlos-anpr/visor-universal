import type { PluginHostContext, PluginInstance } from '../../../ui/src/types';
import { button, fitCanvas, select } from './controls';
import { exportHtml, printSlides } from './output';
import { addPicture, addTextBox, insertSlide, writeText } from './pptx-edit';
import { disposeImages, hidden, imageType, parsePresentation, shapeTree, textOf, type Presentation, type Slide } from './pptx-parser';
import { savePresentation } from './pptx-saver';
import { wheelPager } from './wheel-pager';
import { presentationControls, Presenter, type ShowSettings } from './presenter';
import { html, place, positionOf, renderSlide, scaleOf, transformOf } from './slide-renderer';
import { restoreSelection, type TextFormat } from './rich-text';
import { loadOfficeFonts } from './office-fonts';
import { TextEditor } from './text-editor';
import { History, readState, writeState } from './workspace';
import { attr, child, descendants, element } from './xml';

const pptxFilter = [{ name:'Presentación PowerPoint',extensions:['pptx'] }];
const imageFilter = [{ name:'Imágenes',extensions:['png','jpg','jpeg','gif','svg','webp'] }];
const htmlFilter = [{ name:'Documento HTML',extensions:['html'] }];
const stem = (name: string) => name.replace(/\.[^.]+$/,'');
const extensionOf = (path: string) => path.split('.').pop()?.toLowerCase();
const targetName = (path: string, ext: string) => extensionOf(path) === ext ? path : path+'.'+ext;
const textBodies = (slide: Slide) => descendants(shapeTree(slide.doc),'txBody');
const escapeRegex = (value: string) => value.replace(/[|\\{}()[\]^$+*?.]/g,'\\$&');

class Viewer implements PluginInstance {
  private root = html('section','viewer');
  private toolbar = html('div','toolbar');
  private editbar = html('div','editbar');
  private searchbar = html('div','searchbar');
  private side = html('aside','sidebar');
  private thumbs = html('div','thumbs');
  private sorter = html('div','sorter');
  private stage = html('div','stage');
  private stageInner = html('div','stage-inner');
  private frame = html('div','frame');
  private notesPanel = html('div','notes-panel');
  private notes = html('textarea','notes');
  private main = html('div','main');
  private query = html('input','input');
  private replacement = html('input','input');
  private counter = html('output','search-count');
  private zoomSelect = select('Zoom',[['0','Ajustar'],...[50,75,100,125,150,175,200].map(n => [String(n),n+' %'] as [string,string])]);
  private resize = new ResizeObserver(() => this.fit());
  private lazy = new IntersectionObserver(entries => this.loadPreviews(entries),{rootMargin:'220px'});
  private previewResize = new ResizeObserver(entries => {
    for (const {target,contentRect} of entries) {
      const frame = target.firstElementChild as HTMLElement | null;
      const canvas = frame?.firstElementChild as HTMLElement | null;
      if (frame && canvas) fitCanvas(frame,canvas,this.deck.width,this.deck.height,contentRect.width/this.deck.width);
    }
  });
  private listeners = new AbortController();
  private history = new History();
  private show: ShowSettings;
  private presenter: Presenter;
  private showControls;
  private active: number;
  private zoom: number;
  private editing = false;
  private sidebarOpen = true;
  private sorterOpen = false;
  private notesOpen = false;
  private disposed = false;
  private saving?: Promise<boolean>;
  private printing = false;
  private selected?: { shape: Element; body?: Element; dom: HTMLElement };
  private move?: HTMLButtonElement;
  private activeText?: TextEditor;
  private editors = new Map<Element,TextEditor>();
  private formatButtons = new Map<'bold'|'italic'|'underline'|'bullet',HTMLButtonElement>();
  private fontSize = html('input','input');
  private fontColor = html('input','input');
  private textAlignment = select('Alineación',[['','Alinear'],['l','Izq.'],['ctr','Centro'],['r','Der.'],['just','Justificar']]);
  private editGroup?: {editor:TextEditor; kind:string; until:number};
  private previewFrame = 0;
  private previewDirty = new Set<Slide>();
  private notesBefore?: ReturnType<History['capture']>;
  private searchIndex = -1;
  private matches: { index: number; body?: Element; offset: number; text: string }[] = [];
  private previewSlides = new Map<Element,Slide>();
  private shapeDoms = new Map<Element,HTMLElement>();
  private textDoms = new Map<Element,HTMLElement>();
  private sidebarButton;
  private sorterButton;
  private notesButton;
  private editButton;
  private undoButton;
  private redoButton;
  private canvas?: HTMLElement;

  constructor(private container: HTMLElement,private host: PluginHostContext,private deck: Presentation) {
    const state = readState(host.filePath);
    this.active = Math.min(state.slideIndex,deck.slides.length-1);
    this.zoom = state.zoom;
    this.show = { playing:false,seconds:state.autoSeconds,loop:state.loop,transition:state.transition };
    this.presenter = new Presenter(deck,this.show,this.updateShow,index => {
      if (!this.disposed) this.go(index,true);
    });
    this.showControls = presentationControls(this.show,this.updateShow);
    this.sidebarButton = button('Miniaturas',() => {
      this.sidebarOpen = !this.sidebarOpen;
      this.layout();
    },'panel',true);
    this.sorterButton = button('Clasificador',() => this.toggleSorter(),'grid',true);
    this.notesButton = button('Notas del orador',() => {
      this.finishEdits();
      this.notesOpen = !this.notesOpen;
      this.layout();
      if (this.notesOpen) this.notes.focus({preventScroll:true});
    },'notes',true);
    this.editButton = button('Editar',() => this.setEditing(!this.editing),'edit');
    this.undoButton = button('Deshacer',() => this.undo(false),'undo',true);
    this.redoButton = button('Rehacer',() => this.undo(true),'redo',true);
    this.build();
  }

  private build() {
    this.root.tabIndex = -1;
    this.root.setAttribute('aria-label','Visor PowerPoint');
    this.root.dataset.theme = this.host.theme;
    const present = button('Presentar',() => this.present(false),'play');
    present.classList.add('uvppt-primary');
    present.title = 'Presentar desde el inicio (F5)';
    const from = button('Desde actual',() => this.present(true));
    from.title = 'Presentar desde la actual (Mayús+F5)';
    const left = this.group(this.sidebarButton,this.sorterButton,this.notesButton);
    const files = html('details','file-menu');
    const summary = html('summary','button');
    summary.textContent = 'Archivo';
    const options = html('div','menu-options');
    options.append(
      button('Guardar',() => this.run(() => this.save()),'save'),
      button('Guardar como…',() => this.run(() => this.saveAs())),
      button('Imprimir',() => this.run(() => this.print()),'print'),
      button('Exportar a HTML',() => this.run(() => this.export()),'export'),
    );
    options.addEventListener('click',() => { files.open = false; });
    files.append(summary,options);
    this.toolbar.append(left,this.group(present,from),this.group(this.editButton,
      button('Buscar',() => this.openSearch(false),'find',true),files),this.showControls.root,this.zoomSelect);
    this.zoomSelect.addEventListener('change',() => this.setZoom(Number(this.zoomSelect.value)));
    this.stageInner.append(this.frame);
    this.stage.append(this.stageInner);
    this.stage.tabIndex = 0;
    this.stage.setAttribute('aria-label','Diapositiva actual');
    const pager = wheelPager();
    let scrolled = 0;
    this.stage.addEventListener('scroll',() => { scrolled = performance.now(); });
    this.stage.addEventListener('wheel',event => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        this.changeZoom(event.deltaY < 0 ? 1 : -1);
        return;
      }
      if (event.shiftKey || this.saving) return;
      // Con zoom, la rueda recorre primero la diapositiva; al llegar al borde y volver a girar, pasa a la siguiente.
      const down = event.deltaY > 0, room = this.stage.scrollHeight-this.stage.clientHeight, top = this.stage.scrollTop;
      if (room > 1 && (down ? top < room-1 : top > 1)) return;
      event.preventDefault();
      const step = pager(event), next = this.active+step;
      if (!step || next < 0 || next >= this.deck.slides.length || room > 1 && performance.now()-scrolled < 250) return;
      this.go(next);
      this.stage.scrollTop = down ? 0 : this.stage.scrollHeight;
      scrolled = 0;
    },{passive:false});
    this.stage.addEventListener('pointerdown',event => {
      if (this.editing && event.target instanceof Element && !event.target.closest('.uvppt-shape')) this.deselect();
    });
    this.side.setAttribute('aria-label','Miniaturas de diapositivas');
    const sideTitle = html('div','panel-title');
    sideTitle.textContent = 'Diapositivas';
    const add = button('Nueva diapositiva',() => this.organize('new',this.active),'plus');
    add.classList.add('uvppt-add-slide');
    this.side.append(sideTitle,this.thumbs,add);
    this.sorter.setAttribute('aria-label','Clasificador de diapositivas');
    const notesLabel = html('label','panel-title');
    notesLabel.textContent = 'Notas del orador';
    this.notes.setAttribute('aria-label','Notas del orador');
    this.notes.placeholder = 'Escribe las notas de esta diapositiva…';
    this.notes.addEventListener('input',() => {
      if (!this.notesBefore) this.notesBefore = this.history.capture(this.deck,this.active);
      this.host.setDirty(true);
    });
    this.notes.addEventListener('blur',() => this.commitNotes());
    notesLabel.append(this.notes);
    this.notesPanel.append(notesLabel);
    this.main.append(this.stage,this.sorter,this.notesPanel);
    const workspace = html('div','workspace');
    workspace.append(this.side,this.main);
    this.buildEditbar();
    this.buildSearchbar();
    this.root.append(this.toolbar,this.editbar,this.searchbar,workspace);
    this.container.replaceChildren(this.root);
    this.resize.observe(this.stage);
    document.addEventListener('keydown',this.key,{capture:true,signal:this.listeners.signal});
    document.addEventListener('selectionchange',() => {
      if (!this.activeText) return;
      this.activeText.remember();
      this.syncEditbar();
    },{signal:this.listeners.signal});
    this.showControls.sync();
    this.searchbar.hidden = true;
    this.layout();
    this.redraw();
    this.persist();
  }

  private group(...items: HTMLElement[]) {
    const group = html('div','group-controls');
    group.append(...items);
    return group;
  }

  private buildEditbar() {
    const format = (label: string,key: 'bold'|'italic'|'underline'|'bullet',glyph: string) => {
      const control = button(label,() => {
        const editor = this.activeText;
        if (!editor) return;
        editor.apply({[key]:!editor.formatAtCursor()[key]});
      },undefined,true);
      control.textContent = glyph;
      control.classList.add('uvppt-format-'+key);
      control.addEventListener('mousedown',event => event.preventDefault());
      this.formatButtons.set(key,control);
      return control;
    };
    const size = this.fontSize;
    size.type = 'number';
    size.min = '1';
    size.max = '400';
    size.step = '0.01';
    size.placeholder = 'pt';
    size.title = 'Tamaño de fuente (pt)';
    size.setAttribute('aria-label',size.title);
    size.addEventListener('change',() => {
      if (size.value && size.checkValidity()) this.activeText?.apply({sizePt:Number(size.value)});
    });
    size.addEventListener('keydown',event => {
      if (event.key === 'Enter' && size.value && size.checkValidity()) {
        event.preventDefault();
        this.activeText?.apply({sizePt:Number(size.value)});
      }
    });
    const color = this.fontColor;
    color.type = 'color';
    color.title = 'Color de texto';
    color.setAttribute('aria-label',color.title);
    color.addEventListener('change',() => this.activeText?.apply({color:color.value}));
    const alignment = this.textAlignment;
    alignment.addEventListener('change',() => {
      if (alignment.value) this.activeText?.apply({align:alignment.value});
    });
    this.editbar.append(this.group(
      button('Cuadro de texto',() => this.addText(),'plus'),
      button('Imagen',() => this.run(() => this.addImage()),'image'),
      button('Eliminar selección',() => this.deleteSelection(),'trash',true),
    ),this.group(format('Negrita','bold','N'),format('Cursiva','italic','C'),
      format('Subrayado','underline','S'),size,color,alignment,format('Viñeta','bullet','•')),
    this.group(this.undoButton,this.redoButton),button('Cerrar (×)',() => this.setEditing(false),'close'));
    this.syncEditbar();
  }

  private syncEditbar() {
    const style: TextFormat = this.activeText?.formatAtCursor() ?? {};
    for (const [key,control] of this.formatButtons) {
      control.disabled = !this.activeText?.selection;
      control.setAttribute('aria-pressed',String(!!style[key]));
    }
    for (const control of [this.fontSize,this.fontColor,this.textAlignment]) control.disabled = !this.activeText?.selection;
    if (document.activeElement !== this.fontSize) this.fontSize.value = style.sizePt !== undefined ? String(style.sizePt) : '';
    if (document.activeElement !== this.fontColor) this.fontColor.value = style.color ?? '#000000';
    if (document.activeElement !== this.textAlignment) this.textAlignment.value = style.align ?? '';
  }

  private buildSearchbar() {
    this.query.type = 'search';
    this.query.placeholder = 'Buscar texto';
    this.query.setAttribute('aria-label','Buscar texto');
    this.query.addEventListener('input',() => {
      this.searchIndex = -1;
      this.findMatches();
      if (this.matches.length) this.navigateSearch(1);
    });
    this.query.addEventListener('keydown',event => {
      if (event.key === 'Enter') { event.preventDefault(); this.navigateSearch(event.shiftKey ? -1 : 1); }
    });
    this.replacement.placeholder = 'Reemplazar por';
    this.replacement.setAttribute('aria-label','Reemplazar por');
    const replaceControls = this.group(this.replacement,
      button('Reemplazar',() => this.replace(false)),button('Reemplazar todo',() => this.replace(true)));
    replaceControls.dataset.replace = 'true';
    this.counter.setAttribute('aria-live','polite');
    this.searchbar.append(this.query,this.counter,button('Coincidencia anterior',() => this.navigateSearch(-1),'up',true),
      button('Coincidencia siguiente',() => this.navigateSearch(1),'down',true),replaceControls,
      button('Cerrar búsqueda',() => this.closeSearch(),'close',true));
  }

  private layout() {
    this.side.hidden = !this.sidebarOpen || this.sorterOpen;
    this.sorter.hidden = !this.sorterOpen;
    this.stage.hidden = this.sorterOpen;
    this.notesPanel.hidden = !this.notesOpen || this.sorterOpen;
    this.editbar.hidden = !this.editing;
    this.sidebarButton.setAttribute('aria-pressed',String(this.sidebarOpen));
    this.sorterButton.setAttribute('aria-pressed',String(this.sorterOpen));
    this.notesButton.setAttribute('aria-pressed',String(this.notesOpen));
    this.editButton.setAttribute('aria-pressed',String(this.editing));
    this.fit();
  }

  private fit() {
    if (!this.canvas || this.stage.hidden || this.stage.clientWidth < 1 || this.stage.clientHeight < 1) return;
    const fit = Math.max(.02,Math.min((this.stage.clientWidth-48)/this.deck.width,(this.stage.clientHeight-48)/this.deck.height));
    fitCanvas(this.frame,this.canvas,this.deck.width,this.deck.height,this.zoom ? this.zoom/100 : fit);
  }

  private persist() {
    writeState(this.host.filePath,{zoom:this.zoom,slideIndex:this.active,autoSeconds:this.show.seconds,
      loop:this.show.loop,transition:this.show.transition});
  }

  private status() {
    this.host.setStatus({left:'Diapositiva '+(this.active+1)+' de '+this.deck.slides.length,
      center:hidden(this.slide) ? 'Oculta en presentación' : '',
      right:this.zoom ? this.zoom+' %' : 'Ajustar'});
    if (this.zoomSelect.value !== String(this.zoom)) {
      const option = this.zoomSelect.querySelector('[data-custom]');
      option?.remove();
      if (![...this.zoomSelect.options].some(item => item.value === String(this.zoom))) {
        const custom = html('option');
        custom.dataset.custom = 'true';
        custom.value = String(this.zoom);
        custom.textContent = this.zoom+' %';
        this.zoomSelect.append(custom);
      }
      this.zoomSelect.value = String(this.zoom);
    }
  }
  private get slide() { return this.deck.slides[this.active]; }

  private setZoom(zoom: number) {
    this.zoom = zoom ? Math.min(200,Math.max(50,zoom)) : 0;
    this.fit();
    this.status();
    this.persist();
  }
  private changeZoom(delta: number) {
    const current = this.zoom || Math.round(parseFloat(this.frame.style.width)/this.deck.width*100) || 100;
    this.setZoom(current+delta*10);
  }

  private loadPreviews(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const slide = this.previewSlides.get(entry.target);
      if (!slide) continue;
      this.lazy.unobserve(entry.target);
      const frame = html('div','frame');
      const canvas = renderSlide(this.deck,slide);
      frame.append(canvas);
      entry.target.replaceChildren(frame);
      this.previewResize.observe(entry.target);
      fitCanvas(frame,canvas,this.deck.width,this.deck.height,entry.target.clientWidth/this.deck.width);
    }
  }

  private refreshPreviews() {
    const scroll = [this.thumbs.scrollTop,this.sorter.scrollTop];
    this.lazy.disconnect();
    this.previewResize.disconnect();
    this.previewSlides.clear();
    const thumbnails = document.createDocumentFragment(), cards = document.createDocumentFragment();
    this.deck.slides.forEach((slide,index) => {
      const build = (sorter: boolean) => {
        const item = html('div','preview-item');
        item.dataset.index = String(index);
        const label = String(index+1);
        const pick = button('Diapositiva '+label+(hidden(slide) ? ' (oculta)' : ''),() => this.go(index,sorter),undefined,true);
        pick.classList.add('uvppt-preview-button');
        const preview = html('div','preview');
        preview.setAttribute('aria-hidden','true');
        preview.style.aspectRatio = this.deck.width+' / '+this.deck.height;
        const number = html('span','slide-num');
        number.textContent = label;
        if (hidden(slide)) number.textContent += ' · Oculta';
        pick.append(preview,number);
        item.append(pick);
        this.previewSlides.set(preview,slide);
        this.lazy.observe(preview);
        if (!sorter) {
          const actions = html('div','thumb-actions');
          const commands = [
            ['Duplicar','duplicate'],['Subir','up'],['Bajar','down'],
            [hidden(slide) ? 'Mostrar en presentación' : 'Ocultar en presentación',hidden(slide) ? 'show' : 'hide'],['Eliminar','trash'],
          ];
          commands.forEach(([name,icon],i) => {
            const action = button(name,() => this.organize(['duplicate','up','down','hide','delete'][i],index),icon,true);
            action.disabled = (i === 1 && index === 0) || (i === 2 && index === this.deck.slides.length-1) ||
              (i === 4 && this.deck.slides.length === 1);
            actions.append(action);
          });
          item.append(actions);
        }
        return item;
      };
      thumbnails.append(build(false));
      cards.append(build(true));
    });
    this.thumbs.replaceChildren(thumbnails);
    this.sorter.replaceChildren(cards);
    this.thumbs.scrollTop = scroll[0];
    this.sorter.scrollTop = scroll[1];
    this.markCurrent();
  }

  private markCurrent() {
    for (const list of [this.thumbs,this.sorter]) {
      const previous = list.querySelector('[aria-current]');
      previous?.removeAttribute('aria-current');
      const current = list.querySelector<HTMLElement>('[data-index="'+this.active+'"] > button');
      current?.setAttribute('aria-current','true');
      if (list === this.thumbs && this.sidebarOpen && !this.sorterOpen && current) {
        const bounds = list.getBoundingClientRect(), selected = current.getBoundingClientRect();
        if (selected.top < bounds.top) list.scrollTop += selected.top-bounds.top-6;
        else if (selected.bottom > bounds.bottom) list.scrollTop += selected.bottom-bounds.bottom+6;
      }
    }
  }

  private renderCurrent(shape?: Element,body?: Element,focus = false) {
    this.deselect();
    this.shapeDoms.clear();
    this.textDoms.clear();
    this.editors.clear();
    this.canvas = renderSlide(this.deck,this.slide,{
      onText:(node,dom,owner,redraw) => {
        this.textDoms.set(node,dom);
        if (this.editing) this.setupText(node,dom,owner,redraw);
      },
      onShape:(node,dom) => {
        this.shapeDoms.set(node,dom);
        if (this.editing) {
          dom.classList.add('uvppt-editable-shape');
          dom.addEventListener('pointerdown',event => {
            if (event.target instanceof Element && !event.target.closest('.uvppt-textbox,.uvppt-move')) this.selectShape(node);
          });
        }
      },
    });
    this.frame.replaceChildren(this.canvas);
    this.fit();
    if (shape) this.selectShape(shape,body);
    if (focus && body) this.textDoms.get(body)?.focus({preventScroll:true});
    this.markMatch();
  }

  private redraw() {
    this.notes.value = this.slide.notes;
    this.refreshPreviews();
    this.renderCurrent();
    this.status();
    this.findMatches();
  }

  private go(index: number, closeSorter = false) {
    this.finishEdits();
    this.active = Math.min(this.deck.slides.length-1,Math.max(0,index));
    if (closeSorter) this.sorterOpen = false;
    this.notes.value = this.slide.notes;
    this.layout();
    this.renderCurrent();
    this.markCurrent();
    this.status();
    this.persist();
  }

  private toggleSorter() {
    this.finishEdits();
    this.sorterOpen = !this.sorterOpen;
    if (this.sorterOpen) this.editing = false;
    this.layout();
    this.renderCurrent();
    this.markCurrent();
  }

  private setEditing(enabled: boolean) {
    this.finishEdits();
    this.editing = enabled;
    if (enabled) this.sorterOpen = false;
    this.layout();
    this.renderCurrent();
    this.updateHistory();
  }

  private selectShape(shape: Element, body?: Element) {
    const dom = this.shapeDoms.get(shape);
    if (!dom) return;
    this.deselect();
    this.selected = {shape,body:body ?? child(shape,'txBody'),dom};
    dom.classList.add('uvppt-selected');
    this.move = button('Mover selección',() => undefined,undefined,true);
    this.move.classList.add('uvppt-move');
    this.move.textContent = '✥';
    this.move.addEventListener('pointerdown',event => this.drag(event,shape,dom,this.move!));
    this.move.addEventListener('keydown',event => {
      const offset: Record<string,[number,number]> = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if (!Object.hasOwn(offset,event.key)) return;
      event.preventDefault();
      const [x,y] = offset[event.key];
      const origin = positionOf(shape,dom), step = event.shiftKey ? 95250 : 9525;
      this.moveShape(shape,dom,origin.x+x*step,origin.y+y*step);
    });
    dom.append(this.move);
  }

  private deselect() {
    this.activeText?.dom.classList.remove('uvppt-editing-active');
    this.activeText = undefined;
    this.editGroup = undefined;
    this.syncEditbar();
    this.move?.remove();
    this.move = undefined;
    this.selected?.dom.classList.remove('uvppt-selected');
    this.selected = undefined;
  }

  private drag(event: PointerEvent,shape: Element,dom: HTMLElement,handle: HTMLButtonElement) {
    if (event.button !== 0) return;
    this.finishEdits();
    event.preventDefault();
    let matrix = new DOMMatrix();
    for (let parent = dom.parentElement; parent && parent !== this.frame; parent = parent.parentElement) {
      const computed = getComputedStyle(parent).transform;
      if (computed !== 'none') matrix = new DOMMatrix(computed).multiply(matrix);
    }
    const inverse = matrix.inverse(), scale = scaleOf(dom);
    const origin = positionOf(shape,dom);
    const point = (pointer: PointerEvent) => {
      const dx = pointer.clientX-event.clientX, dy = pointer.clientY-event.clientY;
      return {x:Math.round(origin.x+(inverse.a*dx+inverse.c*dy)/scale.x*9525),
        y:Math.round(origin.y+(inverse.b*dx+inverse.d*dy)/scale.y*9525)};
    };
    const signal = new AbortController();
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove',pointer => {
      const pos = point(pointer);
      place(dom,pos.x,pos.y);
    },{signal:signal.signal});
    handle.addEventListener('pointerup',pointer => {
      signal.abort();
      const pos = point(pointer);
      this.moveShape(shape,dom,pos.x,pos.y,origin);
    },{once:true,signal:signal.signal});
    handle.addEventListener('lostpointercapture',() => {
      signal.abort();
      place(dom,origin.x,origin.y);
    },{once:true,signal:signal.signal});
  }

  private moveShape(shape: Element,dom: HTMLElement,x: number,y: number,origin = positionOf(shape,dom)) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || (origin.x === x && origin.y === y)) return;
    const before = this.history.capture(this.deck,this.active);
    let transform = transformOf(shape);
    if (!transform) {
      const props = child(shape,'spPr') ?? element(shape,'p:spPr');
      transform = element(props,'a:xfrm');
      props.prepend(transform);
    }
    const offset = child(transform,'off') ?? element(transform,transform.prefix+':off');
    transform.prepend(offset);
    offset.setAttribute('x',String(x));
    offset.setAttribute('y',String(y));
    if (!child(transform,'ext')) {
      const extent = element(transform,transform.prefix+':ext',{
        cx:Math.round(parseFloat(dom.style.width)*9525),cy:Math.round(parseFloat(dom.style.height)*9525),
      });
      offset.after(extent);
    }
    place(dom,x,y);
    this.slide.modified = true;
    this.changed(before);
  }

  private setupText(body: Element,dom: HTMLElement,shape: Element,redraw: () => HTMLElement) {
    const editor = new TextEditor(dom,body,redraw,
      (write,group) => this.commitText(editor,write,group),
      () => this.syncEditbar(),
      () => { this.editGroup = undefined; });
    this.editors.set(body,editor);
    dom.setAttribute('aria-label',shape.localName === 'graphicFrame' ? 'Editar celda' : 'Editar cuadro de texto');
    dom.addEventListener('focus',() => {
      this.commitNotes();
      if (this.activeText !== editor) {
        this.activeText?.flush();
        this.selectShape(shape,body);
        this.activeText = editor;
        dom.classList.add('uvppt-editing-active');
      }
      editor.remember();
      this.syncEditbar();
    });
    dom.addEventListener('blur',() => {
      editor.flush();
      this.editGroup = undefined;
    });
  }

  private commitText(editor: TextEditor,write: () => void,kind?: string) {
    const now = performance.now();
    const previous = this.editGroup;
    const coalesce = kind && previous?.editor === editor && previous.kind === kind && now <= previous.until;
    if (!coalesce) this.history.change(this.history.capture(this.deck,this.active));
    write();
    this.slide.modified = true;
    this.editGroup = kind ? {editor,kind,until:now+650} : undefined;
    this.updateHistory();
    if (this.query.value) this.findMatches();
    this.previewDirty.add(this.slide);
    if (!this.previewFrame) this.previewFrame = requestAnimationFrame(() => {
      this.previewFrame = 0;
      for (const [target,slide] of this.previewSlides) {
        if (!this.previewDirty.has(slide)) continue;
        const frame = target.firstElementChild as HTMLElement | null;
        if (!frame) continue;
        const canvas = renderSlide(this.deck,slide);
        frame.replaceChildren(canvas);
        fitCanvas(frame,canvas,this.deck.width,this.deck.height,(target as HTMLElement).clientWidth/this.deck.width);
      }
      this.previewDirty.clear();
    });
  }

  private finishEdits() {
    this.activeText?.flush();
    this.editGroup = undefined;
    this.commitNotes();
  }

  private commitNotes() {
    const before = this.notesBefore;
    if (!before) return;
    this.notesBefore = undefined;
    if (this.notes.value !== this.slide.notes) {
      this.slide.notes = this.notes.value;
      this.history.change(before);
      this.findMatches();
    }
    this.updateHistory();
  }

  private updateHistory() {
    this.host.setDirty(this.history.dirty || !!this.notesBefore);
    this.undoButton.disabled = !this.history.canUndo;
    this.redoButton.disabled = !this.history.canRedo;
  }

  private changed(before: ReturnType<History['capture']>, rebuild = false) {
    this.history.change(before);
    this.updateHistory();
    if (rebuild) this.redraw();
    else {
      this.refreshPreviews();
      this.findMatches();
      this.status();
    }
    this.persist();
  }

  private organize(command: string,index: number) {
    this.finishEdits();
    const slides = this.deck.slides, item = slides[index];
    if (!item || (command === 'delete' && slides.length <= 1)) return;
    const before = this.history.capture(this.deck,this.active);
    const previouslyActive = this.slide;
    if (command === 'new' || command === 'duplicate') {
      insertSlide(this.deck,item,command === 'duplicate');
      this.active = index+1;
    } else if (command === 'delete') {
      slides.splice(index,1);
      const remaining = slides.indexOf(previouslyActive);
      this.active = remaining < 0 ? Math.min(index,slides.length-1) : remaining;
    } else if (command === 'hide') {
      if (hidden(item)) item.doc.documentElement.removeAttribute('show');
      else item.doc.documentElement.setAttribute('show','0');
      item.modified = true;
    } else {
      const next = index+(command === 'up' ? -1 : 1);
      if (next < 0 || next >= slides.length) return;
      [slides[index],slides[next]] = [slides[next],slides[index]];
      this.active = slides.indexOf(previouslyActive);
    }
    this.changed(before,true);
  }

  private undo(redo: boolean) {
    const editor = this.activeText;
    const range = editor?.selection;
    const index = editor ? textBodies(this.slide).indexOf(editor.body) : -1;
    const shapeId = attr(this.selected && descendants(this.selected.shape,'cNvPr')[0],'id');
    const slideId = this.slide.id;
    this.finishEdits();
    const active = this.history.shift(this.deck,this.active,redo);
    if (active === undefined) return;
    this.active = active;
    this.updateHistory();
    this.redraw();
    const body = this.slide.id === slideId && textBodies(this.slide)[index];
    const shape = body && [...this.shapeDoms.keys()].find(item => item.contains(body) && attr(descendants(item,'cNvPr')[0],'id') === shapeId);
    const restored = shape && body && this.editors.get(body);
    if (restored && range) restoreSelection(restored.dom,range,true);
    this.persist();
  }

  private addText() {
    this.finishEdits();
    const before = this.history.capture(this.deck,this.active);
    const shape = addTextBox(this.deck,this.slide);
    const body = child(shape,'txBody')!;
    this.changed(before);
    this.renderCurrent(shape,body,true);
    const text = this.textDoms.get(body);
    if (text) {
      const range = document.createRange();
      range.selectNodeContents(text);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }

  private async addImage() {
    const slide = this.slide;
    const path = await this.host.pickFile(imageFilter);
    if (!path || this.disposed) return;
    const extension = extensionOf(path) ?? '';
    if (!imageType(path)) throw new Error('Elige una imagen PNG, JPEG, GIF, SVG o WebP.');
    const bytes = await this.host.readFile(path);
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)],{type:imageType(path)}));
    const probe = new Image();
    let ratio: number;
    try {
      probe.src = url;
      await probe.decode();
      ratio = probe.naturalWidth/probe.naturalHeight || 1;
    } finally { URL.revokeObjectURL(url); }
    if (this.disposed || this.saving || !this.deck.slides.includes(slide)) return;
    this.finishEdits();
    const before = this.history.capture(this.deck,this.active);
    const shape = addPicture(this.deck,slide,extension,bytes,ratio);
    this.changed(before);
    if (slide === this.slide) this.renderCurrent(shape);
  }

  private deleteSelection() {
    this.finishEdits();
    if (!this.selected) return;
    const before = this.history.capture(this.deck,this.active);
    this.selected.shape.remove();
    this.slide.modified = true;
    this.changed(before);
    this.renderCurrent();
  }

  private openSearch(replace: boolean) {
    this.finishEdits();
    this.searchbar.hidden = false;
    this.searchbar.querySelector<HTMLElement>('[data-replace]')!.hidden = !replace;
    this.query.focus({preventScroll:true});
    this.query.select();
    this.findMatches();
    if (this.searchIndex < 0 && this.matches.length) this.navigateSearch(1);
  }
  private closeSearch() {
    this.searchbar.hidden = true;
    this.markMatch();
    this.stage.focus({preventScroll:true});
  }
  private findMatches() {
    const matches: Viewer['matches'] = [];
    if (this.query.value) {
      const expr = new RegExp(escapeRegex(this.query.value),'giu');
      this.deck.slides.forEach((slide,index) => {
        for (const body of textBodies(slide)) {
          for (const match of textOf(body).matchAll(expr)) matches.push({index,body,offset:match.index,text:match[0]});
        }
        for (const match of slide.notes.matchAll(expr)) matches.push({index,offset:match.index,text:match[0]});
      });
    }
    this.matches = matches;
    this.searchIndex = Math.min(this.searchIndex,matches.length-1);
    this.counter.textContent = (this.searchIndex+1)+' de '+matches.length;
    this.markMatch();
  }
  private navigateSearch(delta: number) {
    if (!this.matches.length) return;
    this.searchIndex = this.searchIndex < 0 ? (delta > 0 ? 0 : this.matches.length-1) :
      (this.searchIndex+delta+this.matches.length)%this.matches.length;
    this.counter.textContent = (this.searchIndex+1)+' de '+this.matches.length;
    const match = this.matches[this.searchIndex];
    if (!match.body) this.notesOpen = true;
    this.go(match.index,true);
  }
  private markMatch() {
    this.canvas?.querySelector('.uvppt-match')?.classList.remove('uvppt-match');
    this.notes.classList.remove('uvppt-match');
    if (this.searchbar.hidden || this.searchIndex < 0) return;
    const match = this.matches[this.searchIndex];
    if (!match || match.index !== this.active) return;
    if (!match.body) {
      this.notes.classList.add('uvppt-match');
      this.notes.setSelectionRange(match.offset,match.offset+match.text.length);
      return;
    }
    const dom = this.textDoms.get(match.body);
    dom?.classList.add('uvppt-match');
    if (dom && this.zoom) {
      const stage = this.stage.getBoundingClientRect(), rect = dom.getBoundingClientRect();
      if (rect.left < stage.left || rect.right > stage.right) this.stage.scrollLeft += rect.left-stage.left-24;
      if (rect.top < stage.top || rect.bottom > stage.bottom) this.stage.scrollTop += rect.top-stage.top-24;
    }
  }
  private replace(all: boolean) {
    this.finishEdits();
    if (!this.matches.length || !this.query.value) return;
    const before = this.history.capture(this.deck,this.active);
    const matches = all ? this.matches : [this.matches[Math.max(0,this.searchIndex)]];
    const byBody = new Map<Element|Slide,typeof matches>();
    for (const match of matches) {
      const owner = match.body ?? this.deck.slides[match.index];
      const list = byBody.get(owner) ?? [];
      list.push(match);
      byBody.set(owner,list);
      if (match.body) this.deck.slides[match.index].modified = true;
    }
    for (const [owner,list] of byBody) {
      let text = owner instanceof Element ? textOf(owner) : owner.notes;
      for (const match of [...list].reverse()) text = text.slice(0,match.offset)+this.replacement.value+text.slice(match.offset+match.text.length);
      if (owner instanceof Element) writeText(owner,text);
      else owner.notes = text;
    }
    this.notes.value = this.slide.notes;
    this.changed(before);
    if (!all && this.matches.length) {
      this.searchIndex = Math.min(this.searchIndex,this.matches.length-1);
      if (this.searchIndex < 0) this.searchIndex = 0;
      this.counter.textContent = (this.searchIndex+1)+' de '+this.matches.length;
      const match = this.matches[this.searchIndex];
      if (!match.body) this.notesOpen = true;
      this.go(match.index,true);
    } else this.renderCurrent();
  }

  private updateShow = (patch: Partial<ShowSettings>,editing?: boolean) => {
    const intervalChanged = patch.seconds !== undefined && patch.seconds !== this.show.seconds;
    Object.assign(this.show,patch);
    this.showControls.sync();
    this.presenter.refresh(intervalChanged,editing);
    this.persist();
  };
  private present(fromCurrent: boolean) {
    this.finishEdits();
    if (!this.presenter.start(fromCurrent ? this.active : 0)) this.host.notify('Todas las diapositivas están ocultas.','warning');
  }

  private key = (event: KeyboardEvent) => {
    if (this.disposed || event.defaultPrevented) return;
    const pause = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (this.presenter.active) {
      if (this.presenter.key(event)) pause();
      else if (event.ctrlKey || event.metaKey) event.stopPropagation();
      return;
    }
    if (!this.root.getClientRects().length || document.querySelector('.uvppt-presenter')) return;
    if (this.saving || document.querySelector('.uv-modal-backdrop') || event.isComposing) return;
    const target = event.target instanceof Element ? event.target : undefined;
    const inside = !!target && this.root.contains(target);
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (key === 'f5' && !mod && !event.altKey) { pause(); this.present(event.shiftKey); return; }
    if (key === 'escape' && inside) {
      if (!this.searchbar.hidden) { pause(); this.closeSearch(); }
      else if (this.editing) { pause(); this.setEditing(false); this.stage.focus({preventScroll:true}); }
      else if (this.sorterOpen) { pause(); this.toggleSorter(); }
      return;
    }
    if (!mod || event.altKey || (!inside && target?.closest('input,textarea,select,[contenteditable="true"]'))) return;
    switch (key) {
      case 's': pause(); this.run(() => event.shiftKey ? this.saveAs() : this.save()); break;
      case 'f': pause(); this.openSearch(false); break;
      case 'h': pause(); this.openSearch(true); break;
      case 'p': if (!event.shiftKey) { pause(); this.run(() => this.print()); } break;
      case 'z': if (inside) { pause(); this.undo(event.shiftKey); } break;
      case 'y': if (inside) { pause(); this.undo(true); } break;
    }
  };

  onCommand(command: Parameters<NonNullable<PluginInstance['onCommand']>>[0]) {
    if (this.saving || this.presenter.active) return;
    switch (command) {
      case 'find': this.openSearch(false); break;
      case 'goto': this.toggleSorter(); break;
      case 'zoom-in': this.changeZoom(1); break;
      case 'zoom-out': this.changeZoom(-1); break;
      case 'zoom-reset': this.setZoom(0); break;
      case 'undo': this.undo(false); break;
      case 'redo': this.undo(true); break;
      case 'print': this.run(() => this.print()); break;
    }
  }
  onThemeChange(theme: 'light'|'dark') { this.root.dataset.theme = theme; }
  private run(action: () => Promise<unknown>) {
    void action().catch(error => {
      if (!this.disposed) this.host.notify(error instanceof Error ? error.message : 'La operación no pudo completarse.','error');
    });
  }
  save() { return this.saveFile(false); }
  saveAs() { return this.saveFile(true); }
  private saveFile(copy: boolean): Promise<boolean> {
    if (this.saving) return this.saving;
    this.finishEdits();
    this.root.inert = true;
    this.saving = (async () => {
      let target: string | undefined;
      if (copy) {
        const path = await this.host.pickSavePath(stem(this.host.fileName)+'.pptx',pptxFilter);
        if (!path || this.disposed) return false;
        target = targetName(path,'pptx');
      }
      const ext = target ? 'pptx' : extensionOf(this.host.fileName);
      const bytes = await savePresentation(this.deck,ext === 'ppsx' || ext === 'potx' ? ext : 'pptx');
      if (this.disposed) return false;
      await this.host.saveFile(bytes,target);
      this.history.saved = this.history.version;
      if (!this.disposed) {
        this.updateHistory();
        this.persist();
        this.host.notify('Presentación guardada.','success');
      }
      return true;
    })().finally(() => {
      this.root.inert = false;
      this.saving = undefined;
    });
    return this.saving;
  }
  private async export() {
    this.finishEdits();
    const path = await this.host.pickSavePath(stem(this.host.fileName)+'.html',htmlFilter);
    if (!path || this.disposed) return;
    const bytes = await exportHtml(this.deck,this.host.fileName);
    if (this.disposed) return;
    await this.host.saveFile(bytes,targetName(path,'html'));
    this.host.notify('Presentación exportada a HTML.','success');
  }
  private async print() {
    if (this.printing) return;
    this.finishEdits();
    this.printing = true;
    try { await printSlides(this.deck); }
    finally { this.printing = false; }
  }
  destroy() {
    this.disposed = true;
    this.persist();
    this.presenter.stop();
    this.listeners.abort();
    cancelAnimationFrame(this.previewFrame);
    this.resize.disconnect();
    this.lazy.disconnect();
    this.previewResize.disconnect();
    disposeImages(this.deck);
    this.root.remove();
  }
}

export async function createPlugin(container: HTMLElement,host: PluginHostContext): Promise<PluginInstance> {
  const deck = await parsePresentation(await host.readFile());
  await loadOfficeFonts(host,deck);
  try { return new Viewer(container,host,deck); }
  catch (error) { disposeImages(deck); throw error; }
}

export default createPlugin;
