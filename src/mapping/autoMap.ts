import config from "../config/mapping.json" with { type: "json" };

const aliases: Record<string, string[]> = config.aliases;

function norm(s: string): string {
  if (s === null || s === undefined) return "";
  let t = String(s).normalize("NFC");
  t = t.replace(/\u200C/g, "").replace(/\u200D/g, "");
  t = t.replace(/\./g, "");
  t = t.replace(/\s+/g, " ");
  return t.trim().toLowerCase();
}

export function autoMap(headers: string[]): Record<string, number | null> {
  const result: Record<string, number | null> = {};
  const fields = Object.keys(aliases);
  for (const f of fields) result[f] = null;
  const used = new Set<number>();

  for (const f of fields) {
    for (let i = 0; i < headers.length; i++) {
      if (used.has(i)) continue;
      if (!headers[i] || !String(headers[i]).trim()) continue;
      const h = norm(headers[i]);
      if (aliases[f].some(a => norm(a) === h)) { result[f] = i; used.add(i); break; }
    }
  }
  for (const f of fields) {
    if (result[f] !== null) continue;
    for (let i = 0; i < headers.length; i++) {
      if (used.has(i)) continue;
      if (!headers[i] || !String(headers[i]).trim()) continue;
      const h = norm(headers[i]);
      if (aliases[f].some(a => {
        const na = norm(a);
        return na.length >= 3 && h.includes(na);
      })) { result[f] = i; used.add(i); break; }
    }
  }
  return result;
}
