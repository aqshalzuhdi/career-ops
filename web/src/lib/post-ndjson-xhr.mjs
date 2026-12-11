
export function postNdjsonXhr(url, body, onEvent) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Accept", "application/x-ndjson, application/json");
    let seen = 0;
    let carry = "";

    const readEvent = (line) => {
      try {
        return JSON.parse(line);
      } catch {
        return undefined;
      }
    };

    const consume = (finished) => {
      if (xhr.status >= 400) return;
      const text = xhr.responseText || "";
      const fresh = text.slice(seen);
      seen = text.length;
      const parts = (carry + fresh).split("\n");
      carry = finished ? "" : (parts.pop() ?? "");
      for (const raw of parts) {
        const line = raw.trim();
        if (!line) continue;
        const ev = readEvent(line);
        if (ev !== undefined) onEvent(ev);
      }
    };

    xhr.onprogress = () => consume(false);
    xhr.onload = () => {
      consume(true);
      let errorBody = null;
      if (xhr.status >= 400) {
        try {
          errorBody = JSON.parse(xhr.responseText);
        } catch {
          errorBody = { error: xhr.responseText?.slice(0, 200) || `HTTP ${xhr.status}` };
        }
      }
      resolve({ status: xhr.status, errorBody });
    };
    xhr.onerror = () => reject(new Error("Network error during Discover"));
    xhr.onabort = () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      reject(err);
    };
    xhr.send(JSON.stringify(body));
  });
}
