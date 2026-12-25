import { fetchXlsx, readWorksheet, cellText } from "../src/sheets/xlsxReader.js";
import ExcelJS from "exceljs";

async function main() {
  const arg = process.argv[2];
  const tabName = process.argv[3];
  let wb: ExcelJS.Workbook;
  if (arg.startsWith("http")) {
    const id = arg.match(/\/d\/([a-zA-Z0-9-_]+)/)?.[1] || arg;
    wb = await fetchXlsx(id);
  } else if (arg.endsWith(".xlsx")) {
    wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(arg);
  } else {
    wb = await fetchXlsx(arg);
  }
  const ws = tabName ? wb.getWorksheet(tabName) : wb.worksheets[0];
  console.log("worksheet:", ws.name);
  console.log("rowCount:", ws.rowCount, "columnCount:", ws.columnCount, "actualRowCount:", ws.actualRowCount);
  console.log("merges:", JSON.stringify(ws.model?.merges || []));
  console.log("hidden rows:", (ws as any)._rows?.filter((r:any)=>r?.hidden).length);
  const maxR = Math.min(14, ws.rowCount || ws.actualRowCount || 0);
  for (let r = 1; r <= maxR; r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= (ws.columnCount || ws.actualColumnCount || 0); c++) {
      const cell = row.getCell(c);
      const t = cellText(cell);
      if (t.trim()) cells.push(`${colLetter(c)}${r}: type=${cell.type} typeof=${typeof cell.value} text="${t}"`);
    }
    if (cells.length) console.log(`ROW ${r}: ${cells.join(" || ")}`);
  }
}
function colLetter(n: number): string {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
main().catch(e => { console.error(e); process.exit(1); });
