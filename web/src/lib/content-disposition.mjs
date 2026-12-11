import path from "node:path";

function contentDisposition(type, filename) {
  const ascii = filename.replace(/[^\x20-\x7E]/g, "?").replace(/(["\\])/g, "\\$1");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export function inlineDisposition(filename) {
  return contentDisposition("inline", filename);
}

export function attachmentDisposition(filename) {
  return contentDisposition("attachment", filename);
}

export function cvPdfDisposition(file, downloadFlag) {
  const filename = path.basename(file);
  return downloadFlag === "1" ? attachmentDisposition(filename) : inlineDisposition(filename);
}
