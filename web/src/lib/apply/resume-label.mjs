
const RESUME_LABEL_RX =
  /resume|résumé|\bcv\b|curr[ií]cul(?:um|o)|lebenslauf|резюме|życiorys|özgeçmiş|履歴書|職務経歴書|简历|簡歷|履歷|이력서|السيرة الذاتية|रिज्यूमे|बायोडाटा|riwayat hidup/iu;

export function isResumeLabel(label) {
  return RESUME_LABEL_RX.test(label || "");
}
