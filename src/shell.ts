import { asset, icon } from "./ui.js";
import { escapeHtml } from "./utils/html.js";

export interface ShellOptions {
  active?: string;
  user?: string;
  role?: string;
  /** narrow: a single form; wide: the editor; bare: no app header (login). */
  layout?: "narrow" | "wide" | "bare";
  bodyClass?: string;
  /** Extra files from assets/, loaded after the shared ones. */
  css?: string;
  js?: string;
}

/** Page chrome shared by every screen. Styles and scripts live in assets/, so the CSP can forbid inline scripts. */
export function shell(title: string, body: string, opts: ShellOptions = {}): string {
  const { active = "", user = "", role = "", layout } = opts;
  const link = (href: string, label: string, iconName: Parameters<typeof icon>[0]) =>
    `<a href="${href}"${active === href ? ' aria-current="page"' : ""}>${icon(iconName)}${label}</a>`;
  const roleLabel = role === "admin" ? "অ্যাডমিন" : "ব্যবহারকারী";
  const avatar = `<span class="avatar" aria-hidden="true">${escapeHtml([...user][0] || "")}</span>`;

  const header = layout === "bare" ? "" : `
<header class="app-header${layout === "wide" ? " wide" : ""}"><div class="app-header-inner">
  <a class="app-brand" href="/"><img class="logo" src="/assets/brac-logo.png" alt="ব্র্যাক" width="84" height="28" /><span>কিস্তি সিডিউল</span></a>
  ${user ? `<button class="btn btn-quiet btn-icon nav-toggle" type="button" aria-label="মেনু" aria-expanded="false" aria-controls="appNav">${icon("menu", 24)}</button>
  <nav class="app-nav" id="appNav" aria-label="মূল মেনু">
    ${link("/", "শিট থেকে PDF", "sheet")}
    ${link("/schedules", "ক্রিয়েট ম্যানুয়াল শেডিউল", "list")}
    ${link("/history", "PDF ইতিহাস", "history")}
    ${role === "admin" ? link("/admin/users", "ব্যবহারকারী", "users") : ""}
    <div class="nav-account">
      <p>${avatar}<span>${escapeHtml(user)} <span class="muted">· ${roleLabel}</span></span></p>
      ${link("/account/password", "পাসওয়ার্ড পরিবর্তন", "key")}
      <a href="/logout">${icon("logout")}লগআউট</a>
    </div>
  </nav>
  <details class="menu user-menu">
    <summary>${avatar}${escapeHtml(user)}${icon("chevron", 16)}</summary>
    <div class="menu-list">
      <p class="who">${roleLabel} হিসেবে লগইন করা আছে</p>
      <a href="/account/password">${icon("key")}পাসওয়ার্ড পরিবর্তন</a>
      <a href="/logout">${icon("logout")}লগআউট</a>
    </div>
  </details>` : ""}
</div></header>`;

  return `<!DOCTYPE html>
<html lang="bn"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="theme-color" content="#FFFFFF">
<title>${escapeHtml(title)} · কিস্তি সিডিউল</title>
<link rel="icon" type="image/png" href="/assets/favicon.png">
<link rel="preload" href="/assets/fonts/NotoSansBengali-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset("app.css")}">
${opts.css ? `<link rel="stylesheet" href="${asset(opts.css)}">` : ""}
<script src="${asset("app.js")}" defer></script>
${opts.js ? `<script src="${asset(opts.js)}" defer></script>` : ""}
</head><body${opts.bodyClass ? ` class="${opts.bodyClass}"` : ""}>
<a class="skip-link" href="#main">মূল অংশে যান</a>
${header}
${layout === "bare" ? body : `<main id="main"${layout ? ` class="${layout}"` : ""}>${body}</main>`}
<div class="toasts" role="status"></div>
</body></html>`;
}
