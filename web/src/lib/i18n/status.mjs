
export function translateStatus(t, status) {
  switch (status) {
    case "Evaluated":
      return t("Evaluated");
    case "Speculative":
      return t("Speculative");
    case "Applied":
      return t("Applied");
    case "Responded":
      return t("Responded");
    case "Assessment":
      return t("Assessment");
    case "Interview":
      return t("Interview");
    case "Offer":
      return t("Offer");
    case "Hired":
      return t("Hired");
    case "Rejected":
      return t("Rejected");
    case "Discarded":
      return t("Discarded");
    case "SKIP":
      return t("SKIP");
    default:
      return status;
  }
}
