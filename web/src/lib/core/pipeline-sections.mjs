

const SECTION_PAIRS = [
  ["Pending", "Processed"],
  ["Pendientes", "Procesadas"],
  ["Pendentes", "Processadas"],
  ["Offen", "Verarbeitet"],
  ["En attente", "Traitees"],
  ["In attesa", "Elaborati"],
  ["In afwachting", "Verwerkt"],
  ["Afventer", "Behandlede"],
  ["Venter", "Behandlet"],
  ["Oczekujące", "Przetworzone"],
  ["Bekleyenler", "İşlenenler"],
  ["Menunggu", "Diproses"],
  ["Ожидающие", "Обработанные"],
  ["Очікуючі", "Оброблені"],
  ["लंबित", "संसाधित"],
  ["대기", "처리 완료"],
];

const fold = (text) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const KIND = new Map(SECTION_PAIRS.flatMap(([pending, processed]) => [
  [fold(pending), { kind: "pending", processed }],
  [fold(processed), { kind: "processed" }],
]));

export function sectionKind(line) {
  const m = /^##[ \t]+(.+?)[ \t]*\r?$/.exec(line);
  return m ? KIND.get(fold(m[1]))?.kind ?? null : null;
}

export function processedHeadingFor(pendingLine) {
  const m = /^##[ \t]+(.+?)[ \t]*\r?$/.exec(pendingLine);
  return `## ${(m && KIND.get(fold(m[1]))?.processed) || "Processed"}`;
}
