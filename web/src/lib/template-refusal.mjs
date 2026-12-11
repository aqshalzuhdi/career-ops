
export class TemplateRefusal extends Error {
  
  constructor(message, status = 422, options = {}) {
    super(message, options);
    this.name = "TemplateRefusal";
    this.status = status;
  }
}

export function refusalFrom(e, prefix = "") {
  if (e && typeof e === "object" && "syscall" in e) return e;
  return new TemplateRefusal(prefix + (e instanceof Error ? e.message : String(e)));
}
