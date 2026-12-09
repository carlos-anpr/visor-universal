import { icons } from './icons.js';
import { renderQrSvg } from './qr.js';
import { escapeAttr, escapeHtml } from './util.js';

export interface ShareDevice {
  id: string;
  name: string;
  online: boolean;
  createdAtMs: number;
  lastSeenMs: number;
}

export interface ShareStatus {
  running: boolean;
  lanIp: string;
  port: number;
  baseUrl: string | null;
  pairUrl: string | null;
  pairExpiresAtMs: number | null;
  devices: ShareDevice[];
}

export interface QuickQrInfo {
  url: string;
  fileName: string;
  fileSize: number;
  expiresAtMs: number;
}

export interface SharedNote {
  id: string;
  text: string;
  fromDevice: string;
  deviceId?: string | null;
  direction: 'pc-to-device' | 'device-to-pc';
  createdAtMs: number;
}

export interface ShareUIHost {
  getStatus(): Promise<ShareStatus>;
  startPairing(): Promise<ShareStatus>;
  stopServer(): Promise<ShareStatus>;
  renameDevice(deviceId: string, name: string): Promise<ShareStatus>;
  removeDevice(deviceId: string): Promise<ShareStatus>;
  sendNote(text: string, deviceId?: string | null): Promise<SharedNote>;
  getNotes(): Promise<SharedNote[]>;
  /** Abre un enlace externo con el navegador del sistema. */
  openExternal(url: string): Promise<void>;
  notify(message: string, level?: 'info' | 'success' | 'warning' | 'error'): void;
}

function renderNoteText(text: string): string {
  return text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, index) =>
    index % 2 === 0
      ? escapeHtml(part)
      : `<a href="${escapeAttr(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`
  ).join('');
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value < 10 && idx > 0 ? 1 : 0)} ${units[idx]}`;
}

/**
 * Modal de gestión de dispositivos emparejados (QR de emparejamiento,
 * estado del servidor LAN bajo demanda y QR rápido de un archivo).
 */
export class ShareDevicesUI {
  private readonly root: HTMLElement;
  private readonly host: ShareUIHost;
  private overlay: HTMLElement | null = null;
  private mode: 'devices' | 'quick-qr' = 'devices';
  private status: ShareStatus | null = null;
  private quickQr: QuickQrInfo | null = null;
  private busy = false;
  private notes: SharedNote[] = [];
  private notesRevision = 0;
  private noteDraft = '';
  private noteDeviceId = '';
  private sendingNote = false;
  private previouslyFocused: HTMLElement | null = null;

  constructor(root: HTMLElement, host: ShareUIHost) {
    this.root = root;
    this.host = host;
    document.addEventListener('keydown', this.handleKeyDown, true);
  }

  isOpen(): boolean {
    return this.overlay !== null;
  }

  async openDevices(startPair = false): Promise<void> {
    this.mode = 'devices';
    this.quickQr = null;
    this.ensureOverlay();
    this.busy = true;
    this.render();
    const notesRevision = this.notesRevision;
    const notesRequest = this.host.getNotes().then(
      (notes) => {
        if (notesRevision === this.notesRevision) this.refreshNotes(notes);
      },
      (error: unknown) => this.host.notify(`No se pudieron consultar las notas: ${String(error)}`, 'error')
    );
    try {
      this.status = startPair ? await this.host.startPairing() : await this.host.getStatus();
    } catch (error) {
      this.host.notify(`No se pudo consultar dispositivos: ${String(error)}`, 'error');
    } finally {
      this.busy = false;
      this.render();
    }
    await notesRequest;
  }

  openQuickQr(info: QuickQrInfo): void {
    this.mode = 'quick-qr';
    this.quickQr = info;
    this.ensureOverlay();
    this.render();
  }

  refresh(status: ShareStatus): void {
    this.status = status;
    if (this.overlay && this.mode === 'devices') {
      this.render();
    }
  }

  refreshNotes(notes: SharedNote[]): void {
    this.notes = notes;
    this.notesRevision += 1;
    this.renderNotes();
  }

  close(): void {
    if (!this.overlay) {
      return;
    }
    this.overlay.remove();
    this.overlay = null;
    this.previouslyFocused?.focus();
    this.previouslyFocused = null;
  }

  private ensureOverlay(): void {
    if (this.overlay) {
      return;
    }
    this.previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.className = 'uv-modal-backdrop uv-share-backdrop';
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        this.close();
      }
    });
    overlay.addEventListener('click', this.handleClick);
    overlay.addEventListener('submit', this.handleNoteSubmit);
    overlay.addEventListener('input', (event) => {
      if (event.target instanceof HTMLTextAreaElement && event.target.id === 'uv-share-note-input') {
        this.noteDraft = event.target.value;
      }
    });
    overlay.addEventListener('change', (event) => {
      if (event.target instanceof HTMLSelectElement && event.target.id === 'uv-share-note-device') {
        this.noteDeviceId = event.target.value;
      }
    });
    this.root.appendChild(overlay);
    this.overlay = overlay;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.overlay) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  };

  private readonly handleClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;

    // Un `<a target="_blank">` no abre nada en WebKitGTK (no hay manejador de
    // ventanas nuevas) y, si se dejara pasar, navegaría dentro del visor. Se
    // delega en el host para abrirlo con el navegador del sistema.
    const link = target?.closest<HTMLAnchorElement>('a[href]');
    if (link) {
      const href = link.getAttribute('href') ?? '';
      if (/^(?:https?:|mailto:)/i.test(href)) {
        event.preventDefault();
        void this.openExternal(href);
        return;
      }
    }

    const button = target?.closest<HTMLButtonElement>('[data-action]');
    if (!button || this.busy) {
      return;
    }
    const action = button.dataset.action;
    if (action === 'close') {
      this.close();
      return;
    }
    if (action === 'start-pair') {
      void this.runAction(() => this.host.startPairing());
      return;
    }
    if (action === 'stop-server') {
      void this.runAction(() => this.host.stopServer());
      return;
    }
    if (action === 'copy-url') {
      const url = button.dataset.url;
      if (url) {
        void navigator.clipboard?.writeText(url).then(
          () => this.host.notify('Enlace copiado al portapapeles.', 'success'),
          () => this.host.notify('No se pudo copiar el enlace.', 'warning')
        );
      }
      return;
    }
    if (action === 'copy-note') {
      const note = this.notes.find(({ id }) => id === button.dataset.noteId);
      if (note) void this.copyNote(note.text);
      return;
    }
    if (action === 'rename-device') {
      const id = button.dataset.deviceId;
      const current = button.dataset.deviceName ?? '';
      if (!id) {
        return;
      }
      const next = window.prompt('Nuevo nombre del dispositivo:', current);
      if (next && next.trim() && next.trim() !== current) {
        void this.runAction(() => this.host.renameDevice(id, next.trim()));
      }
      return;
    }
    if (action === 'remove-device') {
      const id = button.dataset.deviceId;
      if (id) {
        void this.runAction(() => this.host.removeDevice(id));
      }
    }
  };

  private readonly handleNoteSubmit = (event: Event): void => {
    if (!(event.target instanceof HTMLFormElement) || !event.target.matches('.uv-share-note-form')) {
      return;
    }
    event.preventDefault();
    if (!this.busy && !this.sendingNote && this.noteDraft.trim()) {
      void this.sendNote(this.noteDraft, this.noteDeviceId || null);
    }
  };

  private async sendNote(text: string, deviceId: string | null): Promise<void> {
    this.sendingNote = true;
    this.updateNoteForm();
    try {
      const note = await this.host.sendNote(text, deviceId);
      if (this.noteDraft === text) {
        this.noteDraft = '';
        const input = this.overlay?.querySelector<HTMLTextAreaElement>('#uv-share-note-input');
        if (input) input.value = '';
      }
      this.refreshNotes([note, ...this.notes.filter(({ id }) => id !== note.id)].slice(0, 30));
      this.host.notify('Texto enviado.', 'success');
    } catch (error) {
      this.host.notify(`No se pudo enviar el texto: ${String(error)}`, 'error');
    } finally {
      this.sendingNote = false;
      this.updateNoteForm();
    }
  }

  private updateNoteForm(): void {
    const button = this.overlay?.querySelector<HTMLButtonElement>('.uv-share-note-form button[type="submit"]');
    if (button) {
      button.disabled = this.busy || this.sendingNote;
      button.textContent = this.sendingNote ? 'Enviando…' : 'Enviar';
    }
  }

  private async copyNote(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.host.notify('Texto copiado al portapapeles.', 'success');
    } catch {
      this.host.notify('No se pudo copiar el texto.', 'warning');
    }
  }

  private async openExternal(url: string): Promise<void> {
    try {
      await this.host.openExternal(url);
    } catch (error) {
      this.host.notify(`No se pudo abrir el enlace: ${String(error)}`, 'error');
    }
  }

  private renderNotes(): void {
    const list = this.overlay?.querySelector('.uv-share-notes-list');
    if (!list) return;
    const devices = this.status?.devices ?? [];
    list.innerHTML = this.notes.length
      ? this.notes.map((note) => {
          const target = note.deviceId
            ? devices.find(({ id }) => id === note.deviceId)?.name ?? 'Dispositivo desvinculado'
            : 'Todos los dispositivos';
          const direction = note.direction === 'pc-to-device'
            ? `Enviado a ${target}`
            : `Recibido de ${note.fromDevice}`;
          const date = new Date(note.createdAtMs).toLocaleString();
          return `
            <article class="uv-share-note-item">
              <div class="uv-share-note-meta">${escapeHtml(direction)} · ${escapeHtml(date)}</div>
              <div class="uv-share-note-text">${renderNoteText(note.text)}</div>
              <div class="uv-share-note-actions">
                <button type="button" class="uv-btn-sm" data-action="copy-note" data-note-id="${escapeAttr(note.id)}">Copiar</button>
              </div>
            </article>`;
        }).join('')
      : '<p class="uv-share-empty">Aún no hay textos ni enlaces compartidos.</p>';
  }

  private async runAction(task: () => Promise<ShareStatus>): Promise<void> {
    this.busy = true;
    this.render();
    try {
      this.status = await task();
    } catch (error) {
      this.host.notify(`Error: ${String(error)}`, 'error');
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private render(): void {
    if (!this.overlay) {
      return;
    }
    if (this.mode === 'quick-qr' && this.quickQr) {
      const qrSvg = renderQrSvg(this.quickQr.url, `QR rápido para ${this.quickQr.fileName}`);
      this.overlay.innerHTML = `
        <div class="uv-modal uv-share-modal uv-share-quick-modal" role="dialog" aria-modal="true" aria-labelledby="uv-share-title">
          <header class="uv-modal-header">
            <div class="uv-modal-heading">
              <div class="uv-modal-icon">${icons.devices}</div>
              <div class="uv-modal-heading-text">
                <h2 class="uv-modal-title" id="uv-share-title">Compartir por QR rápido</h2>
                <p class="uv-modal-subtitle">${escapeHtml(this.quickQr.fileName)} · ${escapeHtml(formatBytes(this.quickQr.fileSize))}</p>
              </div>
            </div>
            <button type="button" class="uv-modal-close" data-action="close" title="Cerrar (Esc)" aria-label="Cerrar">${icons.close}</button>
          </header>
          <div class="uv-share-body uv-share-quick-body">
            <div class="uv-share-qr-box">${qrSvg}</div>
            <p class="uv-share-hint">Escanea este código con la cámara de cualquier móvil o tablet conectado a tu misma Wi-Fi para descargar el archivo al instante (válido 10 minutos).</p>
            <div class="uv-share-url-row">
              <code class="uv-share-url">${escapeHtml(this.quickQr.url)}</code>
              <button type="button" class="uv-btn-sm" data-action="copy-url" data-url="${escapeAttr(this.quickQr.url)}">Copiar</button>
            </div>
          </div>
          <footer class="uv-modal-footer">
            <span>Transferencia directa por red local (sin nube).</span>
            <span class="uv-modal-footer-hint"><kbd class="uv-kbd">Esc</kbd> para cerrar</span>
          </footer>
        </div>`;
      return;
    }

    const st = this.status;
    const running = st?.running === true;
    const devices = st?.devices ?? [];
    const pairUrl = st?.pairUrl ?? null;
    const focused = document.activeElement;
    const focusedNoteField =
      this.overlay.contains(focused) && (focused?.id === 'uv-share-note-input' || focused?.id === 'uv-share-note-device')
        ? focused
        : null;
    if (st && !devices.some(({ id }) => id === this.noteDeviceId)) this.noteDeviceId = '';

    const qrSection = pairUrl
      ? `
        <div class="uv-share-qr-panel">
          <div class="uv-share-qr-box">${renderQrSvg(pairUrl, 'Código QR de emparejamiento')}</div>
          <div class="uv-share-qr-info">
            <h3>Escanea para emparejar</h3>
            <p>Apunta con la cámara de tu móvil, tablet u otro PC en la misma Wi-Fi. No hace falta instalar ninguna app.</p>
            <div class="uv-share-url-row">
              <code class="uv-share-url">${escapeHtml(pairUrl)}</code>
              <button type="button" class="uv-btn-sm" data-action="copy-url" data-url="${escapeAttr(pairUrl)}">Copiar</button>
            </div>
            <div class="uv-share-qr-actions">
              <button type="button" class="uv-btn-sm" data-action="start-pair" ${this.busy ? 'disabled' : ''}>Generar nuevo QR</button>
            </div>
          </div>
        </div>`
      : `
        <div class="uv-share-pair-cta">
          <div>
            <h3>Emparejar un dispositivo nuevo</h3>
            <p>El servidor local se activa al emparejar un dispositivo o enviar un archivo o texto.</p>
          </div>
          <button type="button" class="uv-btn uv-btn-primary" data-action="start-pair" ${this.busy ? 'disabled' : ''}>
            Mostrar código QR
          </button>
        </div>`;

    const devicesHtml =
      devices.length === 0
        ? `<div class="uv-share-empty">No hay dispositivos emparejados todavía. Pulsa <strong>Mostrar código QR</strong> y escanéalo desde tu móvil o tablet.</div>`
        : devices
            .map(
              (dev) => `
                <div class="uv-share-device">
                  <span class="uv-share-device-dot${dev.online ? ' online' : ''}" title="${dev.online ? 'Conectado ahora' : 'Desconectado'}"></span>
                  <div class="uv-share-device-info">
                    <div class="uv-share-device-name">${escapeHtml(dev.name)}</div>
                    <div class="uv-share-device-state">${dev.online ? 'En línea · listo para recibir' : 'Emparejado · recibirá al abrir el enlace'}</div>
                  </div>
                  <div class="uv-share-device-actions">
                    <button type="button" class="uv-btn-sm" data-action="rename-device" data-device-id="${escapeAttr(dev.id)}" data-device-name="${escapeAttr(dev.name)}">Renombrar</button>
                    <button type="button" class="uv-btn-sm uv-btn-danger" data-action="remove-device" data-device-id="${escapeAttr(dev.id)}">Desvincular</button>
                  </div>
                </div>`
            )
            .join('');

    this.overlay.innerHTML = `
      <div class="uv-modal uv-share-modal" role="dialog" aria-modal="true" aria-labelledby="uv-share-title">
        <header class="uv-modal-header">
          <div class="uv-modal-heading">
            <div class="uv-modal-icon">${icons.devices}</div>
            <div class="uv-modal-heading-text">
              <h2 class="uv-modal-title" id="uv-share-title">Dispositivos emparejados</h2>
              <p class="uv-modal-subtitle">Comparte documentos, texto y enlaces por Wi-Fi local.</p>
            </div>
          </div>
          <button type="button" class="uv-modal-close" data-action="close" title="Cerrar (Esc)" aria-label="Cerrar">${icons.close}</button>
        </header>

        <div class="uv-share-server-bar">
          <span class="uv-share-server-status">
            <span class="uv-share-device-dot${running ? ' online' : ''}"></span>
            ${
              running && st?.baseUrl
                ? `Servidor local activo en <code>${escapeHtml(st.baseUrl)}</code>`
                : 'Servidor apagado · 0 puertos abiertos (se activa bajo demanda)'
            }
          </span>
          ${
            running
              ? `<button type="button" class="uv-btn-sm" data-action="stop-server" ${this.busy ? 'disabled' : ''}>Detener servidor</button>`
              : ''
          }
        </div>

        <div class="uv-share-body">
          ${qrSection}
          <section class="uv-share-devices-section">
            <h3 class="uv-share-section-title">Dispositivos (${devices.length})</h3>
            <div class="uv-share-devices-list">${devicesHtml}</div>
          </section>
          <section class="uv-share-notes-section" aria-labelledby="uv-share-notes-title">
            <h3 class="uv-share-section-title" id="uv-share-notes-title">Texto y enlaces rápidos</h3>
            <form class="uv-share-note-form">
              <textarea class="uv-share-note-input" id="uv-share-note-input" aria-label="Texto o enlace"
                placeholder="Escribe o pega texto" rows="3" maxlength="65536" required></textarea>
              <div class="uv-share-note-controls">
                <select id="uv-share-note-device" aria-label="Dispositivo de destino">
                  <option value="">Todos los dispositivos</option>
                  ${devices.map(({ id, name }) => `<option value="${escapeAttr(id)}">${escapeHtml(name)}</option>`).join('')}
                </select>
                <button type="submit" class="uv-btn uv-btn-primary">Enviar</button>
              </div>
            </form>
            <div class="uv-share-notes-list"></div>
          </section>
        </div>

        <footer class="uv-modal-footer">
          <span>Haz clic derecho en una pestaña → <strong>Enviar a…</strong></span>
          <span class="uv-modal-footer-hint"><kbd class="uv-kbd">Esc</kbd> para cerrar</span>
        </footer>
      </div>`;
    const input = this.overlay.querySelector<HTMLTextAreaElement>('#uv-share-note-input')!;
    const select = this.overlay.querySelector<HTMLSelectElement>('#uv-share-note-device')!;
    input.value = this.noteDraft;
    select.value = this.noteDeviceId;
    if (focusedNoteField instanceof HTMLTextAreaElement) {
      input.focus();
      input.setSelectionRange(focusedNoteField.selectionStart, focusedNoteField.selectionEnd);
    } else if (focusedNoteField) {
      select.focus();
    }
    this.updateNoteForm();
    this.renderNotes();
  }
}
