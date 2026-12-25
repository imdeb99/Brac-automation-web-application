import { chromium, Browser } from "playwright";

const MAX_CONCURRENT_PAGES = 2;
const RENDER_TIMEOUT_MS = 60_000;

let browser: Promise<Browser> | null = null;
let active = 0;
const waiting: (() => void)[] = [];

async function getBrowser(): Promise<Browser> {
  if (browser && !(await browser.catch(() => null))?.isConnected()) browser = null;
  // Store the promise, not the result, so parallel requests share one Chromium.
  browser ??= chromium.launch({ args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"] });
  return browser;
}

async function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT_PAGES) { active++; return; }
  await new Promise<void>(resolve => waiting.push(resolve)); // the slot is handed over by release()
}

function release(): void {
  const next = waiting.shift();
  if (next) next();
  else active--;
}

export async function htmlToPdf(html: string): Promise<Buffer> {
  await acquire();
  try {
    const page = await (await getBrowser()).newPage();
    try {
      page.setDefaultTimeout(RENDER_TIMEOUT_MS);
      await page.setViewportSize({ width: 794, height: 1123 });
      await page.emulateMedia({ media: "print" });
      await page.setContent(html, { waitUntil: "networkidle" });
      await page.evaluate(() => (document as any).fonts.ready);
      return await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    } finally {
      await page.close().catch(() => {});
    }
  } finally {
    release();
  }
}

export async function closeBrowser(): Promise<void> {
  const current = await browser?.catch(() => null);
  browser = null;
  await current?.close();
}
