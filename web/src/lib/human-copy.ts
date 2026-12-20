const TECHNICAL_TERM_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [
    /The automated keyword-match\.mjs coverage check was not run in this headless pass \(no shell\)\./gi,
    "Pemeriksaan kata kunci otomatis belum dijalankan pada evaluasi ini.",
  ],
  [/\bdata\/pipeline\.md\b/gi, "daftar pipeline"],
  [/\bpipeline\.md\b/gi, "daftar pipeline"],
  [/\bconfig\/profile\.yml\b/gi, "profil karier"],
  [/\bprofile\.yml\b/gi, "profil karier"],
  [/\bmodes\/_profile\.md\b/gi, "personalisasi profil"],
  [/\bportals\.yml\b/gi, "konfigurasi portal"],
  [/\bkeyword-match\.mjs\b/gi, "pemeriksaan kata kunci"],
  [/\bcv\.md\b/gi, "CV utama"],
  [/\bcareer-ops-hq\/career-ops\b/gi, "repositori inti"],
];

export function humanizeTechnicalText(input: string): string {
  if (!input) return input;
  let output = input;
  for (const [pattern, replacement] of TECHNICAL_TERM_REPLACEMENTS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}
