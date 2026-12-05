import type { ToastLevel } from './types.js';
import { icons } from './icons.js';

const TOAST_LIFETIME = 3500;
const MAX_TOASTS = 4;

const LEVEL_ICONS: Record<ToastLevel, string> = {
  info: icons.info,
  success: icons.success,
  warning: icons.warning,
  error: icons.error
};

function toastContainer(): HTMLElement | null {
  return document.getElementById('uv-toasts');
}

function removeToast(element: HTMLElement): void {
  if (!element.isConnected || element.classList.contains('uv-toast-out')) {
    return;
  }
  element.classList.add('uv-toast-out');
  window.setTimeout(() => element.remove(), 190);
}

/** Muestra una notificación toast en la esquina inferior derecha. */
export function notify(message: string, level: ToastLevel = 'info'): void {
  const container = toastContainer();
  if (!container) {
    console.warn(`[${level}] ${message}`);
    return;
  }

  while (container.children.length >= MAX_TOASTS) {
    container.firstElementChild?.remove();
  }

  const safeLevel: ToastLevel = level in LEVEL_ICONS ? level : 'info';
  const element = document.createElement('div');
  element.className = `uv-toast uv-toast-${safeLevel}`;
  element.setAttribute('role', safeLevel === 'error' ? 'alert' : 'status');

  const icon = document.createElement('span');
  icon.className = 'uv-toast-icon';
  icon.innerHTML = LEVEL_ICONS[safeLevel];

  const text = document.createElement('div');
  text.className = 'uv-toast-text';
  text.textContent = message;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'uv-toast-close';
  close.title = 'Cerrar notificación';
  close.setAttribute('aria-label', 'Cerrar notificación');
  close.innerHTML = icons.close;

  element.append(icon, text, close);
  container.appendChild(element);

  let remaining = TOAST_LIFETIME;
  let startedAt = Date.now();
  let timer = window.setTimeout(() => removeToast(element), remaining);

  const pause = () => {
    window.clearTimeout(timer);
    remaining = Math.max(0, remaining - (Date.now() - startedAt));
    element.classList.add('uv-toast-paused');
  };

  const resume = () => {
    startedAt = Date.now();
    element.classList.remove('uv-toast-paused');
    timer = window.setTimeout(() => removeToast(element), remaining);
  };

  element.addEventListener('mouseenter', pause);
  element.addEventListener('mouseleave', resume);
  close.addEventListener('click', () => {
    window.clearTimeout(timer);
    removeToast(element);
  });
}
