

const TYPED_SEPARATORS = ",;\n\r\t";

const PARAM_SEPARATOR = ",";

function scan(text, separators) {
  const parts = [];
  let field = "";
  let open = false;
  let atStart = true;
  let split = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (open) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else open = false;
      continue;
    }
    if (separators.includes(ch)) {
      parts.push(field);
      field = "";
      atStart = true;
      split = true;
      continue;
    }
    if (atStart && ch === '"') {
      open = true;
      field = "";
      atStart = false;
      continue;
    }
    if (!/\s/.test(ch)) atStart = false;
    field += ch;
  }
  parts.push(field);
  return { parts, open, split };
}

export function splitChipText(text) {
  return scan(text, TYPED_SEPARATORS).parts;
}

export function commitsOnType(value) {
  return value.length > 0 && TYPED_SEPARATORS.includes(value[value.length - 1]) && !scan(value, TYPED_SEPARATORS).open;
}

export function commitsOnPaste(text) {
  return scan(text, TYPED_SEPARATORS).split;
}

function quoteForParam(entry) {
  return entry.includes(PARAM_SEPARATOR) || entry.trimStart().startsWith('"')
    ? `"${entry.replaceAll('"', '""')}"`
    : entry;
}

export function joinChipParam(entries) {
  return entries.map(quoteForParam).join(PARAM_SEPARATOR);
}

export function splitChipParam(value) {
  return scan(value, PARAM_SEPARATOR).parts;
}
