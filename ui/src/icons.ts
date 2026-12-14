import { normalizeExtension } from './util.js';

const STROKE =
  'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

function svg(paths: string): string {
  return `<svg viewBox="0 0 24 24" ${STROKE} class="uv-icon" aria-hidden="true" focusable="false">${paths}</svg>`;
}

const DOC_BASE =
  '<path d="M7 3.5h6.5l4 4V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/>' +
  '<path d="M13.5 3.5v4h4"/>';

export type FileKind =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'slides'
  | 'image'
  | 'text'
  | 'code'
  | 'archive'
  | 'audio'
  | 'video'
  | 'font'
  | 'ebook'
  | 'generic';

const KIND_BY_EXTENSION: Record<string, FileKind> = {
  pdf: 'pdf',
  doc: 'word',
  docx: 'word',
  docm: 'word',
  rtf: 'word',
  odt: 'word',
  xls: 'excel',
  xlsx: 'excel',
  xlsm: 'excel',
  csv: 'excel',
  ods: 'excel',
  ppt: 'slides',
  pptx: 'slides',
  pptm: 'slides',
  odp: 'slides',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  svg: 'image',
  bmp: 'image',
  tif: 'image',
  tiff: 'image',
  heic: 'image',
  ico: 'image',
  txt: 'text',
  log: 'text',
  md: 'text',
  markdown: 'text',
  rst: 'text',
  json: 'code',
  jsonc: 'code',
  xml: 'code',
  html: 'code',
  htm: 'code',
  css: 'code',
  scss: 'code',
  js: 'code',
  mjs: 'code',
  cjs: 'code',
  ts: 'code',
  tsx: 'code',
  jsx: 'code',
  py: 'code',
  rs: 'code',
  java: 'code',
  c: 'code',
  h: 'code',
  cpp: 'code',
  hpp: 'code',
  cs: 'code',
  go: 'code',
  rb: 'code',
  php: 'code',
  sh: 'code',
  ps1: 'code',
  bat: 'code',
  sql: 'code',
  yml: 'code',
  yaml: 'code',
  toml: 'code',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  tgz: 'archive',
  gz: 'archive',
  bz2: 'archive',
  xz: 'archive',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
  flac: 'audio',
  m4a: 'audio',
  aac: 'audio',
  mp4: 'video',
  mkv: 'video',
  mov: 'video',
  avi: 'video',
  webm: 'video',
  wmv: 'video',
  woff: 'font',
  woff2: 'font',
  ttf: 'font',
  otf: 'font',
  epub: 'ebook',
  fb2: 'ebook',
  cbz: 'ebook'
};

const FILE_GLYPHS: Record<FileKind, string> = {
  pdf:
    DOC_BASE +
    '<path d="M8.3 12.1h1.2c.8 0 1.4.6 1.4 1.3 0 .8-.6 1.3-1.4 1.3H8.3zM8.3 12.1v4.9"/>',
  word:
    DOC_BASE +
    '<path d="M8.3 12.1l1 4.9 1.3-3.3 1.3 3.3 1-4.9"/>',
  excel:
    DOC_BASE +
    '<path d="M8.3 12.2h6M8.3 15h6M11.3 12.2v4.9"/>',
  slides:
    DOC_BASE +
    '<rect x="8.1" y="12" width="6.8" height="4.4" rx=".7"/>' +
    '<path d="M12.5 16.4v1.5M10.8 17.9h3.4"/>',
  image:
    DOC_BASE +
    '<circle cx="9.6" cy="12.8" r="1"/>' +
    '<path d="M8.2 16.8l2.1-2.2 1.6 1.6 1.4-1.4 1.8 2"/>',
  text:
    DOC_BASE +
    '<path d="M8.3 12.4h6M8.3 15h6M8.3 17.6h4"/>',
  code:
    DOC_BASE +
    '<path d="M10.2 12.4l-1.8 1.7 1.8 1.7M13.3 12.4l1.8 1.7-1.8 1.7"/>',
  archive:
    DOC_BASE +
    '<path d="M10 12h3M10 14.2h3M11.5 12v2.2M10 16.4h3"/>',
  audio:
    DOC_BASE +
    '<path d="M9.2 17.2v-4.4l4.1-1v4.2"/>' +
    '<circle cx="8.3" cy="17.6" r="1.1"/>' +
    '<circle cx="12.4" cy="16.6" r="1.1"/>',
  video:
    DOC_BASE +
    '<rect x="7.9" y="12.1" width="6.9" height="4.9" rx="1"/>' +
    '<path d="M14.8 14.2l1.9-1.2v3.7l-1.9-1.2z"/>',
  font:
    DOC_BASE +
    '<path d="M8.7 17l2.7-6 2.7 6M9.8 14.8h3.2"/>',
  ebook:
    '<path d="M4.5 5.5A2.5 2.5 0 0 1 7 4h4.5v15H7a2.5 2.5 0 0 0-2.5 1.5z"/>' +
    '<path d="M19.5 5.5A2.5 2.5 0 0 0 17 4h-4.5v15H17a2.5 2.5 0 0 1 2.5 1.5z"/>',
  generic: DOC_BASE
};

/**
 * Emblema 2026: dos planos/hojas translúcidas que convergen en una «V» limpia
 * (prisma luminoso), con pliegue brillante y destello. Se pinta en monocromo
 * sobre el degradado índigo-azul-cian de `.uv-brand-mark` y `.uv-logo`.
 */
const APP_MARK =
  '<svg viewBox="0 0 24 24" class="uv-icon uv-app-mark" aria-hidden="true" focusable="false">' +
  '<path d="M3.9 3.7h5.15L12 19.9z" fill="currentColor" fill-opacity=".32" stroke="currentColor" stroke-width="1" stroke-linejoin="round" opacity=".92"/>' +
  '<path d="M20.1 3.7h-5.15L12 19.9z" fill="currentColor" fill-opacity=".72" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>' +
  '<path d="M14.95 3.7 12 19.9" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity=".9"/>' +
  '<path d="M19 0.7l.42.96.96.42-.96.42L19 3.46l-.42-.96-.96-.42.96-.42z" fill="currentColor" fill-opacity=".92"/>' +
  '</svg>';

export const icons = {
  appMark: APP_MARK,
  open: svg(
    '<path d="M3.5 8.6V6.4c0-.8.6-1.4 1.4-1.4h3.8L11 7.2h6.6c.8 0 1.4.6 1.4 1.4v1.2"/>' +
      '<path d="M3.9 9.8h16c.7 0 1.2.7 1 1.4l-1.6 6.1c-.2.7-.8 1.2-1.5 1.2H5c-.8 0-1.5-.7-1.5-1.5z"/>'
  ),
  save: svg(
    '<path d="M5.5 4h10.2L19 7.3v11.2A1.5 1.5 0 0 1 17.5 20h-12A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z"/>' +
      '<path d="M8 4v5h7V4M8 13h8v7H8z"/>'
  ),
  plugins: svg(
    '<rect x="4" y="4" width="6" height="6" rx="1.5"/>' +
      '<rect x="14" y="4" width="6" height="6" rx="1.5"/>' +
      '<rect x="4" y="14" width="6" height="6" rx="1.5"/>' +
      '<path d="M14 17h6M17 14v6"/>'
  ),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  chevronDown: svg('<path d="M6.5 9.5 12 15l5.5-5.5"/>'),
  chevronLeft: svg('<path d="M14.5 6.5 9 12l5.5 5.5"/>'),
  chevronRight: svg('<path d="M9.5 6.5 15 12l-5.5 5.5"/>'),
  info: svg(
    '<circle cx="12" cy="12" r="9"/>' +
      '<path d="M12 11v5"/>' +
      '<circle cx="12" cy="7.9" r=".9" fill="currentColor" stroke="none"/>'
  ),
  success: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16.4 9"/>'),
  warning: svg(
    '<path d="M10.3 4.6 2.9 17.3A1.8 1.8 0 0 0 4.4 20h15.2a1.8 1.8 0 0 0 1.6-2.7L13.7 4.6a2 2 0 0 0-3.4 0z"/>' +
      '<path d="M12 9v4.2"/>' +
      '<circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/>'
  ),
  error: svg('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  trash: svg(
    '<path d="M4 7h16"/>' +
      '<path d="M9.5 7V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8V7"/>' +
      '<path d="M6.3 7l.9 12.1c0 .5.5.9 1 .9h7.6c.5 0 1-.4 1-.9L17.7 7"/>' +
      '<path d="M10 11v5M14 11v5"/>'
  ),
  folder: svg(
    '<path d="M3.5 7.2c0-.8.6-1.4 1.4-1.4h4l1.9 1.9h7.3c.8 0 1.4.6 1.4 1.4v8.7c0 .8-.6 1.4-1.4 1.4H4.9c-.8 0-1.4-.6-1.4-1.4z"/>'
  ),
  package: svg(
    '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/>' +
      '<path d="M4 7.5 12 12l8-4.5M12 12v9"/>'
  ),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4.5V11h-6.4"/>'),
  arrowRight: svg('<path d="M4.5 12h15M13.5 6l6 6-6 6"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 6.5"/>'),
  sun: svg(
    '<circle cx="12" cy="12" r="4"/>' +
      '<path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/>'
  ),
  moon: svg('<path d="M20.2 14.8A8.2 8.2 0 0 1 9.2 3.8a8.5 8.5 0 1 0 11 11z"/>'),
  devices: svg(
    '<rect x="3" y="4.5" width="13" height="10" rx="1.6"/>' +
      '<path d="M6.5 18h6"/>' +
      '<rect x="14.5" y="9.5" width="6.5" height="10.5" rx="1.4" fill="var(--uv-surface, none)"/>' +
      '<circle cx="17.75" cy="17.5" r=".6" fill="currentColor" stroke="none"/>'
  ),
  split: svg(
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/>' +
      '<path d="M12 4.5v15"/>'
  ),
  swap: svg(
    '<path d="M7 8h11l-3-3"/>' +
      '<path d="M17 16H6l3 3"/>'
  ),
  fileUnknown: svg(
    '<path d="M7 3.5h6.5l4 4V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/>' +
      '<path d="M13.5 3.5v4h4"/>' +
      '<path d="M10.2 11.4c.3-.8 1-1.3 1.9-1.3 1.1 0 1.9.8 1.9 1.8 0 1.5-1.9 1.7-1.9 3.1"/>' +
      '<circle cx="12.1" cy="17" r=".9" fill="currentColor" stroke="none"/>'
  )
} as const;

export function fileKind(extension: string): FileKind {
  return KIND_BY_EXTENSION[normalizeExtension(extension)] ?? 'generic';
}

export function fileKindClass(extension: string): string {
  return `uv-kind-${fileKind(extension)}`;
}

export function fileIconSvg(extension: string): string {
  const glyph = FILE_GLYPHS[fileKind(extension)];
  return `<svg viewBox="0 0 24 24" ${STROKE} class="uv-file-glyph" aria-hidden="true" focusable="false">${glyph}</svg>`;
}
