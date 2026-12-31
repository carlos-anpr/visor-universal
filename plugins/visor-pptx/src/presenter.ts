import { wheelPager } from './wheel-pager';
import { button, fitCanvas, select } from './controls';
import { hidden, type Presentation } from './pptx-parser';
import { html, renderSlide } from './slide-renderer';

export type Transition = 'fade' | 'slide' | 'none';
export type ShowSettings = { playing: boolean; seconds: number; loop: boolean; transition: Transition };
export type ShowControls = ReturnType<typeof presentationControls>;
const presets = [3,5,8,12,20];
export function presentationControls(settings: ShowSettings, update: (patch: Partial<ShowSettings>, editing?: boolean) => void) {
  const root = html('div','show-options');
  const toggle = button('Automático',() => update({playing:!settings.playing}),'play');
  const interval = select('Intervalo automático',[
    ...presets.map(n => [String(n),n+' s'] as [string,string]), ['custom','Personalizado'],
  ]);
  const custom = html('input','input');
  custom.type = 'number';
  custom.min = '1';
  custom.max = '3600';
  custom.step = 'any';
  custom.setAttribute('aria-label','Intervalo personalizado en segundos');
  custom.title = 'Intervalo personalizado en segundos';
  let customMode = !presets.includes(settings.seconds);
  const loopLabel = html('label','check');
  const loop = html('input');
  loop.type = 'checkbox';
  loopLabel.append(loop,document.createTextNode('Bucle'));
  const transition = select('Transición',[['fade','Desvanecer'],['slide','Deslizar'],['none','Ninguna']]);
  interval.addEventListener('change',() => {
    customMode = interval.value === 'custom';
    if (customMode) {
      custom.hidden = false;
      custom.focus();
      custom.select();
    } else update({seconds:Number(interval.value)});
  });
  const commit = () => {
    const value = Number(custom.value);
    update({seconds:Math.min(3600,Math.max(1,Number.isFinite(value) && value ? value : settings.seconds))},false);
  };
  custom.addEventListener('focus',() => update({},true));
  custom.addEventListener('blur',commit);
  custom.addEventListener('keydown',event => {
    if (event.key === 'Enter') { event.preventDefault(); custom.blur(); }
  });
  loop.addEventListener('change',() => update({loop:loop.checked}));
  transition.addEventListener('change',() => update({transition:transition.value as Transition}));
  root.append(toggle,interval,custom,loopLabel,transition);
  return { root, sync() {
    const label = settings.playing ? 'Pausar' : 'Automático';
    toggle.lastChild!.textContent = label;
    toggle.title = label+' (A/P)';
    toggle.setAttribute('aria-label',label);
    toggle.setAttribute('aria-pressed',String(settings.playing));
    customMode ||= !presets.includes(settings.seconds);
    interval.value = customMode ? 'custom' : String(settings.seconds);
    custom.hidden = !customMode;
    if (document.activeElement !== custom) custom.value = String(settings.seconds);
    loop.checked = settings.loop;
    transition.value = settings.transition;
  }};
}

export class Presenter {
  private screen?: HTMLElement;
  private frame?: HTMLElement;
  private canvas?: HTMLElement;
  private hud?: HTMLElement;
  private count?: HTMLElement;
  private prev?: HTMLButtonElement;
  private next?: HTMLButtonElement;
  private progress?: HTMLElement;
  private controls?: ShowControls;
  private observer?: ResizeObserver;
  private previousFocus?: HTMLElement;
  private inactive: HTMLElement[] = [];
  private index = 0;
  private order: number[] = [];
  private elapsed = 0;
  private last = 0;
  private tickId = 0;
  private hideId = 0;
  private digitId = 0;
  private digits = '';
  private editing = false;
  private blank = false;

  constructor(private deck: Presentation, private settings: ShowSettings,
    private update: (patch: Partial<ShowSettings>, editing?: boolean) => void,
    private close: (slideIndex: number) => void) {}

  get active() { return !!this.screen; }
  private fit = () => {
    if (!this.screen || !this.frame || !this.canvas) return;
    fitCanvas(this.frame,this.canvas,this.deck.width,this.deck.height,
      Math.min(this.screen.clientWidth/this.deck.width,this.screen.clientHeight/this.deck.height));
  };
  start(from: number) {
    if (this.screen) return true;
    this.order = this.deck.slides.flatMap((slide,index) => hidden(slide) ? [] : [index]);
    if (!this.order.length) return false;
    const position = this.order.findIndex(index => index >= from);
    this.index = position < 0 ? this.order.length-1 : position;
    this.elapsed = 0;
    this.editing = false;
    this.blank = false;
    this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const screen = this.screen = html('div','presenter');
    screen.tabIndex = -1;
    screen.setAttribute('role','dialog');
    screen.setAttribute('aria-modal','true');
    screen.setAttribute('aria-label','Modo presentación');
    this.frame = html('div','present-frame');
    this.frame.addEventListener('click',() => this.step(1));
    this.progress = html('div','progress');
    const hud = this.hud = html('div','hud');
    this.count = html('output','show-count');
    this.prev = button('Diapositiva anterior',() => this.step(-1),'prev',true);
    this.next = button('Diapositiva siguiente',() => this.step(1),'next',true);
    this.controls = presentationControls(this.settings,this.update);
    hud.append(this.prev,this.count,this.next,this.controls.root,button('Salir (Esc)',() => this.stop(),'close'));
    screen.append(this.frame,hud,this.progress);
    this.inactive = Array.from(document.body.children).filter(
      (node): node is HTMLElement => node instanceof HTMLElement && !node.inert,
    );
    for (const node of this.inactive) node.inert = true;
    document.body.append(screen);
    const pager = wheelPager();
    screen.addEventListener('wheel',event => {
      event.preventDefault();
      const step = event.ctrlKey || event.metaKey ? 0 : pager(event);
      if (step) this.step(step);
    },{passive:false});
    screen.addEventListener('pointermove',this.reveal);
    hud.addEventListener('focusin',this.reveal);
    hud.addEventListener('focusout',this.reveal);
    document.addEventListener('fullscreenchange',this.fullscreen);
    this.observer = new ResizeObserver(this.fit);
    this.observer.observe(screen);
    this.draw();
    this.reveal();
    screen.focus({preventScroll:true});
    try {
      void screen.requestFullscreen?.().then(() => {
        if (this.screen !== screen && document.fullscreenElement === screen) void document.exitFullscreen().catch(() => undefined);
      }).catch(() => undefined);
    } catch { /* El escenario fijo sigue disponible. */ }
    return true;
  }
  private fullscreen = () => {
    if (this.screen && !document.fullscreenElement && this.screen.dataset.fullscreen === 'true') this.stop();
    else if (this.screen && document.fullscreenElement === this.screen) this.screen.dataset.fullscreen = 'true';
  };
  stop() {
    const screen = this.screen;
    if (!screen) return;
    this.screen = undefined;
    this.clearDigits();
    clearTimeout(this.hideId);
    cancelAnimationFrame(this.tickId);
    this.tickId = 0;
    this.observer?.disconnect();
    document.removeEventListener('fullscreenchange',this.fullscreen);
    if (document.fullscreenElement === screen) void document.exitFullscreen().catch(() => undefined);
    screen.remove();
    for (const node of this.inactive) node.inert = false;
    this.inactive = [];
    this.previousFocus?.focus({preventScroll:true});
    this.hud = this.frame = this.canvas = this.progress = this.count = undefined;
    this.controls = undefined;
    this.close(this.order[this.index]);
  }
  private reveal = () => {
    if (!this.hud || !this.screen) return;
    this.hud.removeAttribute('inert');
    this.screen.classList.remove('uvppt-hud-hidden');
    clearTimeout(this.hideId);
    this.hideId = window.setTimeout(() => {
      if (!this.hud?.contains(document.activeElement)) {
        this.screen?.classList.add('uvppt-hud-hidden');
        this.hud?.setAttribute('inert','');
      }
    },2500);
  };
  private draw() {
    if (!this.frame) return;
    this.clearDigits();
    this.elapsed = 0;
    const canvas = this.canvas = renderSlide(this.deck,this.deck.slides[this.order[this.index]]);
    this.frame.replaceChildren(canvas);
    this.fit();
    const transition = this.settings.transition;
    if (transition !== 'none' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.frame.animate(transition === 'slide' ? [{translate:'24px',opacity:.25},{translate:'0',opacity:1}] :
        [{opacity:.2},{opacity:1}],{duration:220,easing:'ease-out'});
    }
    this.sync();
  }
  refresh(reset = false, editing?: boolean) {
    if (reset) this.elapsed = 0;
    if (editing !== undefined) this.editing = editing;
    this.sync();
  }
  private sync() {
    if (!this.screen) return;
    this.controls?.sync();
    this.status();
    this.prev!.disabled = this.index === 0;
    this.next!.disabled = this.index === this.order.length-1;
    cancelAnimationFrame(this.tickId);
    this.tickId = 0;
    this.progress!.hidden = !this.settings.playing && !this.elapsed;
    this.progress!.style.transform = 'scaleX('+Math.min(1,this.elapsed/(this.settings.seconds*1000))+')';
    if (this.settings.playing && !this.editing && !this.blank) {
      this.last = performance.now();
      this.tickId = requestAnimationFrame(this.tick);
    }
  }
  private tick = (now: number) => {
    if (!this.screen) return;
    this.elapsed += Math.max(0,now-this.last);
    this.last = now;
    if (this.elapsed >= this.settings.seconds*1000) {
      if (this.index < this.order.length-1) this.step(1);
      else if (this.settings.loop) { this.index = 0; this.draw(); }
      else { this.elapsed = 0; this.update({playing:false}); }
      return;
    }
    this.progress!.style.transform = 'scaleX('+this.elapsed/(this.settings.seconds*1000)+')';
    this.tickId = requestAnimationFrame(this.tick);
  };
  private step(delta: number) {
    if (this.blank) { this.unblank(); return; }
    const position = this.index+delta;
    if (position >= 0 && position < this.order.length) {
      this.index = position;
      this.draw();
    }
  }
  private status() {
    if (this.count) this.count.textContent = this.digits ? 'Ir a '+this.digits :
      (this.order[this.index]+1)+' / '+this.deck.slides.length;
  }
  private clearDigits() {
    this.digits = '';
    clearTimeout(this.digitId);
    this.status();
  }
  private unblank() {
    this.blank = false;
    this.screen?.removeAttribute('data-blank');
    this.sync();
  }
  key(event: KeyboardEvent) {
    if (!this.screen) return false;
    const key = event.key.toLowerCase();
    if (key === 'escape') { this.stop(); return true; }
    if (this.blank) { this.unblank(); this.reveal(); return true; }
    if (key === 'tab') {
      if (event.ctrlKey || event.metaKey) return true;
      this.reveal();
      const focusable = Array.from(this.hud?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), select:not(:disabled), input:not(:disabled):not([hidden])',
      ) ?? []);
      const current = focusable.findIndex(node => node === document.activeElement);
      const next = current < 0 ? (event.shiftKey ? focusable.length-1 : 0) :
        (current+(event.shiftKey ? -1 : 1)+focusable.length)%focusable.length;
      focusable[next]?.focus({preventScroll:true});
      return true;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input,select') || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (target?.closest('button') && ['enter',' '].includes(key)) return false;
    if (/^\d$/.test(key)) {
      this.digits = (this.digits+key).slice(-8);
      clearTimeout(this.digitId);
      this.digitId = window.setTimeout(() => this.clearDigits(),3500);
      this.reveal();
      this.status();
    } else if (key === 'enter' && this.digits) {
      const match = this.order.indexOf(Number(this.digits)-1);
      this.clearDigits();
      if (match >= 0) { this.index = match; this.draw(); }
    } else if (['arrowright','arrowdown',' ','enter','pagedown'].includes(key)) this.step(1);
    else if (['arrowleft','arrowup','backspace','pageup'].includes(key)) this.step(-1);
    else if (key === 'home' || key === 'end') {
      this.index = key === 'home' ? 0 : this.order.length-1;
      this.draw();
    } else if (key === 'a' || key === 'p') this.update({playing:!this.settings.playing});
    else if (key === 'b' || key === 'w') {
      this.blank = true;
      this.screen.dataset.blank = key === 'b' ? 'black' : 'white';
      this.sync();
    } else return false;
    return true;
  }
}
