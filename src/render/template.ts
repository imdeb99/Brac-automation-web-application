import { readFileSync } from "fs";
import { join } from "path";
import { fontFaceCss } from "./fonts.js";
import { escapeHtml } from "../utils/html.js";

export interface CellColor { r: number; g: number; b: number; }

export interface MappedCell {
  value: string;
  textColor: CellColor;
  bgColor: CellColor;
  bold: boolean;
  runs?: { text: string; color: CellColor; bold?: boolean }[];
}

export interface Row {
  serial: number;
  name: MappedCell;
  memberNo: MappedCell;
  prevDate: MappedCell;
  installmentNo: MappedCell;
  scheduledDate: MappedCell;
  amount: MappedCell;
  actualDate: MappedCell;
  actualAmount: MappedCell;
  savings: MappedCell;
  comment: MappedCell;
  sheetRow: number;
}

export interface HeaderFields {
  month: string;
  officer: string;
  branch: string;
  area: string;
  region: string;
}

export interface RenderOptions {
  colorMode: "sheet" | "blackwhite";
  rowsPerPage: number;
}

const LOGO_B64 = readFileSync(join(process.cwd(), "assets", "brac-logo.png")).toString("base64");
export const LOGO_URI = `data:image/png;base64,${LOGO_B64}`;

/** More 5.6 mm rows than this run into the signature line, and past 39 off the sheet. */
export const MAX_ROWS_PER_PAGE = 36;

const COLS = [4.75, 14.4, 7.5, 11.4, 7.25, 9.6, 10.9, 10.25, 9.6, 7.6, 6.75];

function rgb(c: CellColor): string { return `rgb(${c.r},${c.g},${c.b})`; }

function cellStyle(cell: MappedCell, colorMode: "sheet" | "blackwhite"): string {
  let color = cell.textColor;
  let bold = cell.bold;
  if (colorMode === "blackwhite") {
    const isReddish = color.r > 150 && color.g < 100 && color.b < 100;
    if (isReddish) { color = { r: 0, g: 0, b: 0 }; bold = true; }
  }
  const styles: string[] = [];
  if (color.r !== 0 || color.g !== 0 || color.b !== 0) styles.push(`color:${rgb(color)}`);
  if (cell.bgColor && !(cell.bgColor.r === 255 && cell.bgColor.g === 255 && cell.bgColor.b === 255)) {
    styles.push(`background-color:${rgb(cell.bgColor)}`);
  }
  if (bold) styles.push("font-weight:bold");
  return styles.join(";");
}

function renderCellContent(cell: MappedCell, colorMode: "sheet" | "blackwhite"): string {
  if (cell.runs && cell.runs.length) {
    return cell.runs.map(r => {
      let c = r.color;
      let b = r.bold;
      if (colorMode === "blackwhite") {
        const isReddish = c.r > 150 && c.g < 100 && c.b < 100;
        if (isReddish) { c = { r: 0, g: 0, b: 0 }; b = true; }
      }
      const st = [`color:${rgb(c)}`];
      if (b) st.push("font-weight:bold");
      return `<span style="${st.join(';')}">${escapeHtml(r.text)}</span>`;
    }).join("");
  }
  return escapeHtml(cell.value);
}

function toBengali(n: number): string {
  return String(n).replace(/[0-9]/g, d => "০১২৩৪৫৬৭৮৯"[+d]);
}

export function buildPages(rows: Row[], header: HeaderFields, opts: RenderOptions): string[] {
  const perPage = Math.max(1, Math.min(MAX_ROWS_PER_PAGE, opts.rowsPerPage || 30));
  const total = rows.length;
  const sizes: number[] = [];
  let remaining = total;
  if (total === 0) {
    sizes.push(perPage);
  } else {
    while (remaining > 0) {
      sizes.push(Math.min(perPage, remaining));
      remaining -= sizes[sizes.length - 1];
    }
  }
  let cursor = 0;
  const htmlPages: string[] = [];
  let pageNum = 0;
  const totalPages = sizes.length;
  for (const size of sizes) {
    const chunk = rows.slice(cursor, cursor + size);
    cursor += size;
    pageNum++;
    const isLast = pageNum === totalPages;
    const paddedRows = [...chunk];
    if (isLast) {
      const lastSerial = chunk.length ? chunk[chunk.length - 1].serial : 0;
      const padCount = Math.max(0, perPage - chunk.length);
      for (let p = 0; p < padCount; p++) {
        const empty: MappedCell = { value: "", textColor: { r: 0, g: 0, b: 0 }, bgColor: { r: 255, g: 255, b: 255 }, bold: false };
        paddedRows.push({
          serial: lastSerial + p + 1,
          name: empty, memberNo: empty, prevDate: empty, installmentNo: empty,
          scheduledDate: empty, amount: empty, actualDate: empty, actualAmount: empty,
          savings: empty, comment: empty, sheetRow: 0,
        });
      }
    }
    htmlPages.push(renderPage(paddedRows, header, opts, pageNum, totalPages));
  }
  return htmlPages;
}

function renderPage(rows: Row[], header: HeaderFields, opts: RenderOptions, pageNum: number, totalPages: number): string {
  const bodyRows = rows.map(r => `
    <tr>
      <td class="c0">${toBengali(r.serial)}</td>
      <td class="c1" style="${cellStyle(r.name, opts.colorMode)}">${renderCellContent(r.name, opts.colorMode)}</td>
      <td class="c2" style="${cellStyle(r.memberNo, opts.colorMode)}">${renderCellContent(r.memberNo, opts.colorMode)}</td>
      <td class="c3" style="${cellStyle(r.prevDate, opts.colorMode)}">${renderCellContent(r.prevDate, opts.colorMode)}</td>
      <td class="c4" style="${cellStyle(r.installmentNo, opts.colorMode)}">${renderCellContent(r.installmentNo, opts.colorMode)}</td>
      <td class="c5" style="${cellStyle(r.scheduledDate, opts.colorMode)}">${renderCellContent(r.scheduledDate, opts.colorMode)}</td>
      <td class="c6" style="${cellStyle(r.amount, opts.colorMode)}">${renderCellContent(r.amount, opts.colorMode)}</td>
      <td class="c7" style="${cellStyle(r.actualDate, opts.colorMode)}">${renderCellContent(r.actualDate, opts.colorMode)}</td>
      <td class="c8" style="${cellStyle(r.actualAmount, opts.colorMode)}">${renderCellContent(r.actualAmount, opts.colorMode)}</td>
      <td class="c9" style="${cellStyle(r.savings, opts.colorMode)}">${renderCellContent(r.savings, opts.colorMode)}</td>
      <td class="c10" style="${cellStyle(r.comment, opts.colorMode)}">${renderCellContent(r.comment, opts.colorMode)}</td>
    </tr>`).join("");

  const colgroup = COLS.map(w => `<col style="width:${w}%" />`).join("");

  return `<section class="page">
    <img class="logo" src="${LOGO_URI}" alt="BRAC" />
    <div class="titles">
      <div class="t1">মাইক্রোফাইন্যান্স কর্মসূচি</div>
      <div class="t2">প্রগতি</div>
      <div class="t3">কিস্তি আদায়ের সিডিউল</div>
    </div>
    <div class="info-left">
      <div>মাসের নাম : ${escapeHtml(header.month)}</div>
    </div>
    <div class="info-row2">
      <span>কর্মীর নাম: ${escapeHtml(header.officer)}</span>
      <span>শাখাঃ ${escapeHtml(header.branch)}</span>
      <span>এলাকাঃ ${escapeHtml(header.area)}</span>
      <span>অঞ্চলঃ ${escapeHtml(header.region)}</span>
    </div>
    <table class="grid">
      <colgroup>${colgroup}</colgroup>
      <thead>
        <tr class="hr1">
          <th rowspan="2">ক্রমিক<br>নং</th>
          <th rowspan="2">উদ্যোক্তার<br>নাম</th>
          <th rowspan="2">সদস্য<br>নং</th>
          <th rowspan="2">পূর্ববর্তী<br>মাসের<br>কিস্তি<br>প্রদানের<br>তারিখ</th>
          <th colspan="3">বর্তমান মাসের নির্ধারিত কিস্তি</th>
          <th colspan="3">বর্তমান মাসের প্রকৃত কিস্তি আদায়</th>
          <th rowspan="2">মন্তব্য</th>
        </tr>
        <tr class="hr2">
          <th>কিস্তি নং</th>
          <th>তারিখ</th>
          <th>পরিমাণ</th>
          <th>তারিখ</th>
          <th>পরিমাণ</th>
          <th>সঞ্চয়</th>
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="footer">
      <span>কর্মীর স্বাক্ষর</span>
      <span>তত্ত্বাবধায়কের স্বাক্ষর</span>
    </div>
  </section>`;
}

export function renderDocument(pages: string[]): string {
  const head = `<head><meta charset="utf-8"><style>
${fontFaceCss()}
@page { size: A4 portrait; margin: 0 }
html, body { margin:0; padding:0 }
.page { position:relative; width:210mm; height:297mm; overflow:hidden; box-sizing:border-box; break-after:page; page-break-after:always }
.page:last-child { break-after:auto; page-break-after:auto }
.logo { position:absolute; left:12mm; top:8mm; width:26mm; height:auto; max-width:none }
.titles { position:absolute; left:0; right:0; top:10mm; text-align:center; line-height:1.25 }
.t1 { font-size: 11pt; font-weight: bold; }
.t2 { font-size: 10pt; margin-top: 2mm; }
.t3 { font-size: 11pt; font-weight: bold; margin-top: 2mm; }
.info-left { position:absolute; top:31mm; left:12mm; white-space:nowrap; font-size:9pt; }
.info-row2 { position:absolute; top:34mm; left:12mm; right:12mm; display:flex; justify-content:space-between; white-space:nowrap; font-size:9pt; letter-spacing:0; word-spacing:0; }
.grid { position:absolute; left:12mm; top:54mm; width:calc(210mm - 24mm); table-layout:fixed; border-collapse:collapse; }
.grid td, .grid th { border: 0.5pt solid #000; white-space:nowrap; overflow:hidden; text-overflow:clip; padding:0 1mm; height:5.6mm; line-height:1; box-sizing:border-box; font-size:9pt; }
.grid th { background:#f0f0f0; text-align:center; font-size:8pt; white-space:normal; overflow:visible; line-height:1.2; padding:1mm 1.2mm; vertical-align:middle; word-break:keep-all; overflow-wrap:normal; letter-spacing:0; font-weight:700; }
.grid thead tr.hr1 { height: 7.3mm; }
.grid thead tr.hr2 { height: 12.7mm; }
.c0{text-align:center} .c6{text-align:right} .c3{text-align:center} .c4{text-align:center} .c2{text-align:center}
.grid td.c5{padding:0 0.4mm} /* narrowest date column: a bold date needs 16.9 mm */
.footer { position:absolute; left:12mm; right:12mm; bottom:12mm; display:flex; justify-content:space-between; white-space:nowrap; letter-spacing:0; word-spacing:0; font-size:9pt; }
body { font-family:'Noto Sans Bengali',sans-serif; letter-spacing:0; word-spacing:0; text-align:left; font-kerning:normal; text-rendering:optimizeLegibility; font-variant-ligatures:normal; }
</style></head><body>${pages.join("")}</body></html>`;
  return head;
}