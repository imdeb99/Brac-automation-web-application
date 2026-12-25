import { test as anonymous } from "@playwright/test";
import { test, expect, ADMIN, API_HEADERS, createSchedule, login } from "./helpers.js";

const SHEET_URL = "https://docs.google.com/spreadsheets/d/sample-sheet/edit";

anonymous("login page: wrong password is explained, input is escaped, repeated failures are blocked", async ({ browser }) => {
  const page = await browser.newPage({ extraHTTPHeaders: { "X-Forwarded-For": "203.0.113.7" } });
  await page.goto('/login?u="autofocus onfocus="window.hacked=1');
  await expect(page.locator("#username")).toHaveValue('"autofocus onfocus="window.hacked=1');
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
  for (let i = 0; i < 5; i++) {
    await page.fill("#username", "admin");
    await page.fill("#password", "wrong");
    await page.click("button[type=submit]");
    await expect(page.locator(".alert-error")).toBeVisible();
  }
  expect((await page.goto("/login"))!.status()).toBe(429);
  const res = await page.request.post("/login", { form: ADMIN, maxRedirects: 0 });
  expect(res.headers().location).toBe("/login");
});

anonymous("signed-out visitors reach nothing but the login page", async ({ request }) => {
  for (const path of ["/", "/schedules", "/history", "/admin/users", "/files/x.pdf", "/dev/sample"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.headers().location, path).toBe("/login");
  }
  expect((await request.get("/api/schedules")).status()).toBe(401);
  const health = await request.get("/healthz");
  expect(await health.json()).toEqual({ status: "ok" });
  expect(health.headers()["content-security-policy"]).toContain("default-src 'self'");
});

test("downloads cannot escape the PDF folder, and mutations need the CSRF header", async ({ page }) => {
  for (const path of ["..%2fapp.db", "..%2f..%2f..%2f..%2f..%2f..%2f..%2fetc%2fpasswd", "2026-12%2f..%2f..%2fapp.db"]) {
    expect((await page.request.get(`/files/${path}`)).status(), path).toBe(404);
  }
  expect((await page.request.post("/api/schedules", { data: { title: "x" } })).status()).toBe(403);
});

test("users: isolation, password change signs out other devices, deletion ends the session", async ({ page, playwright, baseURL }) => {
  const name = `user_${Date.now()}`;
  await page.goto("/admin/users");
  await page.fill("[name=username]", name);
  await page.fill("[name=password]", "first-pass-1");
  await page.click("#createUserForm button[type=submit]");
  await expect(page.locator(".alert-success")).toBeVisible();

  const deviceA = await playwright.request.newContext({ baseURL });
  const deviceB = await playwright.request.newContext({ baseURL });
  await login(deviceA, { username: name, password: "first-pass-1" });
  await login(deviceB, { username: name, password: "first-pass-1" });
  const adminSchedule = await createSchedule(page, "admin only");
  expect((await deviceA.get(`/api/schedules/${adminSchedule}`)).status()).toBe(404);
  expect((await deviceA.get("/admin/users")).status()).toBe(403);

  const change = (form: Record<string, string>) => deviceA.post("/account/password", { form, maxRedirects: 0 });
  expect((await change({ current: "nope", next: "second-pass-2", confirm: "second-pass-2" })).headers().location).toContain("err=current");
  expect((await change({ current: "first-pass-1", next: "short", confirm: "short" })).headers().location).toContain("err=short");
  expect((await change({ current: "first-pass-1", next: "second-pass-2", confirm: "second-pass-2" })).headers().location).toContain("done=1");
  expect((await deviceA.get("/api/schedules")).status()).toBe(200);
  expect((await deviceB.get("/api/schedules")).status()).toBe(401);

  await page.locator("tr", { hasText: name }).locator("button").click();
  await page.click("[data-confirm-yes]");
  await page.waitForURL("**/admin/users?deleted=1"); // the page already shows a success message from creating the user
  expect((await deviceA.get("/api/schedules")).status()).toBe(401);
});

test("Google Sheet flow: scan, pick a tab, preview, download, history", async ({ page }) => {
  await page.goto("/");
  await page.fill("#sheetUrl", SHEET_URL);
  await page.click("#scanForm button[type=submit]");
  await page.locator(".pick", { hasText: "Sheet20" }).getByText("Sheet20").click(); // the label text, not the checkbox
  await expect(page.locator('input[name=tabs][value="Sheet20"]')).toBeChecked();
  await page.click("#processForm button[type=submit]");
  await expect(page.locator("input[name=officer]")).toHaveValue("Karim");
  await expect(page.locator(".stats dd").first()).toHaveText("৪০");
  await expect(page.locator(".field", { has: page.locator("[name=map_name]") }).locator(".sample")).toHaveText("যেমন: Member 1");

  const [preview] = await Promise.all([page.waitForEvent("popup"), page.click("button[name=preview]")]);
  await expect(preview.locator("section.page")).toHaveCount(2);
  await expect(preview.locator("td.c1").first()).toHaveText("Member ১");
  await preview.click("[data-close-window]");
  expect(preview.isClosed()).toBe(true);

  const [download] = await Promise.all([page.waitForEvent("download"), page.click("button[name=download]")]);
  const file = download.suggestedFilename();
  expect(file).toMatch(/^Sheet20_\d+\.pdf$/);
  await page.goto("/history");
  const pdf = await page.request.get((await page.locator(`a[href*="${file}"]`).getAttribute("href"))!);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("PDFs are private: another user can neither list nor download them", async ({ page, playwright, baseURL }) => {
  const res = await page.request.post("/generate", { form: { sheetId: "privacy-test-sheet", tab: "Sheet20", map_name: "1", download: "1" } });
  const file = res.headers()["x-pdf-filename"];
  expect(file).toMatch(/\.pdf$/);
  const href = `/files/${encodeURIComponent(`${new Date().toISOString().slice(0, 7)}/${file}`)}`;
  expect((await page.request.get(href)).status()).toBe(200);

  const other = { username: `reader_${Date.now()}`, password: "reader-pass-1" };
  await page.request.post("/admin/users/create", { form: { ...other, role: "admin" } }); // not even another admin
  const reader = await playwright.request.newContext({ baseURL });
  await login(reader, other);
  expect((await reader.get(href)).status()).toBe(404);
  for (const path of ["/", "/history"]) {
    expect(await (await page.request.get(path)).text(), path).toContain(file);
    expect(await (await reader.get(path)).text(), path).not.toContain(file);
  }
});

test("sheet problems come back as Bengali messages, not server errors", async ({ page }) => {
  for (const [url, message] of [["https://example.com/x y", "লিংকটি সঠিক নয়।"], ["https://docs.google.com/spreadsheets/d/private-sheet/edit", "শিটটি শেয়ার করা নেই"]]) {
    const res = await page.request.post("/scan", { form: { sheetUrl: url } });
    expect(res.status()).toBe(200);
    expect((await res.text()).normalize("NFC")).toContain(message.normalize("NFC"));
  }
  expect((await page.request.post("/generate", { form: { sheetId: "sample-sheet", tab: "missing" } })).status()).toBe(404);
  const tooLong = await page.request.post("/api/schedules", { headers: API_HEADERS, data: { title: "x".repeat(200) } });
  expect(tooLong.status()).toBe(400);
  expect((await tooLong.json()).message).not.toMatch(/[A-Za-z]/);
});

test("schedule list: search, copy, delete and bring back", async ({ page, playwright, baseURL }) => {
  const own = { username: `list_${Date.now()}`, password: "list-pass-1" };
  await page.request.post("/admin/users/create", { form: own });
  await login(page.request, own); // a user of its own, because other tests add schedules for admin
  for (const title of ["Mirpur", "Savar", "Gulshan", "Uttara", "Banani", "Tongi"]) await createSchedule(page, title);
  await page.goto("/schedules");
  const rows = page.locator("[data-schedule]:visible");
  await page.fill("[data-filter]", "sav");
  await expect(rows).toHaveCount(1);
  await page.fill("[data-filter]", "zzz");
  await expect(page.locator("#noMatch")).toBeVisible();
  await page.fill("[data-filter]", "");

  await rows.filter({ hasText: "Savar" }).locator("summary").click();
  await rows.filter({ hasText: "Savar" }).locator('[data-action="delete"]').click();
  await page.click("[data-confirm-yes]");
  await expect(page.locator("#scheduleCount")).toHaveText("৫");
  await page.click(".toast button");
  await expect(page.locator("#scheduleCount")).toHaveText("৬");

  await rows.filter({ hasText: "Savar" }).locator("summary").click();
  await rows.filter({ hasText: "Savar" }).locator('[data-action="copy"]').click();
  await page.waitForURL(/\/schedules\/[0-9a-f-]{36}$/);
  await expect(page.locator("#scheduleTitle")).toHaveValue("Savar (কপি)");
});

test("a rejected new schedule keeps what was typed", async ({ page }) => {
  await page.goto("/schedules");
  await page.setContent(await (await page.request.post("/schedules/new", { form: { title: "আমার <b>নাম</b>", branch: "x".repeat(41) } })).text());
  await expect(page.locator("#newSchedule [name=title]")).toHaveValue("আমার <b>নাম</b>");
  await expect(page.locator("#newSchedule .alert-error")).toHaveCount(1);
});

test("phones: no page scrolls sideways and the menu reaches every section", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const id = await createSchedule(page, "phone");
  for (const path of ["/", "/schedules", "/history", "/admin/users", "/account/password", `/schedules/${id}`]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(360);
  }
  await page.click(".nav-toggle");
  await page.click('#appNav a[href="/history"]');
  await page.waitForURL("**/history");
});

test("after logout there is no navigation, not even with the Back button", async ({ page }) => {
  const open = [
    async () => { await page.goto("/schedules"); },
    async () => { // a page that answered a form, which the browser may keep
      await page.goto("/");
      await page.fill("#sheetUrl", SHEET_URL);
      await page.click("#scanForm button[type=submit]");
      await page.waitForSelector("#processForm");
    },
  ];
  for (const visit of open) {
    await login(page.request);
    await visit();
    await expect(page.locator("#appNav")).toHaveCount(1);
    await page.click(".user-menu summary");
    await page.click('.user-menu a[href="/logout"]');
    await page.waitForURL("**/login");
    await expect(page.locator(".app-header, #appNav")).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator(".app-header, #appNav")).toHaveCount(0);
  }
});
