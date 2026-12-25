import { asset, bnNumber, icon } from "../ui.js";
import { escapeHtml } from "../utils/html.js";
import { LOGO_URI, renderDocument } from "./template.js";

const PREVIEW_CSS = `
@media screen {
  body { background:#E9E7EC }
  .preview-bar { position:sticky; top:0; z-index:10; display:flex; align-items:center; gap:16px; padding:12px 20px; background:#fff; border-bottom:1px solid #D8D4DC; color:#1E1B24; font-size:15px; line-height:1.5 }
  .preview-bar div { flex:1; min-width:0 }
  .preview-bar p { margin:0; color:#5F5968; font-size:14px }
  .preview-bar button { display:inline-flex; align-items:center; gap:8px; min-height:44px; padding:8px 16px; border:1px solid #928C9C; border-radius:8px; background:#fff; color:inherit; font:inherit; cursor:pointer }
  .preview-bar button:hover { border-color:#1E1B24 }
  .preview-bar button:focus-visible { outline:2px solid #C9007A; outline-offset:2px }
  .page { margin:24px auto; background:#fff; box-shadow:0 2px 16px rgba(30,27,36,.18) }
}
@media screen and (pointer:coarse) and (max-width:840px) { /* phones show the 840px page scaled down */
  .preview-bar { font-size:28px } .preview-bar p { font-size:24px } .preview-bar button { min-height:88px; padding:16px 28px }
}
@media print { .preview-bar { display:none } }`;

/** The exact pages that will be printed, with a bar on top that never prints. */
export function renderPreview(pages: string[], opts: { title: string; note?: string }): string {
  const title = escapeHtml(opts.title);
  const bar = `<div class="preview-bar"><div><strong>${title}</strong><p>${bnNumber(pages.length)} পৃষ্ঠা, A4${opts.note ? ` · ${opts.note}` : ""}</p></div>
    <button type="button" data-close-window>${icon("close", 18)}বন্ধ করুন</button></div>`;
  // Replacement functions, because user text may contain "$" patterns.
  return renderDocument(pages)
    .replaceAll(LOGO_URI, "/assets/brac-logo.png")
    .replace("</head>", () => `<title>প্রিভিউ: ${title}</title><meta name="viewport" content="width=840"><style>${PREVIEW_CSS}</style><script src="${asset("app.js")}" defer></script></head>`)
    .replace("<body>", () => `<body>${bar}`);
}
