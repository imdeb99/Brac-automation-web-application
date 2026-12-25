const MAP: Record<string, string> = {
  "0": "০", "1": "১", "2": "২", "3": "৩", "4": "৪",
  "5": "৫", "6": "৬", "7": "৭", "8": "৮", "9": "৯"
};

export function toBengaliDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return "";
  const s = String(input);
  let out = "";
  for (const ch of s) {
    out += MAP[ch] ?? ch;
  }
  return out;
}

export function isNumeric(v: string | null | undefined): boolean {
  if (v === null || v === undefined) return false;
  const t = String(v).trim();
  if (t === "") return false;
  return /^-?\d+(\.\d+)?$/.test(t);
}

/** Reads "1500", "1,500" or "১,৫০০" as 1500; anything unreadable counts as 0. */
export function parseAmount(v: string | null | undefined): number {
  const ascii = String(v ?? "").replace(/[০-৯]/g, d => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/,/g, "").trim();
  return Number(ascii) || 0;
}
