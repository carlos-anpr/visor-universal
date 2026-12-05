import { foldService, StreamLanguage, type StreamParser } from '@codemirror/language';

const batch: StreamParser<null> = {
  startState: () => null,
  token(stream) {
    if (stream.sol() && stream.match(/^\s*@?(?:rem(?:\s|$)|::)/i)) {
      stream.skipToEnd(); return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match(/^(?:%[^%\s]+%|%%?[0-9A-Za-z*]|![^!\s]+!)/)) return 'variableName.special';
    if (stream.match(/^"[^"]*(?:"|$)/)) return 'string';
    if (stream.match(/^:[^\s:]+/)) return 'labelName';
    if (stream.match(/^@?(?:call|cd|choice|copy|del|echo|endlocal|exit|for|goto|if|mkdir|move|pause|set|setlocal|shift|start|type)(?![\w-])/i)) {
      return 'keyword';
    }
    if (stream.match(/^\d+(?![\w-])/)) return 'number';
    if (stream.match(/^[&|<>^()]/)) return 'operator';
    if (!stream.eatWhile(/[\w.-]/)) stream.next();
    return null;
  },
};

export const batchMode = () => StreamLanguage.define(batch);
export function simpleFold(sections = false) {
  return foldService.of((state, from, to) => {
    const doc = state.doc;
    const current = doc.lineAt(from);
    if (!current.text.trim() || current.number === doc.lines) return null;
    const chapter = /^\s*\[\[?[^\]]+\]\]?\s*(?:[#;].*)?$/;
    const section = sections && chapter.test(current.text);
    const indentation = (line: string) => /^\s*/.exec(line)![0].replaceAll('\t', '  ').length;
    const base = indentation(current.text);
    let end = to;
    for (let n = current.number + 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (!line.text.trim()) continue;
      if (section ? chapter.test(line.text) : indentation(line.text) <= base) break;
      end = line.to;
    }
    return end > to ? { from: to, to: end } : null;
  });
}
