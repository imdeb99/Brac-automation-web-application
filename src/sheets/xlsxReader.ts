import ExcelJS from "exceljs";
import { CellColor } from "../render/template.js";

export interface XlsxCell {
  value: string;
  textColor: CellColor;
  bgColor: CellColor;
  bold: boolean;
  runs?: { text: string; color: CellColor; bold?: boolean }[];
}

export interface XlsxTab {
  title: string;
  headers: string[];
  rows: XlsxCell[][];
  redCellCount: number;
  redRows: number[];
  redCols: number[];
  ws: ExcelJS.Worksheet;
}

function argbToRgb(argb?: string): CellColor | null {
  if (!argb) return null;
  const a = argb.length === 8 ? argb.slice(2) : argb;
  if (a.length !== 6) return null;
  return { r: parseInt(a.slice(0, 2), 16), g: parseInt(a.slice(2, 4), 16), b: parseInt(a.slice(4, 6), 16) };
}

export function cellText(cell: ExcelJS.Cell): string {
  if (!cell) return "";
  const v: any = cell.value;
  if (v === null || v === undefined) return "";
  // merged slave: follow .master up to the topmost unmerged cell
  let cur = cell;
  while ((cur as any)?.isMerged && (cur as any).master !== undefined) {
    cur = (cur as any).master;
  }
  // Now extract value from the final cell (cur), not recursive call
  const fv: any = cur.value;
  if (fv === null || fv === undefined) return "";
  if (typeof fv === "string") return fv;
  if (typeof fv === "number") return String(fv);
  if (typeof fv === "boolean") return fv ? "TRUE" : "FALSE";
  if (fv instanceof Date) {
    const d = fv;
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }
  if (fv.richText) return fv.richText.map((r: any) => r.text).join("");
  if (fv.result !== undefined) return cellText({ value: fv.result } as any);
  if (fv.text !== undefined) return String(fv.text);
  if (fv.error) return "";
  return "";
}

export function normalize(s: string): string {
  if (s === null || s === undefined) return "";
  let t = String(s).normalize("NFC");
  t = t.replace(/\u200C/g, "").replace(/\u200D/g, "");
  t = t.replace(/\s+/g, " ");
  return t.trim();
}

/** Expected failure while reading a sheet; `message` is Bengali and safe to show to the user. */
export class SheetError extends Error {}

const FETCH_TIMEOUT_MS = 30_000;
const MAX_XLSX_BYTES = 20 * 1024 * 1024;

export function extractSpreadsheetId(input: string): string {
  const value = String(input ?? "").trim();
  const id = value.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? value;
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new SheetError("লিংকটি সঠিক নয়।");
  return id;
}

export async function fetchXlsx(spreadsheetId: string): Promise<ExcelJS.Workbook> {
  const id = extractSpreadsheetId(spreadsheetId);
  let res: Response;
  let buf: ArrayBuffer;
  try {
    res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (Number(res.headers.get("content-length")) > MAX_XLSX_BYTES) throw new SheetError("শিটটি অনেক বড় (সর্বোচ্চ ২০ MB)।");
    buf = await res.arrayBuffer();
  } catch (err) {
    if (err instanceof SheetError) throw err;
    throw new SheetError("গুগলের সাথে সংযোগ করা যায়নি। একটু পরে আবার চেষ্টা করুন।");
  }
  const type = res.headers.get("content-type") || "";
  // Google answers with an HTML sign-in page when the sheet is private or downloads are disabled.
  if (!res.ok || (!type.includes("spreadsheet") && !type.includes("octet"))) {
    throw new SheetError("শিটটি শেয়ার করা নেই বা ডাউনলোড বন্ধ আছে।");
  }
  if (buf.byteLength > MAX_XLSX_BYTES) throw new SheetError("শিটটি অনেক বড় (সর্বোচ্চ ২০ MB)।");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 20;
const cache = new Map<string, { wb: ExcelJS.Workbook; expires: number }>();

/** Keeps a sheet in memory between the scan, mapping and generate steps. `fresh` re-downloads it. */
export async function loadWorkbook(spreadsheetId: string, fresh = false): Promise<ExcelJS.Workbook> {
  const hit = cache.get(spreadsheetId);
  if (!fresh && hit && hit.expires > Date.now()) return hit.wb;
  const wb = await fetchXlsx(spreadsheetId);
  cache.delete(spreadsheetId);
  cache.set(spreadsheetId, { wb, expires: Date.now() + CACHE_TTL_MS });
  if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return wb;
}

export function readWorksheet(ws: ExcelJS.Worksheet): XlsxTab {
  if (!ws) throw new Error("Worksheet not found");
  const rows: XlsxCell[][] = [];
  const redRows = new Set<number>();
  const redCols = new Set<number>();
  let redCellCount = 0;
  const maxRow = ws.rowCount || ws.actualRowCount || 0;
  const maxCol = ws.columnCount || ws.actualColumnCount || 0;
  for (let r = 1; r <= maxRow; r++) {
    const row = ws.getRow(r);
    const cells: XlsxCell[] = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      const font = cell.font || {};
      const bold = !!font.bold;
      let textColor: CellColor = { r: 0, g: 0, b: 0 };
      if (font.color?.argb) { const cc = argbToRgb(font.color.argb); if (cc) textColor = cc; }
      let bgColor: CellColor = { r: 255, g: 255, b: 255 };
      const fill = cell.fill as any;
      if (fill?.fgColor?.argb && fill.pattern === "solid") { const cc = argbToRgb(fill.fgColor.argb); if (cc) bgColor = cc; }
      const text = normalize(cellText(cell));
      let runs: { text: string; color: CellColor; bold?: boolean }[] | undefined;
      const v: any = cell.value;
      if (v && v.richText) {
        runs = v.richText.map((rt: any) => {
          let c: CellColor = { r: 0, g: 0, b: 0 };
          if (rt.font?.color?.argb) { const cc = argbToRgb(rt.font.color.argb); if (cc) c = cc; }
          return { text: normalize(rt.text), color: c, bold: !!rt.font?.bold };
        });
      }
      const isRed = textColor.r > 150 && textColor.g < 100 && textColor.b < 100;
      if (isRed && text) { redCellCount++; redRows.add(r); redCols.add(c); }
      cells.push({ value: text, textColor, bgColor, bold, runs });
    }
    rows.push(cells);
  }
  const headers = (rows[0] || []).map(c => c.value);
  return { title: ws.name, headers, rows, redCellCount, redRows: [...redRows], redCols: [...redCols], ws };
}
