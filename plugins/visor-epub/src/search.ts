/** Búsqueda insensible a mayúsculas y acentos con correspondencia exacta de offsets. */

export interface FoldedText {
  folded: string;
  /** Para cada unidad de `folded`, offset inicial del carácter original. */
  starts: number[];
  /** Para cada unidad de `folded`, offset final del carácter original. */
  ends: number[];
}

export function foldChar(char: string): string {
  return char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function foldText(text: string): FoldedText {
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of text) {
    const end = offset + char.length;
    const f = foldChar(char);
    for (let index = 0; index < f.length; index += 1) {
      starts.push(offset);
      ends.push(end);
    }
    folded += f;
    offset = end;
  }
  return { folded, starts, ends };
}

export function foldQuery(query: string): string {
  return Array.from(query.trim().replace(/\s+/g, ' ')).map(foldChar).join('');
}

export interface SearchMatch {
  chapter: number;
  /** Offsets en el texto original del capítulo. */
  start: number;
  end: number;
  /** Fragmento de contexto para mostrar. */
  snippet: string;
}

export function findInText(text: string, query: string): Array<{ start: number; end: number }> {
  const needle = foldQuery(query);
  if (!needle) {
    return [];
  }
  const { folded, starts, ends } = foldText(text);
  const out: Array<{ start: number; end: number }> = [];
  let from = 0;
  for (;;) {
    const index = folded.indexOf(needle, from);
    if (index < 0) {
      break;
    }
    out.push({ start: starts[index]!, end: ends[index + needle.length - 1]! });
    from = index + needle.length;
  }
  return out;
}

export function searchChapters(
  chapters: ReadonlyArray<{ text: string }>,
  query: string,
  limit = 10_000
): SearchMatch[] {
  const matches: SearchMatch[] = [];
  chapters.forEach((chapter, chapterIndex) => {
    if (matches.length >= limit) {
      return;
    }
    for (const { start, end } of findInText(chapter.text, query)) {
      const from = Math.max(0, start - 40);
      const to = Math.min(chapter.text.length, end + 40);
      matches.push({
        chapter: chapterIndex,
        start,
        end,
        snippet: chapter.text.slice(from, to).replace(/\s+/g, ' ').trim()
      });
      if (matches.length >= limit) {
        break;
      }
    }
  });
  return matches;
}
