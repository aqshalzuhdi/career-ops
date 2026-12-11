
export function statusFeedback(followupSeeded) {

  if (followupSeeded?.seeded === true && typeof followupSeeded.nextDate === "string" && followupSeeded.nextDate) {
    return { kind: "followup", date: followupSeeded.nextDate };
  }
  return { kind: "saved" };
}

export function savedLabel(feedback) {
  return feedback?.kind === "followup" ? `saved · follow-up ${feedback.date}` : "saved";
}
