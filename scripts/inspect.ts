import { fetchXlsx, readWorksheet } from "../src/sheets/xlsxReader.js";

async function main() {
  const id = process.argv[2];
  const tab = process.argv[3];
  if (!id) { console.log("usage: npm run inspect -- <sheetId> [tab]"); process.exit(1); }
  const wb = await fetchXlsx(id);
  const ws = tab ? wb.getWorksheet(tab) : wb.worksheets[0];
  const data = readWorksheet(ws);
  console.log("Tab:", data.title);
  console.log("Headers:", data.headers);
  console.log("Red cells:", data.redCellCount, data.redRows, data.redCols);
  data.rows.slice(0, 10).forEach((r, i) => console.log(i + 1, r.map(c => `${c.value} [${c.textColor.r},${c.textColor.g},${c.textColor.b}]`).join(" | ")));
}
main().catch(e => { console.error(e); process.exit(1); });
