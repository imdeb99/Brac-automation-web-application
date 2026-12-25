# TODO.md

Purpose: active work, backlog, and completed items.

## Now

- [ ] Change the `admin` password: it was still the default on 2026-12-25 (the app asks after login).
- [ ] Build and run the Docker image once; it was written without Docker available.

- [ ] Confirm that deleting `newuser`, `deb` and `user2` on 2026-12-25 was intended; if not, restore them from `data/backup-2026-12-25-before-test-cleanup.db`. Otherwise decide what happens to `user2`'s schedule.

## Backlog

- [ ] Let an admin reset another user's password.
- [ ] Automated backup of `DATA_DIR` and a retention policy.
- [ ] CI pipeline: typecheck, unit, e2e, image build.
- [ ] Upgrade zod to 4 and replace or update ExcelJS (`npm audit` still lists zod, unzipper, uuid; see `MEMORY.md`).
- [ ] Split the routes in `src/server.ts` into modules (about 1,080 lines).
- [ ] Check the redesign in Safari and Firefox, and with the people who use it daily.
- [ ] Show PDFs made in the editor in the PDF history (only sheet PDFs are kept there).
- [ ] Add a privacy/support URL and deployment runbook before any external exposure (see `APPSTORE.md`, `RELEASE.md`).

## Done

- [x] Own git repository and first push to https://github.com/imdeb99/Brac-automation-web-application — 2026-12-25.
- [x] Professional redesign of every screen, real fonts, schedule search/copy/delete — 2026-12-25.
- [x] PDFs are private per user; 105 test schedules removed from `data/app.db` — 2026-12-25.
- [x] Production hardening and cleanup: security fixes, editor data-loss fixes, Fastify 5, new Docker setup, isolated test suites — 2026-12-25 (details in `CHANGELOG.md`).
- [x] Direct-entry workflow: `/schedules` list/create, all 10 printed columns stored, in-editor PDF download — 2026-12-07.
- [x] `buildPages` honors `rows_per_page`; paper enum unified; `addRow` returns the right row — 2026-12-07.
- [x] Created the 12-file AI documentation set — 2026-12-07.
