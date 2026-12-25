# LESSONS.md

Purpose: append-only log of problems, causes, fixes, and prevention rules.

> Append new entries at the bottom. Do not rewrite history.
> **Source limitation:** the repository has no git history and no TODO/FIXME/HACK comments. The entries below come from the 2026-12-07 code audit and existing test artifacts; they are not reconstructed from bugfix commits.

## [2026-12-07] Editor e2e run aborted with "Channel closed"

- **Problem:** `test-results/tests-e2e-editor-Schedule--e59f8-red-serials-reload-persists/error-context.md` records editor test (a) failing with `Channel closed`, `page.waitForFunction: Target page... closed`, and `browserContext.close`.
- **Cause:** TODO (unknown). The recorded errors indicate the browser/page was shut down before the test finished, not a failed UI assertion.
- **Fix:** Re-run with the server listening on port 3000, a checked-in Playwright config, and retries; capture server and browser logs.
- **Prevention rule:** Never treat a "Channel closed" result as a product failure. Verify the server is up and the browser process is healthy before debugging the feature.

## [2026-12-07] `rows_per_page` setting has no effect on PDF pagination

- **Problem:** Users can set rows per page in the editor, and `rows_per_page` is stored, but generated PDFs always use 30 rows per page.
- **Cause:** `buildPages` in `src/render/template.ts:89` declares `const perPage = 30;` and ignores `opts.rowsPerPage`.
- **Fix:** Use `opts.rowsPerPage` (with a safe fallback), and align the editor page-break calculation and validation page count with the same value.
- **Prevention rule:** Any setting exposed in the UI must be traced to the code that consumes it; add one test that renders with a non-default value.

## [2026-12-07] Paper size enum disagrees between API and editor

- **Problem:** Editor settings offer `A4` and `Letter`; zod accepts `A4` and `A3`. Saving `Letter` fails validation.
- **Cause:** Duplicated enum definitions in `src/server.ts` (UI options at the settings popover vs `scheduleCreateSchema`/`scheduleUpdateSchema`).
- **Fix:** Define one paper enum/constant and reuse it in the UI, API schema, and PDF renderer. Decide whether `Letter` or `A3` is supported.
- **Prevention rule:** Validate shared values from a single source; do not hand-copy option lists into templates.

## [2026-12-07] `addRow` can return the wrong row

- **Problem:** After inserting a row, the repository may return the last row rather than the newly inserted one.
- **Cause:** `src/schedules/repo.ts:206` queries `SELECT * FROM schedule_rows WHERE id = ?` with a freshly generated `randomUUID()`, which never matches, then falls back to the last row by position.
- **Fix:** Capture the generated row ID in the transaction and query by that ID (or return the constructed row).
- **Prevention rule:** Repo tests should assert the returned entity's ID and contents, not just row counts and positions.

## [2026-12-07] Printed columns were not persisted

- **Problem:** The editor displayed scheduled date, actual date/amount, savings, and comment, but the database stored only name, member no, previous date, kisti no, and amount. Printed PDFs showed those columns empty.
- **Cause:** `schedule_rows` started as a five-field table and the renderer/editor were extended visually without matching schema and API changes.
- **Fix:** Added the five missing columns through the additive migration in `src/db.ts`, extended `RowInput`/schemas, and wired them through `toRenderRows`, PDF generation, CSV export, and paste/import.
- **Prevention rule:** Any column visible on the printed form must exist in `schedule_rows`, the zod row schema, and a round-trip test before the UI is considered done.

## [2026-12-25] Regexes in the editor script silently lost their backslashes

- **Problem:** Pasting "Nasim Islam" saved "Na im I lam", and every valid number was marked as an error.
- **Cause:** The browser script is inside a server-side template literal, where `\s` becomes `s` and `\d` becomes `d`.
- **Fix:** Doubled the backslashes; added browser tests that paste and check real values.
- **Prevention rule:** Double every backslash in inline browser code, and test the code in a browser, not only through the API.

## [2026-12-25] "Unsaved" markers were never cleared

- **Problem:** The PDF button hung after any edit, Enter on the last row did nothing, and one rejected save caused about 700 requests per second.
- **Cause:** The save queue deleted `fn.rowId || fn.type`, which was always `undefined`, and retried every error immediately.
- **Fix:** Queue entries carry their own key; only network/5xx errors retry, with backoff.
- **Prevention rule:** Anything that waits for a state needs a test that reaches that state, and retries always need a delay and a stop condition.

## [2026-12-25] A URL path was used as a file path

- **Problem:** `/files/..%2fapp.db` returned the whole database to any signed-in user.
- **Cause:** The wildcard parameter was joined to a directory without validation.
- **Fix:** The file name must exist in the `history` table.
- **Prevention rule:** Look files up by a stored record; never build a path from request input.

## [2026-12-25] Tests ran against real data

- **Problem:** Unit tests opened `./data/app.db`, and e2e tests used port 3000, leaving about 100 test schedules in the real database.
- **Cause:** No test configuration set `DATA_DIR` or a separate port.
- **Fix:** Both suites create temporary databases; e2e starts its own server on port 3100.
- **Prevention rule:** A test suite must create its own storage and must not depend on a running server.

## [2026-12-25] The font files were saved web pages

- **Problem:** `assets/fonts/*.ttf` were GitHub "Page not found" pages. Nothing failed: the browser fell back to a system font, so PDFs depended on the computer that made them.
- **Cause:** The download URL was wrong and nobody checked the file type. A missing font is silent.
- **Fix:** Added the real fonts and a unit test that checks the file signature.
- **Prevention rule:** Check downloaded assets with `file`, and check which font a PDF embeds, not just how it looks on one machine.

## [2026-12-25] A setting allowed values the paper cannot hold

- **Problem:** With 40–50 rows per page, the last rows were missing from the PDF without any message.
- **Cause:** The limit (50) was never compared with the page height.
- **Fix:** `MAX_ROWS_PER_PAGE = 36` in `src/render/template.ts`, used by the renderer, the API, and the editor.
- **Prevention rule:** Derive limits from the measured layout and test the largest allowed value.
