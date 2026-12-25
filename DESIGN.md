# DESIGN.md

Purpose: visual system, components, and print layout. The code is in `assets/app.css` (shared) and `assets/editor.css` (editor).

## Principles

- This is a daily work tool. Dense, calm, predictable; the data is the most visible thing on the screen.
- One filled pink button per screen area: the main action. Everything else is outlined, quiet, or in a menu.
- Forgive instead of asking: deletes that can be undone show an undo toast. Only what cannot be undone asks first.
- Say what happens in plain Bengali. Buttons name their action ("২টি সারি আনুন", not "ঠিক আছে").

## Color tokens (`:root` in `assets/app.css`)

| Token | Value | Use |
|---|---|---|
| `--brand` | `#EC008C` | Exact BRAC pink. Logo and thin accents only: 4.25:1 on white is too low for text |
| `--primary` | `#C9007A` | Buttons, links, focus, active states (5.6:1 on white) |
| `--primary-hover` / `--primary-tint` | `#A80066` / `#FDEEF7` | Hover / selected row, badges |
| `--bg`, `--surface`, `--surface-2` | `#F6F5F7`, `#FFFFFF`, `#FAF9FB` | Page, cards, row hover |
| `--line`, `--control-line` | `#E3E0E6`, `#928C9C` | Dividers, input borders (3:1) |
| `--text`, `--muted` | `#1E1B24`, `#5F5968` | Text, secondary text |
| `--danger`, `--success`, `--warning` (+ `-tint`) | `#B42318`, `#0B6B3A`, `#7A4B00` | Messages and states |
| `--mark` | `#D0021B` | Cells the user marks red |

New text colors need at least 4.5:1 against their background.

## Typography

- UI: Noto Sans Bengali 400/700 (`.woff2`). Its line metrics are adjusted by `scripts/build-webfonts.py` so text sits in the middle of buttons and inputs.
- Print: Noto Sans Bengali SemiCondensed (`.ttf`, embedded in the HTML). Do not swap the two.
- h1 1.5rem, h2 1.125rem, body 1rem, secondary .875rem, line height 1.6. Only weights 400 and 700 exist.
- Numbers, dates and times in the UI use Bengali digits: `bnNumber`, `formatDate`, `formatDateTime` in `src/ui.ts` (always Bangladesh time).

## Layout

- Content width 1240px; the editor 1440px; single forms 560px (`layout: "narrow"`).
- Radius 12px for cards, 8px for controls. Shadow only on things that float (menus, dialogs, toasts).
- Breakpoints: 900px (phone navigation, one column, 48px controls), 640px (stacked lists and headers).
- Pages never scroll sideways; only the editor grid does.

## Components

`shell()` (`src/shell.ts`) draws the page frame; `src/ui.ts` has `icon`, `alertBox`, `textField`, `passwordField`.

- **Buttons:** `.btn`, `.btn-secondary`, `.btn-quiet`, `.btn-danger`, `.btn-icon`. Submit buttons show a spinner by themselves (`assets/app.js`).
- **Surfaces:** `.card`, `.card-body`, `.card-head`, `.form-foot`, `.stats`, `.empty`.
- **Lists:** `.list-row` (whole row clickable through `.list-link`), `.table`.
- **Messages:** `alertBox()` for page messages, `ui.toast()` for results, `ui.confirm()` for questions. Never use the browser's `alert`/`confirm`.
- **Menus:** `<details class="menu">` + `.menu-list`; closing is handled in `app.js`.
- **Dialogs:** `<dialog>` opened with `data-open-dialog="id"`, closed with `data-close-dialog`.
- **Confirm before submit:** `data-confirm`, `data-confirm-body`, `data-confirm-label` on the form.
- **Sheet steps:** `steps(n)` in `src/server.ts`.
- **Icons:** the `ICONS` map in `src/ui.ts`, 24px grid, 1.8px stroke.

## Editor

- Fills the window; only the grid scrolls. Header rows, serial number and name stay in view.
- The button behind each serial number opens the row menu (add, move, delete).
- Bottom bar: add row, red mark for the focused cell, undo/redo, a hint about the focused cell, totals.
- Values that look wrong get a colored line under them and a hint; they are still saved.
- Keyboard: Tab, Shift+Tab, Enter, arrows, Escape, Ctrl/Cmd+R (red), Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z. Arrow left from the name reaches the row menu. Tab leaves the grid after the last cell.
- On phones the header fields fold into one line and the bottom bar stays within thumb reach.

## Print design

Defined in `src/render/template.ts`; measured against `Printing Format.pdf` and `reference/geometry.json`.

- Page: A4 portrait, `210mm × 297mm`, zero `@page` margin, `printBackground: true`.
- Logo: left `12mm`, top `8mm`, width `26mm`.
- Title block: centered at `top 10mm`; 11pt bold / 10pt / 11pt bold, line-height 1.25.
- Metadata: month at `31mm`; officer/branch/area/region row at `34mm`, `9pt`.
- Table: left `12mm`, top `54mm`, width `calc(210mm - 24mm)`, fixed layout, `0.5pt` black borders.
- Row height `5.6mm`; header rows `7.3mm` and `12.7mm`; cell padding `0 1mm`.
- Column widths (%): `4.75, 14.4, 7.5, 11.4, 7.25, 9.6, 10.9, 10.25, 9.6, 7.6, 6.75`.
- Header structure: serial, name, member no, previous date; "current month scheduled installment" (3 columns); "current month actual collection" (3 columns); comment.
- Footer: signatures at `bottom 12mm` ("কর্মীর স্বাক্ষর", "তত্ত্বাবধায়কের স্বাক্ষর").
- Font: Noto Sans Bengali **SemiCondensed**, embedded. At normal width a full date does not fit its column.
- The scheduled-date column (`.c5`) has 0.4 mm side padding instead of 1 mm, so bold dates fit.
- Pagination: `buildPages` uses the saved `rows_per_page` (10–36, default 30). `MAX_ROWS_PER_PAGE` is 36: row 37 runs into the signatures, and from row 40 rows fall off the sheet. Editor page breaks and preview use the same value.
- Red text: PDF renderer preserves sheet colors in `sheet` mode; `blackwhite` mode converts reddish text to black + bold.
- Do not change these values without re-measuring the reference PDF.

## Accessibility

- Checked with axe-core (WCAG 2.2 AA and best practices) on 13 screens at 1280px and 390px on 2026-12-25: no findings.
- `<html lang="bn">`, skip link, landmarks, one h1 per page, labels on every input, `role="status"`/`alert` for messages.
- Visible focus everywhere, no keyboard traps, focus returns after menus and dialogs, reduced motion respected.
- Controls are 44px on desktop pages, 48px on phones, and 38px (44px on phones) inside the grid.

## Assets

- `assets/brac-logo.png` (the empty bands above and below the logo are cropped by `.logo`), `assets/favicon.png` (cut from the logo).
- `assets/fonts/`: two `.woff2` for the UI, two `.ttf` for print, `OFL.txt` licence. `tests/unit/assets.test.ts` checks that they are real fonts.
