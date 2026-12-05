import { icons, fileIconSvg, fileKindClass } from './icons.js';
import { escapeAttr, escapeHtml, extensionOf } from './util.js';

export interface ConfirmOptions {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: 'info' | 'warning' | 'danger' | 'success';
}

export type CloseDecision = 'save' | 'discard' | 'cancel';

let dialogSequence = 0;

function modalRoot(): HTMLElement | null {
  return document.getElementById('uv-modal-root');
}

function iconFor(kind: NonNullable<ConfirmOptions['icon']>): string {
  switch (kind) {
    case 'danger':
      return icons.error;
    case 'warning':
      return icons.warning;
    case 'success':
      return icons.success;
    default:
      return icons.info;
  }
}

function dismiss(overlay: HTMLElement): void {
  if (!overlay.isConnected) {
    return;
  }
  overlay.classList.add('uv-modal-closing');
  window.setTimeout(() => overlay.remove(), 150);
}

function attachFocusTrap(overlay: HTMLElement, signal: AbortSignal): void {
  overlay.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab') {
        return;
      }
      const focusables = Array.from(
        overlay.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    { signal }
  );
}

/**
 * Diálogo modal de confirmación (Cancelar / Acción).
 * Devuelve true si el usuario confirma.
 */
export function showConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const root = modalRoot();
    if (!root) {
      resolve(window.confirm(`${options.title}\n\n${options.message}`));
      return;
    }

    const iconKind = options.icon ?? (options.danger ? 'danger' : 'info');
    const iconMarkup = iconFor(iconKind);
    const titleId = `uv-dialog-title-${++dialogSequence}`;
    const confirmLabel = options.confirmLabel ?? 'Aceptar';
    const cancelLabel = options.cancelLabel ?? 'Cancelar';

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const overlay = document.createElement('div');
    overlay.className = 'uv-modal-backdrop uv-modal-backdrop-dialog';
    overlay.innerHTML = `
      <div class="uv-dialog uv-dialog-${iconKind}" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="uv-dialog-icon uv-dialog-icon-${iconKind}">${iconMarkup}</div>
        <div class="uv-dialog-content">
          <h2 class="uv-dialog-title" id="${titleId}">${escapeHtml(options.title)}</h2>
          <p class="uv-dialog-message">${escapeHtml(options.message)}</p>
          ${options.detail ? `<p class="uv-dialog-detail">${escapeHtml(options.detail)}</p>` : ''}
        </div>
        <div class="uv-dialog-actions">
          <button type="button" class="uv-btn" data-action="cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="uv-btn ${options.danger ? 'uv-btn-danger' : 'uv-btn-primary'}" data-action="confirm">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>`;

    root.appendChild(overlay);

    const controller = new AbortController();
    let settled = false;

    const finish = (value: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      controller.abort();
      dismiss(overlay);
      window.setTimeout(() => previouslyFocused?.focus?.(), 160);
      resolve(value);
    };

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        }
      },
      { capture: true, signal: controller.signal }
    );

    overlay.addEventListener(
      'click',
      (event) => {
        if (event.target === overlay) {
          finish(false);
        }
      },
      { signal: controller.signal }
    );

    overlay
      .querySelector<HTMLElement>('[data-action="cancel"]')
      ?.addEventListener('click', () => finish(false), { signal: controller.signal });
    overlay
      .querySelector<HTMLElement>('[data-action="confirm"]')
      ?.addEventListener('click', () => finish(true), { signal: controller.signal });

    attachFocusTrap(overlay, controller.signal);

    const focusTarget = options.danger
      ? overlay.querySelector<HTMLElement>('[data-action="cancel"]')
      : overlay.querySelector<HTMLElement>('[data-action="confirm"]');
    window.setTimeout(() => focusTarget?.focus(), 30);
  });
}

/**
 * Diálogo de tres opciones para cerrar una pestaña con cambios sin guardar.
 */
export function showSaveDiscardCancel(fileName: string): Promise<CloseDecision> {
  return new Promise<CloseDecision>((resolve) => {
    const root = modalRoot();
    if (!root) {
      const save = window.confirm(
        `«${fileName}» tiene cambios sin guardar.\n\nAceptar = Guardar · Cancelar = Descartar`
      );
      resolve(save ? 'save' : 'discard');
      return;
    }

    const titleId = `uv-dialog-title-${++dialogSequence}`;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const overlay = document.createElement('div');
    overlay.className = 'uv-modal-backdrop uv-modal-backdrop-dialog';
    overlay.innerHTML = `
      <div class="uv-dialog uv-dialog-warning" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="uv-dialog-icon uv-dialog-icon-warning">${icons.warning}</div>
        <div class="uv-dialog-content">
          <h2 class="uv-dialog-title" id="${titleId}">¿Guardar cambios antes de cerrar?</h2>
          <p class="uv-dialog-message">El documento «<strong>${escapeHtml(fileName)}</strong>» tiene cambios sin guardar.</p>
          <p class="uv-dialog-detail">Si descartas los cambios, se perderán permanentemente.</p>
        </div>
        <div class="uv-dialog-actions">
          <button type="button" class="uv-btn" data-action="cancel">Cancelar</button>
          <button type="button" class="uv-btn uv-btn-danger-ghost" data-action="discard">Descartar cambios</button>
          <button type="button" class="uv-btn uv-btn-primary" data-action="save">Guardar</button>
        </div>
      </div>`;

    root.appendChild(overlay);

    const controller = new AbortController();
    let settled = false;

    const finish = (value: CloseDecision) => {
      if (settled) {
        return;
      }
      settled = true;
      controller.abort();
      dismiss(overlay);
      window.setTimeout(() => previouslyFocused?.focus?.(), 160);
      resolve(value);
    };

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish('cancel');
        }
      },
      { capture: true, signal: controller.signal }
    );

    overlay.addEventListener(
      'click',
      (event) => {
        if (event.target === overlay) {
          finish('cancel');
        }
      },
      { signal: controller.signal }
    );

    overlay
      .querySelector<HTMLElement>('[data-action="cancel"]')
      ?.addEventListener('click', () => finish('cancel'), { signal: controller.signal });
    overlay
      .querySelector<HTMLElement>('[data-action="discard"]')
      ?.addEventListener('click', () => finish('discard'), { signal: controller.signal });
    overlay
      .querySelector<HTMLElement>('[data-action="save"]')
      ?.addEventListener('click', () => finish('save'), { signal: controller.signal });

    attachFocusTrap(overlay, controller.signal);
    window.setTimeout(
      () => overlay.querySelector<HTMLElement>('[data-action="save"]')?.focus(),
      30
    );
  });
}

export type ExitDecision = 'save' | 'discard' | 'cancel';

export interface ExitDialogFile {
  fileName: string;
  filePath: string;
}

/**
 * Diálogo de salida con cambios sin guardar.
 * Con un archivo muestra un mensaje directo; con varios, la lista completa.
 */
export function showExitDialog(files: ExitDialogFile[]): Promise<ExitDecision> {
  return new Promise<ExitDecision>((resolve) => {
    const root = modalRoot();
    if (!root) {
      const save = window.confirm(
        files.length === 1
          ? `«${files[0]?.fileName ?? ''}» tiene cambios sin guardar.\n\nAceptar = Guardar y salir`
          : `Hay ${files.length} documentos con cambios sin guardar.\n\nAceptar = Guardar todos y salir`
      );
      if (save) {
        resolve('save');
        return;
      }
      const discard = window.confirm(
        'Si no guardas, los cambios se perderán permanentemente.\n\n¿Descartar y salir?'
      );
      resolve(discard ? 'discard' : 'cancel');
      return;
    }

    const first = files[0];
    if (!first) {
      resolve('cancel');
      return;
    }

    const multi = files.length > 1;
    const titleId = `uv-dialog-title-${++dialogSequence}`;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const title = multi
      ? `Hay ${files.length} documentos con cambios sin guardar`
      : '¿Guardar los cambios antes de salir?';
    const message = multi
      ? 'Estos documentos tienen cambios que aún no se han guardado:'
      : `El documento «<strong>${escapeHtml(first.fileName)}</strong>» tiene cambios sin guardar.`;

    const list = multi
      ? `<ul class="uv-exit-list" aria-label="Documentos con cambios sin guardar">${files
          .map((file) => {
            const extension = extensionOf(file.filePath);
            return `<li class="uv-exit-file" title="${escapeAttr(file.filePath)}">
              <span class="uv-exit-file-icon ${fileKindClass(extension)}">${fileIconSvg(extension)}</span>
              <span class="uv-exit-file-name">${escapeHtml(file.fileName)}</span>
            </li>`;
          })
          .join('')}</ul>`
      : '';

    const saveLabel = multi ? 'Guardar todos y salir' : 'Guardar y salir';
    const discardLabel = multi ? 'Descartar todos y salir' : 'Descartar y salir';

    const overlay = document.createElement('div');
    overlay.className = 'uv-modal-backdrop uv-modal-backdrop-dialog';
    overlay.innerHTML = `
      <div class="uv-dialog uv-dialog-warning uv-exit-dialog" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="uv-dialog-icon uv-dialog-icon-warning">${icons.warning}</div>
        <div class="uv-dialog-content">
          <h2 class="uv-dialog-title" id="${titleId}">${escapeHtml(title)}</h2>
          <p class="uv-dialog-message">${message}</p>
          ${list}
          <p class="uv-dialog-detail">Si descartas los cambios, se perderán permanentemente.</p>
        </div>
        <div class="uv-dialog-actions">
          <button type="button" class="uv-btn" data-action="cancel">Cancelar</button>
          <button type="button" class="uv-btn uv-btn-danger-ghost" data-action="discard">${discardLabel}</button>
          <button type="button" class="uv-btn uv-btn-primary" data-action="save">${saveLabel}</button>
        </div>
      </div>`;

    root.appendChild(overlay);

    const controller = new AbortController();
    let settled = false;

    const finish = (value: ExitDecision) => {
      if (settled) {
        return;
      }
      settled = true;
      controller.abort();
      dismiss(overlay);
      window.setTimeout(() => previouslyFocused?.focus?.(), 160);
      resolve(value);
    };

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish('cancel');
        }
      },
      { capture: true, signal: controller.signal }
    );

    overlay.addEventListener(
      'click',
      (event) => {
        if (event.target === overlay) {
          finish('cancel');
        }
      },
      { signal: controller.signal }
    );

    overlay
      .querySelector<HTMLElement>('[data-action="cancel"]')
      ?.addEventListener('click', () => finish('cancel'), { signal: controller.signal });
    overlay
      .querySelector<HTMLElement>('[data-action="discard"]')
      ?.addEventListener('click', () => finish('discard'), { signal: controller.signal });
    overlay
      .querySelector<HTMLElement>('[data-action="save"]')
      ?.addEventListener('click', () => finish('save'), { signal: controller.signal });

    attachFocusTrap(overlay, controller.signal);
    window.setTimeout(
      () => overlay.querySelector<HTMLElement>('[data-action="save"]')?.focus(),
      30
    );
  });
}
