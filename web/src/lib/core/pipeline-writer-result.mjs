

export function pipelineWriterResult(stdout, stderr, exit) {
  const last = String(stdout ?? "").trim().split("\n").pop()?.trim() ?? "";
  if (last) {
    try {
      const parsed = JSON.parse(last);
      if (parsed && typeof parsed === "object" && typeof parsed.added === "number") {
        return parsed.error ? { added: parsed.added, error: String(parsed.error) } : { added: parsed.added };
      }
    } catch {

    }
  }

  const said = String(stderr ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^Node\.js v\d/.test(l));
  const why = said.find((l) => /^\w*Error\b/.test(l)) ?? said.pop();
  const how = exit?.signal ? `killed by ${exit.signal}` : exit?.code ? `exit code ${exit.code}` : "no result";
  return { added: 0, error: `pipeline writer failed (${how})${why ? `: ${why.slice(0, 200)}` : ""}` };
}
