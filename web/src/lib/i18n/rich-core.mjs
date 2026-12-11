export const RICH_TOKEN_RE = /<(\w+)>([\s\S]*?)<\/\1>|\{(\w+)\}/g;

export function applyRichParts(text, parts, wrap = (node, _key) => node) {
  const out = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(RICH_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    const [whole, tag, chunk, slot] = match;
    const name = tag ?? slot;
    const part = parts[name];
    if (part === undefined) {
      out.push(whole);
    } else {
      const node = typeof part === "function" ? part(chunk ?? "") : part;
      out.push(wrap(node, key++));
    }
    last = index + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
