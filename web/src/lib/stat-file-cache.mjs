import fs from "node:fs";

const slots = new Map();

function stamp(st) {
  return `${st.mtimeNs}:${st.size}:${st.ctimeNs}`;
}

function fileStamp(file) {
  try {
    return stamp(fs.statSync(file, { bigint: true }));
  } catch (err) {
    if (err && err.code === "ENOENT") return "missing";
    if (err && err.code) return `err:${err.code}`;
    throw err;
  }
}

function dependencyToken(deps) {
  if (!deps || deps.length === 0) return "";
  return `\n${deps.map(fileStamp).join("\n")}`;
}

export function cachedFileValue(file, kind, parse, deps) {
  const key = `${file}\0${kind}`;
  let st;
  try {
    st = fs.statSync(file, { bigint: true });
  } catch (err) {
    if (err && err.code === "ENOENT") {
      slots.delete(key);
      return null;
    }
    throw err;
  }
  const token = stamp(st) + dependencyToken(deps);
  const hit = slots.get(key);
  if (hit && hit.token === token) return hit.value;

  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {

    if (err && err.code === "ENOENT") {
      slots.delete(key);
      return null;
    }
    throw err;
  }
  const value = parse(text);
  let after;
  try {
    after = fs.statSync(file, { bigint: true });
  } catch (err) {
    if (err && err.code === "ENOENT") return value;
    throw err;
  }
  if (stamp(after) + dependencyToken(deps) === token) slots.set(key, { token, value });
  return value;
}
