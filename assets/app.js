// Shared browser behaviour. Pages opt in through data attributes; the editor uses window.ui.
(function () {
  "use strict";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const bn = n => new Intl.NumberFormat("bn-BD").format(n);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ----- Toasts -----
  function toast(message, { type = "info", action } = {}) {
    let host = $(".toasts");
    if (!host) {
      host = el("div", "toasts");
      host.setAttribute("role", "status");
      document.body.append(host);
    }
    const item = el("div", "toast" + (type === "error" ? " toast-error" : ""));
    item.append(el("span", "", message));
    if (action) {
      const btn = el("button", "", action.label);
      btn.type = "button";
      btn.addEventListener("click", () => { item.remove(); action.run(); });
      item.append(btn);
    }
    host.append(item);
    setTimeout(() => item.remove(), action ? 8000 : 5000);
  }

  // ----- Dialogs -----
  function confirmDialog({ title, body, confirm }) {
    return new Promise(resolve => {
      const dialog = el("dialog", "confirm");
      const box = el("div", "dialog-body");
      const heading = el("h2", "", title);
      heading.id = "confirmTitle";
      dialog.setAttribute("aria-labelledby", heading.id);
      const foot = el("div", "dialog-foot");
      const no = el("button", "btn btn-secondary", "বাতিল");
      const yes = el("button", "btn btn-danger", confirm);
      yes.dataset.confirmYes = "";
      no.addEventListener("click", () => dialog.close());
      yes.addEventListener("click", () => dialog.close("yes"));
      dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue === "yes"); });
      foot.append(no, yes);
      box.append(heading, ...(body ? [el("p", "", body)] : []), foot);
      dialog.append(box);
      document.body.append(dialog);
      dialog.showModal();
    });
  }
  document.addEventListener("click", e => {
    const opener = e.target.closest("[data-open-dialog]");
    if (opener) document.getElementById(opener.dataset.openDialog).showModal();
    if (e.target.closest("[data-close-dialog]")) e.target.closest("dialog").close();
    if (e.target.closest("[data-close-window]")) window.close();
    // Clicking a menu item or anywhere outside closes open menus.
    $$("details.menu[open]").forEach(menu => {
      if (!menu.contains(e.target) || e.target.closest(".menu-list :is(a,button)")) menu.open = false;
    });
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    $$("details.menu[open]").forEach(menu => { menu.open = false; $("summary", menu).focus(); });
    setNav(false);
  });
  $$("dialog[data-autoopen]").forEach(dialog => dialog.showModal());

  // ----- Mobile navigation -----
  const nav = $("#appNav");
  const navToggle = $(".nav-toggle");
  function setNav(open) {
    if (!nav || nav.classList.contains("open") === open) return;
    nav.classList.toggle("open", open);
    navToggle.setAttribute("aria-expanded", String(open));
    document.body.style.overflow = open ? "hidden" : "";
  }
  navToggle?.addEventListener("click", () => setNav(!nav.classList.contains("open")));
  window.matchMedia("(min-width:901px)").addEventListener("change", () => setNav(false));

  // A page brought back with the Back button may be from before logout: check, and leave it if so.
  window.addEventListener("pageshow", e => {
    const back = e.persisted || performance.getEntriesByType("navigation")[0]?.type === "back_forward";
    if (back && nav) fetch("/api/schedules").then(res => { if (res.status === 401) location.replace("/login"); }).catch(() => {});
  });

  // ----- Forms -----
  const busy = [];
  function restoreButtons() {
    busy.splice(0).forEach(([btn, html]) => { btn.innerHTML = html; btn.disabled = false; });
  }
  document.addEventListener("submit", e => {
    const form = e.target;
    if (form.dataset.confirm && !form.dataset.confirmed) {
      e.preventDefault();
      confirmDialog({ title: form.dataset.confirm, body: form.dataset.confirmBody, confirm: form.dataset.confirmLabel }).then(ok => {
        if (!ok) return;
        form.dataset.confirmed = "1";
        form.requestSubmit();
      });
      return;
    }
    // Runs after the form data is collected: disabling the clicked button earlier would drop its name/value.
    setTimeout(() => {
      const btn = e.submitter || $("button[type=submit]", form);
      if (e.defaultPrevented || !btn || btn.disabled) return;
      busy.push([btn, btn.innerHTML]);
      btn.disabled = true;
      btn.replaceChildren(el("span", "spinner"), "অপেক্ষা করুন…");
      // Downloads and new tabs never leave this page, so give the button back.
      if (btn.name === "download" || btn.formTarget === "_blank") setTimeout(restoreButtons, btn.name === "download" ? 6000 : 1200);
    }, 0);
  });
  window.addEventListener("pageshow", e => { if (e.persisted) restoreButtons(); });

  $$("[data-toggle-password]").forEach(btn => btn.addEventListener("click", () => {
    const input = btn.parentElement.querySelector("input");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
  }));

  // ----- Schedule list -----
  $("[data-filter]")?.addEventListener("input", e => {
    const query = e.target.value.trim().toLowerCase();
    let shown = 0;
    $$("[data-schedule]").forEach(row => {
      row.hidden = !row.textContent.toLowerCase().includes(query);
      if (!row.hidden) shown++;
    });
    $("#noMatch").hidden = shown > 0;
  });
  async function post(path, method, body) {
    const headers = { "X-Requested-With": "fetch" };
    if (body) headers["Content-Type"] = "application/json";
    const res = await fetch(path, { method, headers, body: body && JSON.stringify(body) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok) return data;
    toast(data?.message || "ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।", { type: "error" });
    return null;
  }
  $$("[data-schedule]").forEach(row => row.addEventListener("click", async e => {
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    const path = "/api/schedules/" + row.dataset.schedule;
    const title = $(".list-title", row).textContent;
    if (action === "copy") {
      const res = await post(path + "/duplicate", "POST", { title: title.slice(0, 112) + " (কপি)" });
      if (res) location.href = "/schedules/" + res.schedule.id;
    } else if (await confirmDialog({ title: "সিডিউলটি মুছবেন?", body: `“${title}” তালিকা থেকে সরে যাবে।`, confirm: "মুছুন" }) && await post(path, "DELETE")) {
      row.remove();
      const left = $$("[data-schedule]").length;
      $("#scheduleCount").textContent = bn(left);
      $("#scheduleList").hidden = left === 0;
      toast("সিডিউল মুছে ফেলা হয়েছে", { action: { label: "ফেরত আনুন", run: async () => { if (await post(path + "/restore", "POST")) location.reload(); } } });
    }
  }));

  // ----- Sheet flow: choosing tabs -----
  const tabForm = $("#processForm");
  if (tabForm) {
    const boxes = $$("input[name=tabs]", tabForm);
    const all = $("#selectAll");
    const sync = () => {
      const count = boxes.filter(b => b.checked).length;
      all.checked = count === boxes.length;
      all.indeterminate = count > 0 && count < boxes.length;
      $("#tabCount").textContent = count ? `${bn(count)}টি ট্যাব বাছা হয়েছে` : "";
      if (count) $("#tabError").hidden = true;
    };
    all.addEventListener("change", () => { boxes.forEach(b => { b.checked = all.checked; }); sync(); });
    boxes.forEach(b => b.addEventListener("change", sync));
    tabForm.addEventListener("submit", e => {
      if (boxes.some(b => b.checked)) return;
      e.preventDefault();
      $("#tabError").hidden = false;
      boxes[0].focus();
    });
    sync();
  }

  // ----- Sheet flow: matching columns -----
  $$(".sheet-form").forEach(form => {
    const samples = JSON.parse(form.dataset.samples);
    $$("select[name^=map_]", form).forEach(select => {
      const show = () => {
        const field = select.closest(".field");
        const value = select.value === "" ? "" : samples[select.value];
        $(".sample", field).textContent = select.value === "" ? "এই ঘরটি ফাঁকা থাকবে" : value ? "যেমন: " + value : "এই কলামে তথ্য নেই";
        field.classList.toggle("is-missing", select.value === "" && "required" in select.dataset);
      };
      select.addEventListener("change", show);
      show();
    });
  });

  window.ui = { toast, confirm: confirmDialog, bn };
})();
