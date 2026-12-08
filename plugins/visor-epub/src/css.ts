/**
 * Saneado de CSS del libro: se eliminan at-rules (@import, @font-face, @media…),
 * todo `url()`/`expression()`, colores y familias tipográficas (los controla el
 * lector) y se acotan los selectores bajo `scope`.
 */
const ALLOWED_PROPS = new Set([
  'text-align',
  'text-indent',
  'text-decoration',
  'text-decoration-line',
  'text-transform',
  'font-style',
  'font-weight',
  'font-variant',
  'font-size',
  'letter-spacing',
  'word-spacing',
  'vertical-align',
  'white-space',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'padding',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'border',
  'border-top',
  'border-bottom',
  'border-left',
  'border-right',
  'border-collapse',
  'border-spacing',
  'display',
  'float',
  'clear',
  'width',
  'max-width',
  'min-width',
  'height',
  'max-height',
  'list-style',
  'list-style-type',
  'list-style-position',
  'page-break-before',
  'page-break-after',
  'break-before',
  'break-after',
  'hyphens',
  'font-feature-settings'
]);

const SAFE_DISPLAY = /^(block|inline|inline-block|none|list-item|table|table-row|table-cell|table-caption|flex|inline-flex)$/i;
const RELATIVE_FONT_SIZE = /^(\d*\.?\d+(em|rem|%|ex|ch)|xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger|inherit)$/i;
const DANGEROUS_VALUE = /url\s*\(|expression\s*\(|javascript:|vbscript:|@import|\\|[<>{}]|behavior\s*:|-moz-binding/i;

export function sanitizeDeclarations(body: string): string {
  const out: string[] = [];
  for (const raw of body.split(';')) {
    const colon = raw.indexOf(':');
    if (colon < 0) {
      continue;
    }
    const prop = raw.slice(0, colon).trim().toLowerCase();
    let value = raw.slice(colon + 1).trim();
    if (!ALLOWED_PROPS.has(prop) || !value || value.length > 200 || DANGEROUS_VALUE.test(value)) {
      continue;
    }
    value = value.replace(/\s*!important\s*$/i, '');
    // La alineación general (izquierda/justificado) la elige el lector; del
    // libro solo se respetan centrados y alineaciones a la derecha.
    if (prop === 'text-align' && !/^(center|right|end)$/i.test(value)) {
      continue;
    }
    if (prop === 'display' && !SAFE_DISPLAY.test(value)) {
      continue;
    }
    if (prop === 'font-size' && !RELATIVE_FONT_SIZE.test(value)) {
      continue;
    }
    out.push(`${prop}: ${value}`);
  }
  return out.join('; ');
}

function scopeSelector(selector: string, scope: string): string | null {
  let sel = selector.trim();
  if (!sel || sel.length > 300 || /[<>\\@{}]|url\(/i.test(sel) || /:(?:root|host)\b/i.test(sel)) {
    return null;
  }
  sel = sel.replace(/#([A-Za-z_][\w-]*)/g, '#uv-epub-$1');
  // `html`/`body` del libro equivalen al contenedor del capítulo.
  sel = sel.replace(/^(?:html\b\s*)?(?:body\b)?/i, (match) => (match.trim() ? '\u0000' : ''));
  if (sel.startsWith('\u0000')) {
    const rest = sel.slice(1);
    if (!rest.trim()) {
      return scope;
    }
    return /^[.#[:]/.test(rest) ? `${scope}${rest}` : `${scope} ${rest.trim()}`;
  }
  return `${scope} ${sel}`;
}

export function sanitizeCss(css: string, scope = '.uv-epub-content'): string {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<\/?style[^>]*>/gi, '');
  const rules: string[] = [];
  let index = 0;
  const length = source.length;

  const skipBlock = (start: number): number => {
    let depth = 0;
    for (let cursor = start; cursor < length; cursor += 1) {
      const char = source[cursor];
      if (char === '{') {
        depth += 1;
      } else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          return cursor + 1;
        }
      }
    }
    return length;
  };

  while (index < length) {
    while (index < length && /\s/.test(source[index]!)) {
      index += 1;
    }
    if (index >= length) {
      break;
    }
    if (source[index] === '@') {
      const semicolon = source.indexOf(';', index);
      const brace = source.indexOf('{', index);
      if (brace >= 0 && (semicolon < 0 || brace < semicolon)) {
        index = skipBlock(brace);
      } else {
        index = semicolon >= 0 ? semicolon + 1 : length;
      }
      continue;
    }
    const brace = source.indexOf('{', index);
    if (brace < 0) {
      break;
    }
    const end = source.indexOf('}', brace);
    const selectorText = source.slice(index, brace);
    const body = source.slice(brace + 1, end < 0 ? length : end);
    index = end < 0 ? length : end + 1;
    if (body.includes('{')) {
      continue;
    }
    const selectors = selectorText
      .split(',')
      .map((selector) => scopeSelector(selector, scope))
      .filter((selector): selector is string => selector !== null);
    const declarations = sanitizeDeclarations(body);
    if (selectors.length > 0 && declarations) {
      rules.push(`${selectors.join(', ')} { ${declarations}; }`);
    }
  }
  return rules.join('\n');
}
