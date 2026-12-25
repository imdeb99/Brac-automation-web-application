# CLAUDE.md

Purpose: session-start guide for any AI agent working on this repository.

## Project overview

- **Brac Kisti Collection Schedule** is an internal BRAC Microfinance web app.
- It converts Google Sheets kisti (installment) schedules into Bengali, print-calibrated A4 PDFs.
- Two paths: a legacy one-shot Google Sheet → PDF flow, and a saved schedule editor with autosave.
- UI is Bengali-first and server-rendered; there is no mobile app and no frontend framework.

## Tech stack + versions

- **Language:** TypeScript 5.9 (declared `^5.6.2`), strict, ESM (`"type": "module"`, NodeNext). Compiled to `dist/` by `tsc`.
- **Runtime:** Node.js 22 (audited on v22.23.1).
- **HTTP:** Fastify 5, `@fastify/cookie`, `@fastify/formbody`, `@fastify/static`.
- **UI:** server-rendered HTML template literals; styles and browser code are plain files in `assets/` (`app.*` shared, `editor.*` editor). No React/Vue/Svelte, no bundler.
- **Database:** SQLite via better-sqlite3 11.x at `data/app.db` (override with `DATA_DIR`).
- **PDF:** Playwright 1.65 Chromium, `page.pdf()` with A4 and `printBackground`.
- **Sheets:** ExcelJS 4.4 reading Google's public `.xlsx` export.
- **Other:** zod 3 (API validation), bcryptjs 2 (password hashes), dotenv.
- **Tests:** Vitest 2.1 unit tests; `@playwright/test` 1.65 e2e tests.
- **Deploy:** Docker (`node:22-bookworm-slim` + matching Chromium) + docker-compose + `/data` volume.

## Build / run / test

```bash
npm install
npm run dev                 # tsx watch src/server.ts -> http://localhost:3000
npm run build               # tsc -p tsconfig.json -> dist/
npm start                   # node dist/server.js
npm run typecheck
npm test                    # Vitest, tests/unit, temporary database
npm run test:e2e            # Playwright, own server on :3100, temporary database, mocked Google
npm run inspect -- <sheetId> [tab]   # inspect a Google Sheet
npm run dump -- <url|id|file.xlsx> [tab]
docker compose up -d
```

- Tests never touch `data/`. Keep it that way: do not point them at port 3000 or `./data`.
- Browser code lives in `assets/*.js` and is served as is. The CSP blocks inline `<script>` and `onclick=`; use data attributes.

## Code style

- 2 spaces, double quotes, semicolons; explicit return types on exported repo helpers.
- Relative imports use a `.js` suffix (ESM/NodeNext).
- SQL through `db.prepare(...).run/get/all`; use `db.transaction()` for multi-write operations.
- Server routes build HTML inline; shared page chrome comes from `shell()` in `src/shell.ts`, small helpers from `src/ui.ts`, the editor from `src/schedules/editorPage.ts`.
- UI strings are Bengali and inline. Convert digits with `toBengaliDigits`; show numbers and dates with `bnNumber`, `formatDate`, `formatDateTime` from `src/ui.ts`.
- No ESLint, Prettier, or other formatter config exists. Match the surrounding file.

## Naming conventions

- Database columns and row interfaces: `snake_case` (`member_no`, `prev_date`, `kisti_no`, `rows_per_page`).
- API payload fields: `snake_case` for row/schedule data; camelCase for helper parameters.
- Files: camelCase (`xlsxReader.ts`, `autoMap.ts`); a few role files use lowercase (`repo.ts`, `render.ts`).
- API errors: JSON `{ "message": "..." }` with Bengali user-facing text.
- CSS: kebab-case classes; design tokens are CSS variables in `:root` of `assets/app.css`.
- Red-cell flags are stored as JSON in `schedule_rows.red`, keyed by field name.

## Git / commit rules

- This folder is its own git repository (first commit 2026-12-25). Remote `origin`: https://github.com/imdeb99/Brac-automation-web-application (**public**), branch `main`.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`). Use short-lived branches for larger changes.
- No tags yet. Commit or push only when the user asks.
- The repository is public: never commit member data, real passwords, or anything from `data/`.
- Never commit `data/`, `cookies*.txt`, PDFs, `dist/`, or `.env*` (covered by `.gitignore`).

## Hard constraints (do NOT)

- Do NOT casually change print geometry: A4 210×297 mm, 12 mm side margins, table top 54 mm, 5.6 mm rows, specific column widths. It is calibrated against `Printing Format.pdf` and `reference/geometry.json`.
- Do NOT replace the print fonts (`NotoSansBengali-SemiCondensed*.ttf`) with wider ones: dates lose their last digit.
- Do NOT remove the `X-Requested-With: fetch` CSRF check on mutating API routes.
- Do NOT put user text into HTML without `escapeHtml` from `src/utils/html.ts`, or serve files by a path taken from the URL.
- Do NOT expose or commit `data/app.db`, generated PDFs, session cookie files, or environment values.
- Do NOT write secrets, hashes, API keys, or credentials into docs, logs, or responses.
- Do NOT hand-edit `dist/`; it is build output.
- Users live in SQLite, not in environment variables; Sheets are fetched via public XLSX export.
- Do NOT bypass owner scoping in `src/schedules/repo.ts` queries.
- Do NOT change the schema by editing `CREATE TABLE` only; follow the additive `PRAGMA table_info` + `ALTER TABLE` migration pattern in `src/db.ts`.
- Do NOT assume `rows_per_page` is ignored; `buildPages` now honors it (clamped to `MAX_ROWS_PER_PAGE` = 36, which is what fits above the signatures; default 30). Keep editor page breaks, preview, and PDF on the same value.
- Keep the direct-entry path usable: `/schedules` (list/create) and `/schedules/:id` (editor) must work without Google Sheets.
- Keep all end-user UI text in Bengali unless the text is internal developer documentation.

## Session protocol

At the start of every session, read `CLAUDE.md`, `MEMORY.md`, and `TODO.md`. At the end of every session, update `MEMORY.md` and `TODO.md`. Record new decisions in `DECISIONS.md` and new bugs/mistakes in `LESSONS.md`.

## Docs index

- `MEMORY.md` — current state, recent work, blockers, handoff; read at every session start.
- `TODO.md` — Now / Backlog / Done; read and update every session.
- `PRD.md` — purpose, users, feature list, flows, out-of-scope; read before feature work.
- `ARCHITECTURE.md` — folders, data flow, schema, routes, auth; read before server/DB changes.
- `DESIGN.md` — colors, type, spacing, components, print layout; read before UI changes.
- `DECISIONS.md` — append-only architecture decisions; read before changing established patterns.
- `LESSONS.md` — append-only bugs and prevention rules; read before fixing similar issues.
- `APPSTORE.md` — distribution/privacy status (web app; no iOS build); read before deploy/privacy work.
- `RELEASE.md` — environments, build, deploy, rollback, checklist; read before shipping.
- `CHANGELOG.md` — user-visible change history; update on shipped changes.
- `README.md` — human setup guide; update when commands, env, or structure change.
