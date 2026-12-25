export function normalize(s: string): string {
  if (s === null || s === undefined) return "";
  let t = String(s).normalize("NFC");
  t = t.replace(/\u200C/g, "").replace(/\u200D/g, "");
  t = t.replace(/\s+/g, " ");
  return t.trim();
}

export function toBengaliDigits(s: string): string {
  const map: Record<string, string> = { "0":"০","1":"১","2":"২","3":"৩","4":"৪","5":"৫","6":"৬","7":"৭","8":"৮","9":"৯" };
  return s.replace(/[0-9]/g, d => map[d]);
}

export interface ParsedMeta {
  month: string;
  officer: string;
  branch: string;
  area: string;
  region: string;
}

export function findHeaderRow(rows: string[][], maxScan = 30): number {
  for (let i = 0; i < Math.min(maxScan, rows.length); i++) {
    const joined = rows[i].map(normalize).join(" ");
    if (rows[i].some(c => normalize(c).startsWith("ক্রমিক"))) return i;
  }
  return -1;
}

const SUB_HEADER = ["কিস্তি নং", "তারিখ", "পরিমাণ", "তারিখ", "পরিমাণ", "সঞ্চয়"];

export function verifySubHeader(rows: string[][], H: number): boolean {
  if (H + 1 >= rows.length) return false;
  const cells = rows[H + 1].map(normalize);
  for (let k = 0; k < 6; k++) {
    if (cells[4 + k] !== SUB_HEADER[k]) return false;
  }
  return true;
}

export function parseMetadata(rows: string[][], H: number): ParsedMeta {
  const meta: ParsedMeta = { month: "", officer: "", branch: "", area: "", region: "" };
  const rowTexts = rows.slice(0, H).map(r => {
    const cells = r.map(normalize).filter(Boolean);
    // dedupe consecutive
    const deduped: string[] = [];
    for (const c of cells) { if (deduped.length === 0 || deduped[deduped.length-1] !== c) deduped.push(c); }
    return deduped.join(" ");
  });
  const text = rowTexts.join(" ");
  const mMatch = text.match(/মাসের নাম\s*[:ঃ]\s*(.+?)(?=কর্মীর নাম|শাখা|এলাকা|অঞ্চল|$)/);
  if (mMatch) {
    let val = mMatch[1].trim();
    val = val.replace(/\//g, " ");
    meta.month = toBengaliDigits(val);
  }
  const re = /(কর্মীর নাম|শাখা|এলাকা|অঞ্চল)\s*[:ঃ]\s*/g;
  const positions: { label: string; start: number; end: number }[] = [];
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(text)) !== null) {
    positions.push({ label: mm[1], start: mm.index, end: mm.index + mm[0].length });
  }
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const nextStart = i + 1 < positions.length ? positions[i + 1].start : text.length;
    const val = text.slice(p.end, nextStart).trim();
    const conv = toBengaliDigits(val);
    if (p.label === "কর্মীর নাম" && !meta.officer) meta.officer = conv;
    else if (p.label === "শাখা" && !meta.branch) meta.branch = conv;
    else if (p.label === "এলাকা" && !meta.area) meta.area = conv;
    else if (p.label === "অঞ্চল" && !meta.region) meta.region = conv;
  }
  return meta;
}
