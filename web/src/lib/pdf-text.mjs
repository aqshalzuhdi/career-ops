

const loadPdfJs = () => import("pdfjs-dist/legacy/build/pdf.mjs");

export async function extractPdfText(bytes, { maxPages, maxChars, messages, load = loadPdfJs }) {
  let getDocument;
  try {
    ({ getDocument } = await load());
  } catch (error) {
    if (messages.unavailable) throw new Error(messages.unavailable);
    throw error;
  }
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, stopAtErrors: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > maxPages) throw new Error(messages.tooManyPages);
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      text += items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("") + "\n\n";
      page.cleanup();
      if (text.length > maxChars) throw new Error(messages.tooMuchText);
    }
    if (!text.trim()) throw new Error(messages.noText);
    return text.trim();
  } catch (error) {
    if (error?.name === "PasswordException") throw new Error(messages.password);
    if (error?.name === "InvalidPDFException") throw new Error(messages.invalid);
    throw error;
  } finally {
    await task.destroy();
  }
}
