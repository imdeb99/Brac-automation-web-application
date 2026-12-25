import { statSync } from "fs";
import { join } from "path";
import { escapeHtml } from "./utils/html.js";

const ICONS = {
  alert: `<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/>`,
  back: `<path d="M19 12H5M11 6l-6 6 6 6"/>`,
  check: `<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  chevron: `<path d="m6 9 6 6 6-6"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  copy: `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>`,
  dots: `<path stroke-width="3" d="M12 5v.01M12 12v.01M12 19v.01"/>`,
  down: `<path d="M12 5v14M6 13l6 6 6-6"/>`,
  download: `<path d="M12 4v11M7 10.5l5 5 5-5M4 20h16"/>`,
  eye: `<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
  history: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>`,
  insertAbove: `<path d="M4 15h16v5H4zM12 3v8M8 7h8"/>`,
  insertBelow: `<path d="M4 4h16v5H4zM12 13v8M8 17h8"/>`,
  key: `<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>`,
  list: `<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M7.5 14h9M7.5 17.5h5"/>`,
  logout: `<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>`,
  mark: `<path d="M4 20h16M7 16l1-4 8-8 3 3-8 8z"/>`,
  menu: `<path d="M4 7h16M4 12h16M4 17h16"/>`,
  paste: `<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4M12 9v7M9 13l3 3 3-3"/>`,
  pdf: `<path d="M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  redo: `<path d="M15 5l5 5-5 5M20 10H9a5 5 0 0 0 0 10h3"/>`,
  search: `<circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/>`,
  settings: `<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
  sheet: `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 10v10"/>`,
  trash: `<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>`,
  undo: `<path d="M9 5l-5 5 5 5M4 10h11a5 5 0 0 1 0 10h-3"/>`,
  up: `<path d="M12 19V5M6 11l6-6 6 6"/>`,
  user: `<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>`,
  users: `<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 15c2.2.7 3.5 2.4 3.5 5"/>`,
};

export function icon(name: keyof typeof ICONS, size = 20): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** `html` must already be safe: escape user text before passing it in. */
export function alertBox(type: "error" | "success" | "warning", html: string): string {
  return `<div class="alert alert-${type}" role="${type === "error" ? "alert" : "status"}">${icon(type === "success" ? "check" : "alert")}<div>${html}</div></div>`;
}

export function textField(label: string, name: string, value: string, attrs = ""): string {
  const id = `f_${name}`;
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${name}" value="${escapeHtml(value)}" ${attrs} /></div>`;
}

export function passwordField(label: string, name: string, attrs: string, hint = ""): string {
  return `<div class="field"><label for="${name}">${label}</label><div class="with-action">
    <input id="${name}" name="${name}" type="password" required ${attrs}${hint ? ` aria-describedby="${name}Hint"` : ""} />
    <button type="button" class="btn btn-quiet btn-icon" data-toggle-password aria-pressed="false" aria-label="পাসওয়ার্ড দেখুন">${icon("eye")}</button>
  </div>${hint ? `<span class="hint" id="${name}Hint">${hint}</span>` : ""}</div>`;
}

/** Adds the file's change time to its URL, so browsers cache assets but never run an outdated one. */
export function asset(path: string): string {
  return `/assets/${path}?v=${Math.round(statSync(join(process.cwd(), "assets", path)).mtimeMs).toString(36)}`;
}

const numberFormat = new Intl.NumberFormat("bn-BD");
export const bnNumber = (n: number): string => numberFormat.format(n);

// Always Bangladesh time, whatever the server's own time zone is.
const TIME_ZONE = "Asia/Dhaka";
const dateFormat = new Intl.DateTimeFormat("bn-BD", { timeZone: TIME_ZONE, day: "numeric", month: "long", year: "numeric" });
const clockFormat = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

function parseStored(value: string): Date | null {
  // SQLite's own timestamps are UTC but carry no zone marker.
  const date = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(value) ? `${value.replace(" ", "T")}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string): string {
  const date = parseStored(value);
  return date ? dateFormat.format(date).replace(",", "") : "";
}

/** "২৫ ডিসেম্বর ২০২৬, রাত ৮:৪৪" */
export function formatDateTime(value: string): string {
  const date = parseStored(value);
  if (!date) return "";
  const [hour, minute] = clockFormat.format(date).split(":").map(Number);
  const part = hour < 4 ? "রাত" : hour < 6 ? "ভোর" : hour < 12 ? "সকাল" : hour < 15 ? "দুপুর" : hour < 18 ? "বিকাল" : hour < 20 ? "সন্ধ্যা" : "রাত";
  return `${formatDate(value)}, ${part} ${bnNumber(hour % 12 || 12)}:${bnNumber(Math.floor(minute / 10))}${bnNumber(minute % 10)}`;
}
