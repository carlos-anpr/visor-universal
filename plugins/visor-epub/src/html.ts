/**
 * Constructor de HTML seguro: solo emite etiquetas/atributos que el llamador
 * ya ha validado, escapa todo el texto y acumula en paralelo el texto plano
 * exacto (concatenación de nodos de texto) que tendrá el DOM resultante.
 */
export const ID_PREFIX = 'uv-epub-';

const VOID_TAGS = new Set(['br', 'hr', 'img', 'col', 'wbr']);

/** Tras cerrar estos bloques se emite un salto de línea (invisible) para separar palabras en el texto plano. */
const BLOCK_TAGS = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'section', 'article', 'aside',
  'header', 'footer', 'figure', 'figcaption', 'dt', 'dd', 'pre', 'table', 'ul', 'ol', 'dl', 'nav', 'main',
  'address', 'details', 'summary', 'hgroup', 'caption'
]);
/** Dentro de estos padres el parser HTML recolocaría el texto: ahí no se emite separador. */
const NO_TEXT_PARENTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup']);

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) =>
    char === '&' ? '&amp;' : char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '"' ? '&quot;' : '&#39;'
  );
}

/** Normaliza texto igual que lo hará el parser HTML (CRLF → LF, sin NUL). */
export function normalizeText(value: string): string {
  return value.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
}

export function safeId(value: string): string {
  return ID_PREFIX + value.replace(/[^A-Za-z0-9_.:-]/g, '_');
}

export class HtmlBuilder {
  private readonly parts: string[] = [];
  private readonly textParts: string[] = [];
  private readonly stack: string[] = [];

  open(tag: string, attrs: Record<string, string | undefined> = {}): void {
    let html = `<${tag}`;
    for (const [name, value] of Object.entries(attrs)) {
      if (value === undefined) {
        continue;
      }
      if (!/^[a-z][a-z0-9-]*$/.test(name) || /^on/i.test(name)) {
        continue;
      }
      html += ` ${name}="${escapeHtml(value)}"`;
    }
    html += '>';
    this.parts.push(html);
    if (!VOID_TAGS.has(tag)) {
      this.stack.push(tag);
    }
  }

  close(tag: string): void {
    if (VOID_TAGS.has(tag)) {
      return;
    }
    const index = this.stack.lastIndexOf(tag);
    if (index < 0) {
      return;
    }
    while (this.stack.length > index) {
      this.parts.push(`</${this.stack.pop()}>`);
    }
    if (BLOCK_TAGS.has(tag)) {
      this.separator();
    }
  }

  /** Salto de línea entre bloques (se colapsa visualmente; separa palabras en búsquedas). */
  separator(): void {
    const parent = this.stack[this.stack.length - 1];
    if ((parent && NO_TEXT_PARENTS.has(parent)) || this.stack.includes('pre')) {
      return;
    }
    if (this.textParts[this.textParts.length - 1]?.endsWith('\n')) {
      return;
    }
    this.parts.push('\n');
    this.textParts.push('\n');
  }

  text(value: string, inPre = false): void {
    let normalized = normalizeText(value);
    // El parser HTML descarta el salto de línea inicial de <pre>: se quita aquí
    // para que el texto plano coincida con el DOM en cualquier parser.
    if (inPre && normalized.startsWith('\n') && this.parts[this.parts.length - 1]?.startsWith('<pre')) {
      normalized = normalized.slice(1);
    }
    if (!normalized) {
      return;
    }
    this.parts.push(escapeHtml(normalized));
    this.textParts.push(normalized);
  }

  get plainText(): string {
    return this.textParts.join('');
  }

  finish(): { html: string; text: string } {
    while (this.stack.length > 0) {
      this.parts.push(`</${this.stack.pop()}>`);
    }
    return { html: this.parts.join(''), text: this.textParts.join('') };
  }
}
