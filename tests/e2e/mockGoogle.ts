import ExcelJS from "exceljs";

// Preloaded into the e2e server: serves one fixed workbook instead of calling Google.
const realFetch = globalThis.fetch;

async function sampleWorkbook(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet20");
  ws.addRow(["মাসের নাম : ০৫/২০২৬"]);
  ws.addRow(["কর্মীর নাম: Karim শাখাঃ Dhaka এলাকাঃ North অঞ্চলঃ One"]);
  ws.addRow(["ক্রমিক নং", "উদ্যোক্তার নাম", "সদস্য নং", "পূর্ববর্তী মাসের কিস্তি প্রদানের তারিখ", "কিস্তি নং", "পরিমাণ"]);
  ws.addRow([]);
  for (let i = 1; i <= 40; i++) ws.addRow([i, `Member ${i}`, 1000 + i, "01/05/2026", i, 500 + i]);
  wb.addWorksheet("Other").addRow(["x"]);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (!url.startsWith("https://docs.google.com/")) return realFetch(input, init);
  if (url.includes("/private-sheet/")) return new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } });
  return new Response(await sampleWorkbook(), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  });
};
