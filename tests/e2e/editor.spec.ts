import { test, expect, API_HEADERS, cell, createSchedule, editorMenu, expectSaved, getSchedule, input, openSchedule, paste, rowAction } from "./helpers.js";

const names = (schedule: any) => schedule.rows.map((r: any) => r.name);

test("typing five rows with Enter persists after reload", async ({ page }) => {
  await openSchedule(page, "typing");
  for (let i = 1; i <= 5; i++) {
    await input(page, i, "name").fill(`Member ${i}`);
    await input(page, i, "amount").fill(String(i * 1000));
    await expect(cell(page, i, "amount")).not.toHaveClass(/validation-error/);
    if (i < 5) await input(page, i, "amount").press("Enter");
  }
  await input(page, 5, "amount").press("Tab");
  await expectSaved(page);
  await page.reload();
  for (let i = 1; i <= 5; i++) {
    await expect(input(page, i, "name")).toHaveValue(`Member ${i}`);
    await expect(input(page, i, "amount")).toHaveValue(String(i * 1000));
  }
  await expect(page.locator("#totalAmount")).toHaveText("১৫,০০০");
});

test("direct entry: create from the form, fill all ten columns, download the PDF", async ({ page }) => {
  await page.goto("/schedules");
  await page.locator('[data-open-dialog="newSchedule"]').click();
  await page.fill("#newSchedule [name=title]", "Direct entry");
  await page.fill("#newSchedule [name=month]", "জানুয়ারি ২০২৭");
  await page.click("#newSchedule button[type=submit]");
  await page.waitForURL(/\/schedules\/[0-9a-f-]{36}$/);
  const values: Record<string, string> = {
    name: "Rahima", member_no: "101", prev_date: "01/12/2026", kisti_no: "3", scheduled_date: "05/01/2027",
    amount: "১,৫০০", actual_date: "06/01/2027", actual_amount: "1500", savings: "100", comment: "ok",
  };
  for (const [col, value] of Object.entries(values)) await input(page, 1, col).fill(value);
  // Clicking PDF straight after typing must wait for the last cell to be saved, then finish.
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#pdfBtn")]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.locator("#pdfBtn")).toBeEnabled();
  expect((await getSchedule(page, page.url().split("/").pop()!)).rows[0]).toMatchObject(values);
  await page.goto("/schedules");
  await expect(page.locator("[data-schedule]", { hasText: "Direct entry" })).toContainText("১,৫০০");
});

test("pasting an Excel block keeps every row and every letter, and undo reverts it", async ({ page }) => {
  const id = await openSchedule(page, "paste block");
  await input(page, 1, "name").fill("Original");
  await input(page, 1, "name").press("Tab");
  const text = Array.from({ length: 40 }, (_, i) => `Nasim Islam ${i}\tM${i}\t01/12/2026\t${i + 1}\t1,${500 + i}`).join("\r\n") + "\r\n";
  await paste(page, 1, "name", text);
  await expect(page.locator("#totalRows")).toHaveText("৪০");
  await expectSaved(page);
  const { rows } = await getSchedule(page, id);
  expect(rows).toHaveLength(40);
  expect(rows[0]).toMatchObject({ name: "Nasim Islam 0", member_no: "M0", amount: "1,500", position: 1 });
  expect(rows[39]).toMatchObject({ name: "Nasim Islam 39", amount: "1,539", position: 40 });

  await page.click(".toast button");
  await expect(page.locator("#totalRows")).toHaveText("১");
  await expectSaved(page);
  expect(names(await getSchedule(page, id))).toEqual(["Original"]);
});

test("pasting one value fills one cell; a block pasted mid-row stays in its columns", async ({ page }) => {
  const id = await openSchedule(page, "paste one");
  await paste(page, 1, "name", "Rahima");
  await input(page, 1, "name").press("Tab");
  await paste(page, 1, "actual_date", "05/01/2027\t700\n06/01/2027\t800");
  await expect(page.locator("#totalRows")).toHaveText("২");
  await expectSaved(page);
  const { rows } = await getSchedule(page, id);
  expect(rows[0]).toMatchObject({ name: "Rahima", actual_date: "05/01/2027", actual_amount: "700" });
  expect(rows[1]).toMatchObject({ name: "", actual_date: "06/01/2027", actual_amount: "800" });
});

test("import fills a blank schedule, then appends at the end; quoted CSV commas survive", async ({ page }) => {
  const id = await openSchedule(page, "import");
  const importText = async (text: string, total: string) => {
    await editorMenu(page, "#importBtn");
    await page.fill("#importTextarea", text);
    await page.click("#importConfirmBtn");
    await expect(page.locator("#importDialog")).toBeHidden();
    await expect(page.locator("#totalRows")).toHaveText(total);
  };
  await importText("First\tA1\t01/12/2026\t1\t100\nSecond\tA2\t01/12/2026\t2\t200", "২");
  await importText('"ক্রমিক নং","উদ্যোক্তার নাম","সদস্য নং"\n"1","Third, Jr.","A3"', "৩");
  const schedule = await getSchedule(page, id);
  expect(names(schedule)).toEqual(["First", "Second", "Third, Jr."]);
  expect(schedule.rows[2].member_no).toBe("A3");
});

test("inserting above puts the row in the right place on screen and in the database", async ({ page }) => {
  const id = await createSchedule(page, "insert");
  await page.request.put(`/api/schedules/${id}/rows`, { headers: API_HEADERS, data: { rows: [{ name: "A" }, { name: "B" }, { name: "C" }] } });
  await page.goto(`/schedules/${id}`);
  await rowAction(page, 2, "insert-above");
  await expect(page.locator("#totalRows")).toHaveText("৪");
  await input(page, 2, "name").fill("New");
  await input(page, 2, "name").press("Tab");
  await expectSaved(page);
  await expect(input(page, 3, "name")).toHaveValue("B");
  expect(names(await getSchedule(page, id))).toEqual(["A", "New", "B", "C"]);
});

test("moving, deleting and restoring rows keeps the order without reloading", async ({ page }) => {
  const id = await createSchedule(page, "move and delete");
  await page.request.put(`/api/schedules/${id}/rows`, { headers: API_HEADERS, data: { rows: [{ name: "A", amount: "100", red: { name: true } }, { name: "B" }, { name: "C" }] } });
  await page.goto(`/schedules/${id}`);
  let reloads = 0;
  page.on("load", () => reloads++);
  await rowAction(page, 1, "move-down");
  await expect(input(page, 1, "name")).toHaveValue("B");
  await rowAction(page, 2, "delete"); // "A"
  await expect(page.locator("#totalRows")).toHaveText("২");
  expect(names(await getSchedule(page, id))).toEqual(["B", "C"]);
  await page.click(".toast button");
  await expect(input(page, 2, "name")).toHaveValue("A");
  await expect(cell(page, 2, "name")).toHaveClass(/red-text/);
  const { rows } = await getSchedule(page, id);
  expect(rows.map((r: any) => [r.name, r.amount, r.position])).toEqual([["B", "", 1], ["A", "100", 2], ["C", "", 3]]);
  expect(reloads).toBe(0);
});

test("the row menu works from the keyboard and Tab can leave the grid", async ({ page }) => {
  await openSchedule(page, "keyboard");
  await input(page, 1, "name").fill("A");
  await page.keyboard.press("ArrowLeft"); // caret to the start (Home does not do that on macOS)
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".row-btn")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter"); // second item: insert below
  await expect(input(page, 2, "name")).toBeFocused();
  await page.locator("#sheetBody tr").last().locator('td[data-col="comment"] input').focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#addRowBtn")).toBeFocused();
});

test("wrong-looking values are marked and explained; fixing a duplicate clears both marks", async ({ page }) => {
  const id = await createSchedule(page, "hints");
  await page.request.put(`/api/schedules/${id}/rows`, { headers: API_HEADERS, data: { rows: [{ member_no: "7", amount: "abc" }, { member_no: "৭", prev_date: "5 May" }] } });
  await page.goto(`/schedules/${id}`);
  await expect(cell(page, 1, "amount")).toHaveClass(/validation-error/);
  await expect(cell(page, 2, "prev_date")).toHaveClass(/validation-warning/);
  await expect(page.locator(".duplicate-marker")).toHaveCount(2);
  await input(page, 1, "amount").focus();
  await expect(page.locator("#cellHint")).toHaveText("এখানে সংখ্যা থাকার কথা।");
  await input(page, 2, "member_no").fill("8");
  await input(page, 2, "member_no").press("Tab");
  await expect(page.locator(".duplicate-marker")).toHaveCount(0);
});

test("rows per page: the limit is what fits above the signatures, and page breaks follow it", async ({ page }) => {
  const id = await createSchedule(page, "pages");
  await page.request.put(`/api/schedules/${id}/rows`, { headers: API_HEADERS, data: { rows: Array.from({ length: 36 }, () => ({ name: "A" })) } });
  await page.goto(`/schedules/${id}`);
  await expect(page.locator(".page-break")).toHaveCount(1);
  await editorMenu(page, '[data-open-dialog="settingsDialog"]');
  await page.fill("#rowsPerPageInput", "36");
  await page.click("#settingsForm [type=submit]");
  await expect(page.locator("#pageCount")).toHaveText("১");
  await expect(page.locator(".page-break")).toHaveCount(0);
  const { version } = await getSchedule(page, id);
  expect((await page.request.patch(`/api/schedules/${id}`, { headers: API_HEADERS, data: { rows_per_page: 37, version } })).status()).toBe(400);
  await page.goto(`/api/schedules/${id}/preview`);
  const gap = await page.evaluate(() => document.querySelector(".footer")!.getBoundingClientRect().top - document.querySelector("tbody tr:last-child")!.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThan(0);
});

test("red marks on several cells are kept, survive editing, and show in the preview", async ({ page }) => {
  const id = await openSchedule(page, "red");
  await input(page, 1, "name").fill("Red");
  await input(page, 1, "name").press("Control+r");
  await input(page, 1, "amount").focus();
  await page.click("#redBtn"); // the button acts on the focused cell
  await input(page, 1, "name").fill("Edited");
  await input(page, 1, "name").press("Tab");
  await expectSaved(page);
  await expect(cell(page, 1, "name")).toHaveClass(/red-text/);
  expect(JSON.parse((await getSchedule(page, id)).rows[0].red)).toEqual({ name: true, amount: true });
  const [preview] = await Promise.all([page.waitForEvent("popup"), page.click("#previewBtn")]);
  await expect(preview.locator("td.c1").first()).toHaveCSS("color", "rgb(255, 0, 0)");
});

test("undo and redo restore and save cell values", async ({ page }) => {
  const id = await openSchedule(page, "undo");
  for (const value of ["First", "Second"]) {
    await input(page, 1, "name").fill(value);
    await input(page, 1, "name").press("Tab");
  }
  await input(page, 1, "member_no").press("Control+z");
  await expect(input(page, 1, "name")).toHaveValue("First");
  await input(page, 1, "member_no").press("Control+Shift+z");
  await expect(input(page, 1, "name")).toHaveValue("Second");
  await input(page, 1, "member_no").press("Control+z");
  await expectSaved(page);
  await expect.poll(async () => names(await getSchedule(page, id))).toEqual(["First"]);
});

test("a rejected save is reported once and not retried", async ({ page }) => {
  await openSchedule(page, "rejected");
  let patches = 0;
  page.on("request", r => { if (r.method() === "PATCH") patches++; });
  await input(page, 1, "amount").evaluate((el: HTMLInputElement) => { el.focus(); el.value = "9".repeat(60); el.blur(); });
  await expect(page.locator("#autosaveStatus")).toHaveText("কিছু তথ্য সংরক্ষণ হয়নি");
  await page.waitForTimeout(1500);
  expect(patches).toBe(1);
  await input(page, 1, "amount").fill("900");
  await input(page, 1, "amount").press("Tab");
  await expectSaved(page);
});

test("edits made while the connection is down are saved when it returns", async ({ page }) => {
  const id = await openSchedule(page, "offline");
  await page.route("**/api/rows/**", route => route.abort());
  await input(page, 1, "name").fill("Offline edit");
  await input(page, 1, "name").press("Tab");
  await expect(page.locator("#autosaveStatus")).toHaveClass(/error/);
  await page.unroute("**/api/rows/**");
  await expectSaved(page);
  expect(names(await getSchedule(page, id))).toEqual(["Offline edit"]);
});

test("title and header edits made while cells are saving cause no false conflict; a real one is shown", async ({ page }) => {
  const id = await openSchedule(page, "old title");
  await page.fill("#scheduleTitle", "New title");
  await page.fill('[data-meta="month"]', "মে ২০২৬");
  for (const col of ["name", "member_no", "kisti_no", "amount"]) await input(page, 1, col).fill("7");
  await page.fill('[data-meta="branch"]', "Dhaka");
  await expectSaved(page);
  await expect(page.locator("#conflictBanner")).toBeHidden();
  const saved = await getSchedule(page, id);
  expect(saved).toMatchObject({ title: "New title", month: "মে ২০২৬", branch: "Dhaka" });

  await page.request.patch(`/api/schedules/${id}`, { headers: API_HEADERS, data: { title: "Other tab", version: saved.version } });
  await page.fill("#scheduleTitle", "Stale");
  await expect(page.locator("#conflictBanner")).toBeVisible();
  expect((await getSchedule(page, id)).title).toBe("Other tab");
});

test("a 1,000-row schedule loads and stays responsive", async ({ page }) => {
  const id = await createSchedule(page, "large");
  const rows = Array.from({ length: 1000 }, (_, i) => ({ name: `Member ${i + 1}`, member_no: `M${i + 1}`, amount: String(i) }));
  await page.request.put(`/api/schedules/${id}/rows`, { headers: API_HEADERS, data: { rows } });
  await page.goto(`/schedules/${id}`);
  await expect(page.locator("#totalRows")).toHaveText("১,০০০");
  const started = Date.now();
  await input(page, 500, "name").fill("Updated");
  await input(page, 500, "name").press("Enter");
  await expect(input(page, 501, "name")).toBeFocused();
  await expectSaved(page);
  expect(Date.now() - started).toBeLessThan(3000);
});
