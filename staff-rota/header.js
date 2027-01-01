
// Compact icon buttons for the top bar, with a quick tooltip.
// Keeps the original buttons, their data-action attributes and click handlers.
const ICONS = {
  issues: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2"/><path d="M12 19v3M8 22h8"/>',
  "offleave-open": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18M9.5 13l5 5M14.5 13l-5 5"/>',
  "containers-open": '<path d="M2 7h12v10H2zM14 11h4l4 3v3h-8z"/><path d="M5 10v4M8 10v4M11 10v4"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  "history-open": '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12A9 9 0 0 1 18.5 5.8L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  logout: '<path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/><path d="M15 17l5-5-5-5M20 12H9"/>',
  "staff-add-open": '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M19 8v6M16 11h6"/>',
  summary: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pdf: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  default: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',
};

let tip = null;
let tipFor = null;

function hideTip() {
  if (tip) tip.hidden = true;
  tipFor = null;
}

function showTip(button) {
  if (!button || !button.isConnected) return;
  if (!tip || !tip.isConnected) {
    tip = document.createElement("div");
    tip.id = "header-tooltip";
    tip.className = "header-tooltip";
    tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
  }
  tip.textContent = button.getAttribute("aria-label") || "";
  tip.hidden = false;
  tipFor = button;
  const rect = button.getBoundingClientRect();
  const width = tip.offsetWidth;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
  tip.style.left = left + "px";
  tip.style.top = (rect.bottom + 6) + "px";
}

export function decorateHeader() {
  for (const button of document.querySelectorAll(".bar-actions button")) {
    if (button.dataset.iconDone) continue;
    const loading = button.dataset.action === "refresh" && /^Loading/.test(button.textContent.trim());
    const label = loading ? "Refresh" : button.textContent.trim();
    if (!label) continue;
    let key = button.dataset.action || "";
    if (key === "view") key = button.dataset.view || "";
    const svg = ICONS[key] || ICONS.default;
    const name = loading ? "Loading…" : label;
    button.classList.add("icon-btn");
    button.dataset.iconDone = "1";
    button.setAttribute("aria-label", name);
    button.setAttribute("title", name);
    button.innerHTML = '<svg class="' + (loading ? "icon-spin" : "") + '" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + svg + "</svg>";
    const small = document.createElement("span");
    small.className = "icon-label";
    small.setAttribute("aria-hidden", "true");
    small.textContent = name;
    button.appendChild(small);
  }
  if (tipFor && !tipFor.isConnected) hideTip();
}

function headerButton(target) {
  return target && target.closest ? target.closest(".bar-actions .icon-btn") : null;
}

document.addEventListener("pointerover", (event) => {
  if (event.pointerType === "touch") return;
  const button = headerButton(event.target);
  if (button) showTip(button);
});
document.addEventListener("pointerout", (event) => {
  const button = headerButton(event.target);
  if (button && !button.contains(event.relatedTarget)) hideTip();
});
let lastPointer = "";
document.addEventListener("pointerdown", (event) => { lastPointer = event.pointerType; }, true);
document.addEventListener("keydown", (event) => { if (event.key === "Tab") lastPointer = ""; }, true);
document.addEventListener("focusin", (event) => {
  const button = headerButton(event.target);
  if (button && lastPointer !== "touch") showTip(button);
});
document.addEventListener("focusout", (event) => {
  if (headerButton(event.target)) hideTip();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideTip();
});
document.addEventListener("click", () => {
  if (tipFor && !tipFor.matches(":hover")) hideTip();
}, true);
window.addEventListener("scroll", hideTip, { passive: true });
window.addEventListener("resize", hideTip);

if (typeof MutationObserver !== "undefined") {
  const app = document.querySelector("#app");
  if (app) new MutationObserver(() => decorateHeader()).observe(app, { childList: true });
}
decorateHeader();

// ---- New version check -------------------------------------------------------
const currentVersion = new URL(import.meta.url).searchParams.get("v") || "";
let checking = false;
let lastCheck = 0;
let pendingPosts = 0;

const originalFetch = window.fetch.bind(window);
window.fetch = function (input, init) {
  const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
  if (method !== "POST") return originalFetch(input, init);
  pendingPosts++;
  return originalFetch(input, init).finally(() => { pendingPosts--; });
};

function safeToReload() {
  if (document.querySelector('[role="dialog"], [aria-modal="true"], .edit-backdrop')) return false;
  if (pendingPosts > 0) return false;
  for (const status of document.querySelectorAll(".edit-status, .edit-error")) {
    if (status.textContent.trim()) return false;
  }
  for (const area of document.querySelectorAll("textarea")) {
    if (area.value.trim()) return false;
  }
  const review = document.querySelector("[data-take-review]");
  if (review && !review.hidden && review.childElementCount) return false;
  const active = document.activeElement;
  if (active && active.matches && active.matches("input, textarea, select")) return false;
  return true;
}

let recordingCheck = () => false;
export function setRecordingCheck(fn) {
  recordingCheck = fn;
}

function showUpdateBar() {
  if (document.querySelector("#update-bar")) return;
  const bar = document.createElement("div");
  bar.id = "update-bar";
  bar.className = "update-bar";
  bar.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Page updated, tap to reload";
  button.addEventListener("click", () => location.reload());
  bar.appendChild(button);
  document.body.appendChild(bar);
}

export async function checkForUpdate() {
  if (checking) return;
  if (document.visibilityState === "hidden") return;
  checking = true;
  lastCheck = Date.now();
  try {
    const url = new URL("./index.html", import.meta.url);
    url.search = "";
    url.searchParams.set("t", String(Date.now()));
    const response = await originalFetch(url.toString(), { cache: "no-store" });
    if (!response.ok) return;
    const doc = new DOMParser().parseFromString(await response.text(), "text/html");
    const script = [...doc.querySelectorAll("script[src]")].find((s) => /(^|\/)app\.js(\?|$)/.test(s.getAttribute("src") || ""));
    if (!script) return;
    const latest = new URL(script.getAttribute("src"), url).searchParams.get("v") || "";
    if (!latest || latest === currentVersion) return;
    let tried = false;
    try { tried = sessionStorage.getItem("ledsone-rota-reloaded-for") === latest; } catch { /* ignore */ }
    let recording = false;
    try { recording = Boolean(recordingCheck()); } catch { /* ignore */ }
    if (!tried && !recording && safeToReload()) {
      try { sessionStorage.setItem("ledsone-rota-reloaded-for", latest); } catch { /* ignore */ }
      location.reload();
      return;
    }
    showUpdateBar();
  } catch {
    // Offline or a failed check: try again next time.
  } finally {
    checking = false;
  }
}

function onReturn() {
  if (document.visibilityState === "hidden") return;
  if (Date.now() - lastCheck < 3000) return;
  checkForUpdate();
}

if (currentVersion) {
  setInterval(checkForUpdate, 3 * 60 * 1000);
  window.addEventListener("focus", onReturn);
  document.addEventListener("visibilitychange", onReturn);
}
