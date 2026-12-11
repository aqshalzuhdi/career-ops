

export const STATUS_ALIAS = {

  evaluada: "EVALUATED",
  condicional: "EVALUATED",
  hold: "EVALUATED",
  evaluar: "EVALUATED",
  verificar: "EVALUATED",
  "değerlendirildi": "EVALUATED",
  degerlendirildi: "EVALUATED",
  "已评估": "EVALUATED",
  "已評估": "EVALUATED",
  evaluado: "EVALUATED",

  spec: "SPECULATIVE",
  gambit: "SPECULATIVE",

  aplicado: "APPLIED",
  enviada: "APPLIED",
  aplicada: "APPLIED",
  sent: "APPLIED",
  "başvuruldu": "APPLIED",
  basvuruldu: "APPLIED",
  "已投递": "APPLIED",
  "已申请": "APPLIED",
  "已投遞": "APPLIED",
  "已申請": "APPLIED",

  respondido: "RESPONDED",
  "yanıt verildi": "RESPONDED",
  "yanıt_verildi": "RESPONDED",
  "yanit verildi": "RESPONDED",
  yanit_verildi: "RESPONDED",
  respondida: "RESPONDED",
  "已回复": "RESPONDED",
  "已回覆": "RESPONDED",
  contestada: "RESPONDED",

  screening: "ASSESSMENT",
  "online assessment": "ASSESSMENT",
  online_assessment: "ASSESSMENT",
  "online screening": "ASSESSMENT",
  "笔试": "ASSESSMENT",
  "测评": "ASSESSMENT",
  "筆試": "ASSESSMENT",
  "測評": "ASSESSMENT",

  entrevista: "INTERVIEW",
  "mülakat": "INTERVIEW",
  mulakat: "INTERVIEW",
  "面试": "INTERVIEW",
  "面試": "INTERVIEW",

  oferta: "OFFER",
  teklif: "OFFER",
  "录用": "OFFER",
  "錄用": "OFFER",

  rechazado: "REJECTED",
  rechazada: "REJECTED",
  reddedildi: "REJECTED",
  "已拒绝": "REJECTED",
  "被拒": "REJECTED",
  "已拒絕": "REJECTED",

  descartado: "DISCARDED",
  descartada: "DISCARDED",
  cerrada: "DISCARDED",
  cancelada: "DISCARDED",
  "iptal edildi": "DISCARDED",
  iptal_edildi: "DISCARDED",
  "ıptal edildi": "DISCARDED",
  "ıptal_edildi": "DISCARDED",
  lapsed: "DISCARDED",
  "已放弃": "DISCARDED",
  "放弃": "DISCARDED",
  "已关闭": "DISCARDED",
  "已放棄": "DISCARDED",
  "放棄": "DISCARDED",
  "已關閉": "DISCARDED",
  duplicado: "DISCARDED",
  repost: "DISCARDED",

  no_aplicar: "SKIP",
  "no aplicar": "SKIP",
  skip: "SKIP",
  monitor: "SKIP",
  "geo blocker": "SKIP",
  geo_blocker: "SKIP",
  "uygun değil": "SKIP",
  "uygun_değil": "SKIP",
  "uygun degil": "SKIP",
  uygun_degil: "SKIP",
  "不投": "SKIP",
  "跳过": "SKIP",
  "跳過": "SKIP",

  contratado: "HIRED",
  contratada: "HIRED",
  hired: "HIRED",
  accepted: "HIRED",
  accept: "HIRED",
  "kabul edildi": "HIRED",
  kabul_edildi: "HIRED",
  "işe alındı": "HIRED",
  "ise alindi": "HIRED",
  "işe alindi": "HIRED",
  "已入职": "HIRED",
  "已入職": "HIRED",
};

function foldStatus(s) {
  return String(s ?? "")
    .replace(/\*\*/g, "")
    .trim()
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u0307/gu, "");
}

export function canonStatus(s) {
  const k = foldStatus(s);
  if (k === "" || k === "-" || k === "-") return "DISCARDED";
  return STATUS_ALIAS[k] ?? k.toUpperCase();
}
