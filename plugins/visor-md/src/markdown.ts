import MarkdownIt from 'markdown-it';
import anchor from 'markdown-it-anchor';
import footnote from 'markdown-it-footnote';
import deflist from 'markdown-it-deflist';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import mark from 'markdown-it-mark';
import createPurifier from 'dompurify';
import { element, escapeHtml } from './dom';
import type { PluginHostContext } from './contract';

const purifier = createPurifier(window);
const md = new MarkdownIt({ html: false, linkify: true });
md.use(footnote).use(deflist).use(sub).use(sup).use(mark)
  .use(anchor, { slugify: title => 'uvmd-' + (title.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-') || 'seccion') });

const alerts = {
  NOTE: ['Nota', 'M8 7v4m0-7v1 M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0'],
  TIP: ['Consejo', 'M5 11c0-2-2-2-2-5a5 5 0 0 1 10 0c0 3-2 3-2 5m-6 2h6m-5 2h4'],
  IMPORTANT: ['Importante', 'M2 3h12v8H8l-3 3v-3H2z M8 5v2m0 2v.1'],
  WARNING: ['Advertencia', 'M8 2l6 12H2z M8 6v3m0 2v.1'],
  CAUTION: ['Precaución', 'M5 2h6l3 3v6l-3 3H5l-3-3V5z M8 5v4m0 2v.1'],
} as const;

md.core.ruler.push('uvmd_blocks', state => {
  const tokens = state.tokens;
  for (const token of tokens) {
    if (token.map && (token.nesting === 1 || ['fence', 'code_block', 'hr'].includes(token.type))) {
      token.attrSet('data-line', String(token.map[0] + 1));
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    const opening = tokens[i];
    const paragraph = tokens[i + 1];
    const inline = tokens[i + 2];
    const first = inline?.children?.[0];
    if (paragraph?.type !== 'paragraph_open' || first?.type !== 'text') continue;
    if (opening.type === 'list_item_open') {
      const match = /^\[([ xX])\]\s+/.exec(first.content);
      if (!match || !opening.map) continue;
      first.content = first.content.slice(match[0].length);
      opening.attrJoin('class', 'uvmd-task-list-item');
      const box = new state.Token('html_inline', '', 0);
      box.content = '<input type="checkbox" class="uvmd-task-box" data-task-line="' +
        (opening.map[0] + 1) + '" aria-label="Cambiar estado de la tarea"' +
        (match[1] !== ' ' ? ' checked' : '') + '> ';
      inline.children!.unshift(box);
    }
    if (opening.type !== 'blockquote_open') continue;
    const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/i.exec(first.content);
    if (!match) continue;
    const kind = match[1].toUpperCase() as keyof typeof alerts;
    const [label, path] = alerts[kind];
    const closing = tokens.slice(i + 1).find(token => token.type === 'blockquote_close' && token.level === opening.level);
    if (closing) closing.tag = 'div';
    opening.tag = 'div';
    opening.attrJoin('class', 'uvmd-markdown-alert uvmd-markdown-alert-' + kind.toLowerCase());
    first.content = first.content.slice(match[0].length);
    if (!first.content) {
      inline.children!.shift();
      if (['softbreak', 'hardbreak'].includes(inline.children![0]?.type)) inline.children!.shift();
    }
    const title = new state.Token('html_block', '', 0);
    title.content = '<p class="uvmd-markdown-alert-title"><svg viewBox="0 0 16 16" width="16" height="16" ' +
      'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true"><path d="' + path + '"></path></svg>' + label + '</p>';
    tokens.splice(i + 1, inline.children!.length ? 0 : 3, title);
  }
});

function parseDelimited(text: string, separator: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && !field) quoted = true;
    else if (char === separator) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      row.push(field);
      if (row.length > 1 || field) rows.push(row);
      row = [];
      field = '';
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else field += char;
  }
  if (row.length || field) rows.push([...row, field]);
  return rows;
}

function code(content: string, info: string, line: string) {
  const lang = info.trim().split(/\s+/)[0].replace(/^\{?\.?/, '').replace(/\}$/, '').toLowerCase();
  const attr = line ? ' data-line="' + line + '"' : '';
  if (['mermaid', 'chart', 'chartjs'].includes(lang)) {
    const type = lang === 'mermaid' ? 'mermaid' : 'chart';
    return '<div class="uvmd-' + type + '-block"' + attr + '><pre class="uvmd-diagram-fallback"><code>' +
      escapeHtml(content) + '</code></pre></div>';
  }
  if (lang === 'csv' || lang === 'tsv') {
    const [head, ...rows] = parseDelimited(content, lang === 'csv' ? ',' : '\t');
    if (!head) return '';
    const columns = rows.reduce((max, row) => Math.max(max, row.length), head.length);
    const cells = (row: string[], tag: string) => '<tr>' + Array.from({ length: columns }, (_, i) =>
      '<' + tag + '>' + escapeHtml(row[i] ?? '') + '</' + tag + '>').join('') + '</tr>';
    return '<div class="uvmd-table-wrap"' + attr + '><table><thead>' + cells(head, 'th') +
      '</thead><tbody>' + rows.map(row => cells(row, 'td')).join('') + '</tbody></table></div>';
  }
  return '<div class="uvmd-code-block"' + attr + '><div class="uvmd-code-header"><span class="uvmd-code-lang">' +
    escapeHtml(lang || 'Texto') +
    '</span><button type="button" class="uvmd-code-copy">Copiar</button></div><pre><code class="hljs" data-code-language="' +
    escapeHtml(lang) + '">' + escapeHtml(content) + '</code></pre></div>';
}

export async function highlightCode(root: ParentNode, active: () => boolean) {
  const blocks = root.querySelectorAll<HTMLElement>('.uvmd-code-block code[data-code-language]:not([data-code-language=""])');
  if (!blocks.length || !active()) return;
  try {
    const { default: hljs } = await import('highlight.js/lib/common');
    if (!active()) return;
    for (const block of blocks) {
      const id = block.dataset.codeLanguage!;
      const language = hljs.getLanguage(id);
      if (!language) continue;
      const label = block.closest('.uvmd-code-block')?.querySelector('.uvmd-code-lang');
      if (label) label.textContent = language.name ?? id;
      const result = hljs.highlight(block.textContent ?? '', { language: id, ignoreIllegals: true });
      const colored = purifier.sanitize(result.value, { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'], RETURN_DOM_FRAGMENT: true });
      if (colored) block.replaceChildren(colored);
    }
  } catch { /* La vista conserva el código como texto. */ }
}

for (const name of ['fence', 'code_block']) md.renderer.rules[name] = (tokens, index) => {
  const token = tokens[index];
  return code(token.content, token.info, String(token.attrGet('data-line') ?? ''));
};
const renderImage = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, index, options, env, self) => {
  const token = tokens[index];
  token.attrSet('data-image', token.attrGet('src') ?? '');
  const source = token.attrIndex('src');
  if (source >= 0) token.attrs!.splice(source, 1);
  return renderImage(tokens, index, options, env, self);
};

let mathReady: Promise<void> | undefined;
let emojiReady: Promise<void> | undefined;
export async function renderMarkdown(text: string): Promise<DocumentFragment> {
  const optional = [];
  if (/\$|\\\[|\\\(|\\begin\{/.test(text)) optional.push(mathReady ??= import('@vscode/markdown-it-katex').then(({ default: katex }) => {
    md.use(typeof katex === 'function' ? katex : katex.default,
      { throwOnError: false, output: 'htmlAndMathml', strict: 'ignore', trust: false });
  }).catch(() => { mathReady = undefined; }));
  if (/:[\w+-]+:|:[-,'"]{0,3}[)(DopOsSzZP|*@/$]|;-?[)(]|[xXB8]-\)|<[/\\]?3/.test(text)) {
    optional.push(emojiReady ??= import('markdown-it-emoji').then(({ full }) => { md.use(full); })
      .catch(() => { emojiReady = undefined; }));
  }
  await Promise.all(optional);
  const fragment = purifier.sanitize(md.render(text), {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    FORBID_TAGS: ['style', 'form', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'script'],
    FORBID_ATTR: ['src', 'srcset', 'target'],
    RETURN_DOM_FRAGMENT: true,
  }) ?? document.createDocumentFragment();
  for (const heading of fragment.querySelectorAll<HTMLElement>('[id^="user-content-uvmd-"]')) {
    heading.id = heading.id.slice('user-content-'.length);
  }
  for (const list of fragment.querySelectorAll('.uvmd-task-list-item')) list.parentElement?.classList.add('uvmd-contains-task-list');
  for (const table of fragment.querySelectorAll('table')) {
    if (table.parentElement?.classList.contains('uvmd-table-wrap')) continue;
    const wrapper = element('div', 'table-wrap');
    table.replaceWith(wrapper);
    wrapper.append(table);
  }
  if (!text.trim()) {
    const empty = element('p', 'preview-empty');
    empty.textContent = 'La vista previa se actualizará al escribir.';
    fragment.append(empty);
  }
  return fragment;
}

const imageTypes = new Map([
  ['png','image/png'], ['jpg','image/jpeg'], ['jpeg','image/jpeg'], ['gif','image/gif'],
  ['webp','image/webp'], ['avif','image/avif'], ['bmp','image/bmp'], ['svg','image/svg+xml'], ['ico','image/x-icon'],
]);

function resolveImage(documentPath: string, source: string) {
  const relative = decodeURIComponent(source.split(/[?#]/, 1)[0]);
  if (!relative || /^(?:[\\/]|[a-z][a-z\d+.-]*:)/i.test(relative) || /[:\u0000-\u001f]/.test(relative)) return;
  const segments: string[] = [];
  for (const part of relative.split(/[\\/]/)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!segments.length) return;
      segments.pop();
    } else {
      if (/[. ]$/.test(part)) return;
      segments.push(part);
    }
  }
  const separator = documentPath.includes('\\') ? '\\' : '/';
  const base = documentPath.slice(0, Math.max(documentPath.lastIndexOf('/'), documentPath.lastIndexOf('\\')) + 1);
  const type = imageTypes.get(segments.at(-1)?.split('.').pop()?.toLowerCase() ?? '');
  if (base && type) return { path: base + segments.join(separator), type };
}

export async function loadImages(root: ParentNode, path: string, host: PluginHostContext,
  urls: Set<string>, active: () => boolean, embed = false) {
  await Promise.all([...root.querySelectorAll<HTMLImageElement>('img[data-image]')].map(async image => {
    const source = image.dataset.image!;
    try {
      if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(source)) {
        image.src = source;
        return;
      }
      const local = resolveImage(path, source);
      if (!local) throw new Error();
      const bytes = await host.readFile(local.path);
      if (!active()) return;
      const blob = new Blob([Uint8Array.from(bytes)], { type: local.type });
      if (embed) {
        image.src = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } else {
        const url = URL.createObjectURL(blob);
        urls.add(url);
        image.src = url;
      }
    } catch {
      image.classList.add('uvmd-img-unresolved');
      image.alt ||= 'Imagen no disponible';
    }
  }));
}
