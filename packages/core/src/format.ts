/**
 * Re-indents JSON without parsing the values, so large numbers, duplicate keys and
 * escapes stay exactly as the server sent them. Returns undefined for invalid JSON.
 */
export function formatJson(text: string, indent = 2): string | undefined {
  try {
    JSON.parse(text);
  } catch {
    return undefined;
  }
  const out: string[] = [];
  let depth = 0;
  const newline = () => out.push('\n', ' '.repeat(depth * indent));
  const tokens = /"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g;
  let previous = '';
  for (const [token] of text.matchAll(tokens)) {
    const afterOpen = previous === '{' || previous === '[';
    if (token === '}' || token === ']') {
      depth--;
      if (!afterOpen) newline();
      out.push(token);
    } else {
      if (afterOpen) newline();
      if (token === ',') {
        out.push(',');
        newline();
      } else if (token === ':') {
        out.push(': ');
      } else {
        out.push(token);
        if (token === '{' || token === '[') depth++;
      }
    }
    previous = token;
  }
  return out.join('');
}

/**
 * For JSON whose `{{variables}}` are filled in later. Outside a text, such as in `{"id": {{id}}}`,
 * they are not valid JSON on their own. Returns undefined when something else is wrong.
 */
export function formatJsonTemplate(text: string): string | undefined {
  const variables: string[] = [];
  const plain = text.replace(/"(?:[^"\\]|\\.)*"|\{\{[^{}\r\n]+\}\}/g, (match) => {
    if (!match.startsWith('{{')) return match;
    variables.push(match);
    return `"\uE000${variables.length - 1}"`;
  });
  return formatJson(plain)?.replace(/"\uE000(\d+)"/g, (_, index: string) => variables[Number(index)]!);
}

const XML_TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>[]*(?:\[[\s\S]*?\])?[^>]*>|<\/?(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/g;

/** Indents XML for reading. Elements that hold only text stay on one line. */
export function formatXml(text: string, indent = 2): string {
  const tokens = [...text.matchAll(XML_TOKEN)].map((match) => match[0]).filter((t) => t.trim() !== '');
  if (tokens.join('').length === 0) return text;
  const lines: string[] = [];
  let depth = 0;
  const push = (line: string) => lines.push(' '.repeat(Math.max(0, depth) * indent) + line);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!.trim();
    if (token.startsWith('</')) {
      depth--;
      push(token);
    } else if (/^<[^!?]/.test(token) && !token.endsWith('/>')) {
      const next = tokens[i + 1];
      const afterNext = tokens[i + 2];
      if (next?.startsWith('</')) {
        push(token + next.trim());
        i += 1;
      } else if (next && !/^<(?!!\[CDATA\[)/.test(next) && afterNext?.startsWith('</')) {
        push(token + next.trim() + afterNext.trim());
        i += 2;
      } else {
        push(token);
        depth++;
      }
    } else {
      push(token);
    }
  }
  return lines.join('\n');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1000;
    unit++;
  } while (value >= 999.5 && unit < units.length - 1);
  return `${value < 10 ? value.toFixed(2) : value < 100 ? value.toFixed(1) : value.toFixed(0)} ${units[unit]}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1) return '<1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
