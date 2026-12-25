import { test as base, expect, APIRequestContext, Page } from "@playwright/test";

export const ADMIN = { username: "admin", password: "e2e-admin-pass" };
export const API_HEADERS = { "X-Requested-With": "fetch" };

export async function login(request: APIRequestContext, user = ADMIN): Promise<void> {
  const res = await request.post("/login", { form: user, maxRedirects: 0 });
  expect(res.headers().location).toBe("/");
}

/** `page` is signed in as admin, and any uncaught browser error fails the test. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await login(page.request);
    await use(page);
    expect(errors).toEqual([]);
  },
});
export { expect };

export async function createSchedule(page: Page, title: string): Promise<string> {
  const res = await page.request.post("/api/schedules", { headers: API_HEADERS, data: { title } });
  expect(res.status()).toBe(201);
  return (await res.json()).schedule.id;
}

export async function openSchedule(page: Page, title: string): Promise<string> {
  const id = await createSchedule(page, title);
  await page.goto(`/schedules/${id}`);
  return id;
}

export async function getSchedule(page: Page, id: string): Promise<any> {
  return (await (await page.request.get(`/api/schedules/${id}`)).json()).schedule;
}

export const cell = (page: Page, row: number, col: string) =>
  page.locator(`#sheetBody tr[data-row-id][data-position="${row}"] td[data-col="${col}"]`);
export const input = (page: Page, row: number, col: string) => cell(page, row, col).locator("input");

export async function expectSaved(page: Page): Promise<void> {
  await expect(page.locator("#autosaveStatus")).toHaveText(/^সংরক্ষিত হয়েছে \(/);
}

/** Opens the menu behind a row's serial number and picks an action. */
export async function rowAction(page: Page, row: number, action: string): Promise<void> {
  await page.locator(`#sheetBody tr[data-position="${row}"] .row-btn`).click();
  await page.click(`#rowMenu [data-action="${action}"]`);
}

export async function editorMenu(page: Page, item: string): Promise<void> {
  await page.click(".editor-more summary");
  await page.click(item);
}

/** Dispatches a real paste event; if the page does not handle it, inserts the text like a browser would. */
export async function paste(page: Page, row: number, col: string, text: string): Promise<void> {
  await input(page, row, col).evaluate((el: HTMLInputElement, value) => {
    el.focus();
    const data = new DataTransfer();
    data.setData("text", value);
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    if (el.dispatchEvent(event)) document.execCommand("insertText", false, value);
  }, text);
}
