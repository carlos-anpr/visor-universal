export interface SearchRequest {
  document: string; query: string; caseSensitive: boolean; regex: boolean; replace: string;
}
export interface Match { from: number; to: number; substitute?: string }
export interface SearchResult { matches: Match[]; truncated: boolean; error?: string }
const maxMatches = 100_000;

function substitution(template: string, match: RegExpExecArray, source: string) {
  return template.replace(/\$([$&\x60']|<[^>]+>|\d{1,2})/g, (token, symbol: string) => {
    if (symbol === '$') return '$';
    if (symbol === '&') return match[0];
    if (symbol === '\x60') return source.slice(0, match.index);
    if (symbol === "'") return source.slice(match.index + match[0].length);
    if (symbol.startsWith('<')) return match.groups ? match.groups[symbol.slice(1, -1)] ?? '' : token;
    const index = Number(symbol);
    if (index >= 1 && index < match.length) return match[index] ?? '';
    if (symbol.length === 2 && Number(symbol[0]) >= 1 && Number(symbol[0]) < match.length) {
      return (match[Number(symbol[0])] ?? '') + symbol[1];
    }
    return token;
  });
}
export function findMatches(input: SearchRequest): SearchResult {
  const { document, query, caseSensitive, regex, replace } = input;
  const matches: Match[] = [];
  if (!query) return { matches, truncated: false };
  let expression: RegExp;
  try {
    expression = new RegExp(regex ? query : query.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&'), 'gmu' + (caseSensitive ? '' : 'i'));
  } catch { return { matches, truncated: false, error: 'Expresión regular no válida.' }; }
  let match: RegExpExecArray | null;
  let storedSubstitutes = 0;
  while ((match = expression.exec(document))) {
    if (matches.length >= maxMatches) return { matches, truncated: true };
    const from = match.index, to = expression.lastIndex;
    const substitute = regex ? substitution(replace, match, document) : replace;
    storedSubstitutes += substitute.length;
    if (storedSubstitutes > 8_000_000) {
      return { matches: [], truncated: false, error: 'El reemplazo produce demasiado texto. Acota la búsqueda.' };
    }
    matches.push({ from, to, substitute });
    if (from === to) expression.lastIndex = to + (document.codePointAt(to)! > 0xffff ? 2 : 1);
  }
  return { matches, truncated: false };
}
