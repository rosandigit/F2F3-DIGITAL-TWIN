// Admin "Edit history": reads the "Rota edits" log through the Apps Script (GET action editHistory).
// The admin's session password is used automatically; only the derived auth token is sent.
import { ISSUES_AUDIO_URL } from "./config.js?v=audio";
import { sha256Hex, findAccount, storedAdminPassword, rememberAdminPassword, forgetAdminPassword } from "./login.js?v=containers1";

const ADMINS = ["Manoranjani", "Nanthini", "Tharsini"];
const PAGE = 20;
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

let rows = [];
const ui = {
  open: false, stage: "idle", error: "", password: "", askPassword: false, support: null, shown: PAGE,
  from: "", to: "", who: "", staff: "", week: "", type: "", q: "",
};
let rerenderPanel = () => {};
let currentUser = () => null;

export function bindHistory({ rerender, user }) {
  rerenderPanel = rerender;
  currentUser = user;
}

function isAdmin(user) {
  return Boolean(user && user.role === "admin" && ADMINS.includes(user.name));
}

export function historyButtonHtml(user) {
  if (!isAdmin(user)) return "";
  return '<button type="button" class="ghost" data-action="history-open">Edit history</button>';
}

function jsonp(params) {
  return new Promise((resolve, reject) => {
    const cb = "ehCb" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 20000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    script.src = ISSUES_AUDIO_URL + "?" + new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) }).toString();
    document.head.appendChild(script);
  });
}

async function adminAuth(admin, password) {
  const account = findAccount(admin);
  if (!account) return "";
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  if (hash !== account.hash) return null;
  return sha256Hex(admin + "|" + account.salt + ":" + account.hash);
}

async function load() {
  const user = currentUser();
  if (!isAdmin(user)) return;
  const usedStored = !ui.askPassword && Boolean(storedAdminPassword(user.name));
  const typed = usedStored ? storedAdminPassword(user.name) : ui.password;
  if (!typed) { ui.stage = "password"; rerenderPanel(); return; }
  const auth = await adminAuth(user.name, typed);
  if (auth === null) {
    if (usedStored) forgetAdminPassword();
    ui.askPassword = true; ui.password = ""; ui.stage = "password";
    ui.error = usedStored ? "Your saved password was not accepted. Enter your password again." : "Wrong password.";
    rerenderPanel();
    return;
  }
  if (!usedStored) rememberAdminPassword(user.name, typed);
  ui.stage = "loading"; ui.error = "";
  rerenderPanel();
  try {
    const support = await jsonp({ action: "rotaEditSupport" }).catch(() => null);
    ui.support = Boolean(support && support.ok && Number(support.editHistory) >= 1);
    if (!ui.support) { ui.stage = "unsupported"; rerenderPanel(); return; }
    const data = await jsonp({ action: "editHistory", admin: user.name, auth });
    if (!data || !data.ok) { ui.stage = "error"; ui.error = (data && data.error) || "Could not load the edit history."; rerenderPanel(); return; }
    rows = Array.isArray(data.rows) ? data.rows : [];
    ui.stage = "ready";
  } catch {
    ui.stage = "error"; ui.error = "Could not load the edit history. Check the internet and try again.";
  }
  rerenderPanel();
}

// Log timestamps are UK time "yyyy-MM-dd H:mm".
function parseWhen(text) {
  const m = String(text || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  return { date: m[1] + "-" + m[2] + "-" + m[3], h: Number(m[4] || 0), mi: Number(m[5] || 0), hasTime: m[4] != null };
}

function fmtDate(iso) {
  const d = new Date(iso + "T00:00:00Z");
  return DAY[d.getUTCDay()] + " " + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear();
}

function pad(n) { return String(n).padStart(2, "0"); }

function ukOffsetMinutes(date, h) {
  const probe = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h));
  const name = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeZoneName: "short" }).formatToParts(probe).find((p) => p.type === "timeZoneName");
  return name && /BST|GMT\+1/.test(name.value) ? 60 : 0;
}

export function whenText(text) {
  const w = parseWhen(text);
  if (!w) return String(text || "");
  if (!w.hasTime) return fmtDate(w.date);
  const utc = Date.UTC(+w.date.slice(0, 4), +w.date.slice(5, 7) - 1, +w.date.slice(8, 10), w.h, w.mi) - ukOffsetMinutes(w.date, w.h) * 60000;
  const sl = new Date(utc + 330 * 60000);
  const slIso = sl.toISOString().slice(0, 10);
  return fmtDate(w.date) + ", " + pad(w.h) + ":" + pad(w.mi) + " UK (" + pad(sl.getUTCHours()) + ":" + pad(sl.getUTCMinutes()) + " SL" + (slIso !== w.date ? ", " + fmtDate(slIso) : "") + ")";
}

const DAY_NAMES = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

function weekLabel(week) {
  return String(week || "").replace(/ \(DRAFT\)/, " (draft)");
}

function uniq(list) {
  return [...new Set(list.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function staffNames() {
  const names = new Set();
  for (const r of rows) {
    for (const field of [r.before, r.after, r.details, r.task]) {
      for (const m of String(field || "").matchAll(/\b([A-Z][a-z]{2,})\b/g)) names.add(m[1]);
    }
  }
  const skip = new Set(["Week", "Staff", "Leave", "Unit", "Packing", "Delivery", "Container", "Containers", "Add", "Delete", "Task", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Return", "Parcel", "Kitchen", "Machine", "Warehouse", "Cleaning", "Computer", "Make", "Bin", "Remove", "Sunday", "Friday", "Vendor", "Others", "Maintenance", "Day", "Off", "Helper", "New", "From", "Expected", "Arrived", "Cancelled", "Flags", "Clashes", "Planning", "Unloading", "Weekly", "The", "And", "Tea", "Boxes", "Stocks", "Stock", "Transfer", "Fba", "FBA", "Fridays", "Sundays", "Minus", "Parcels", "Admin", "Stocks", "Boxes", "Jeyanthan", "Fitting", "Ordering", "Handover", "Ready", "Collection", "Making", "Warehouse"]);
  return uniq([...names].filter((n) => !skip.has(n)));
}

function filtered() {
  const q = ui.q.trim().toLowerCase();
  return rows.filter((r) => {
    const w = parseWhen(r.when);
    if (ui.from && (!w || w.date < ui.from)) return false;
    if (ui.to && (!w || w.date > ui.to)) return false;
    if (ui.who && r.who !== ui.who) return false;
    if (ui.week && r.week !== ui.week) return false;
    if (ui.type && r.type !== ui.type) return false;
    const all = [r.week, r.site, r.task, r.day, r.before, r.after, r.details, r.who, r.type].join(" ");
    if (ui.staff && !new RegExp("\\b" + escapeRe(ui.staff) + "\\b").test(all)) return false;
    if (q && !all.toLowerCase().includes(q)) return false;
    return true;
  });
}

function selectHtml(id, label, value, options, allLabel) {
  return '<label class="eh-filter">' + esc(label) + ' <select id="' + id + '" data-eh-filter="' + id + '"><option value="">' + esc(allLabel) + "</option>"
    + options.map((o) => '<option value="' + esc(o.value) + '" ' + (o.value === value ? "selected" : "") + ">" + esc(o.label) + "</option>").join("") + "</select></label>";
}

function changeHtml(r) {
  const before = String(r.before || "").trim();
  const after = String(r.after || "").trim();
  if (!before && !after) return "";
  return '<p class="eh-change"><span class="eh-old">' + (before ? esc(before).replace(/\\n/g, "\n") : "(empty)") + '</span> <span aria-hidden="true">→</span> <span class="eh-new">' + (after ? esc(after).replace(/\\n/g, "\n") : "(empty)") + "</span></p>";
}

function detailsHtml(r) {
  const d = String(r.details || "").trim();
  if (!d) return "";
  const parts = d.split(/\s*\|\|\s*/);
  return '<details class="eh-details"><summary>Details</summary>' + parts.map((p) => "<p>" + esc(p).replace(/\\n|\n/g, "<br>") + "</p>").join("") + "</details>";
}

function rowHtml(r) {
  const where = [weekLabel(r.week), r.site, r.task, r.day ? (DAY_NAMES[String(r.day).toLowerCase()] || r.day) : ""].filter(Boolean).join(" · ");
  return '<li class="eh-item">'
    + '<div class="eh-top"><span class="eh-type">' + esc(r.type || "Edit") + "</span> <span class=\"eh-who\">" + esc(r.who) + "</span></div>"
    + '<div class="eh-when">' + esc(whenText(r.when)) + "</div>"
    + '<div class="eh-where">' + esc(where) + "</div>"
    + changeHtml(r)
    + detailsHtml(r)
    + "</li>";
}

function readFilters() {
  const root = document.querySelector(".eh-dialog");
  if (!root) return;
  const get = (id) => { const el = root.querySelector("#" + id); return el ? el.value : null; };
  for (const [k, id] of [["from", "eh-from"], ["to", "eh-to"], ["who", "eh-who"], ["staff", "eh-staff"], ["week", "eh-week"], ["type", "eh-type"], ["q", "eh-q"], ["password", "eh-password"]]) {
    const v = get(id);
    if (v != null) ui[k] = v;
  }
}

export function historyPanelHtml() {
  if (!ui.open) return "";
  let body = "";
  if (ui.stage === "password") {
    body = '<label class="edit-pass">Your password <input type="password" id="eh-password" autocomplete="current-password" value="' + esc(ui.password) + '"></label>'
      + '<div class="edit-actions"><button type="button" class="edit-save" data-eh="unlock">Show history</button></div>';
  } else if (ui.stage === "loading" || ui.stage === "idle") {
    body = '<p class="hint">Loading edit history…</p>';
  } else if (ui.stage === "unsupported") {
    body = '<p class="edit-note">Edit history is not available yet. It needs a one-time update of the rota\'s Google Apps Script.</p>';
  } else if (ui.stage === "error") {
    body = '<p><button type="button" class="ol-small" data-eh="reload">Try again</button></p>';
  } else {
    const list = filtered();
    const shown = list.slice(0, ui.shown);
    body = '<div class="eh-filters">'
      + '<label class="eh-filter">From <input type="date" id="eh-from" data-eh-filter="eh-from" value="' + esc(ui.from) + '"></label>'
      + '<label class="eh-filter">To <input type="date" id="eh-to" data-eh-filter="eh-to" value="' + esc(ui.to) + '"></label>'
      + selectHtml("eh-who", "Admin/editor", ui.who, uniq(rows.map((r) => r.who)).map((v) => ({ value: v, label: v })), "All")
      + selectHtml("eh-staff", "Staff name", ui.staff, staffNames().map((v) => ({ value: v, label: v })), "All")
      + selectHtml("eh-week", "Week", ui.week, uniq(rows.map((r) => r.week)).map((v) => ({ value: v, label: weekLabel(v) })), "All")
      + selectHtml("eh-type", "Action type", ui.type, uniq(rows.map((r) => r.type)).map((v) => ({ value: v, label: v })), "All")
      + '<label class="eh-filter eh-search">Search <input type="search" id="eh-q" data-eh-filter="eh-q" value="' + esc(ui.q) + '" placeholder="Task, name, text…"></label>'
      + '<button type="button" class="ol-small" data-eh="clear">Clear filters</button>'
      + "</div>"
      + '<p class="eh-count">' + list.length + (list.length === 1 ? " change" : " changes") + (list.length !== rows.length ? " (of " + rows.length + ")" : "") + ', newest first. <button type="button" class="ol-small" data-eh="reload">Refresh</button></p>'
      + (shown.length ? '<ol class="eh-list">' + shown.map(rowHtml).join("") + "</ol>" : '<p class="hint">No changes match these filters.</p>')
      + (list.length > shown.length ? '<p class="eh-more"><button type="button" class="ol-small" data-eh="more">Load more (' + (list.length - shown.length) + " left)</button></p>" : "");
  }
  return '<div class="edit-backdrop eh-backdrop"><div class="edit-dialog eh-dialog" role="dialog" aria-modal="true" aria-label="Edit history">'
    + "<h3>Edit history</h3>"
    + '<p class="edit-note">Changes saved from this rota page: rota edits, added or deleted tasks, offs and leave, new staff and containers.</p>'
    + (ui.error ? '<p class="edit-error" role="alert">' + esc(ui.error) + "</p>" : "")
    + body
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-eh="close">Close</button></div>'
    + "</div></div>";
}

export async function handleHistoryAction(button) {
  const action = button.dataset.eh || button.dataset.action;
  if (action === "history-open") {
    if (!isAdmin(currentUser())) return true;
    ui.open = true; ui.error = ""; ui.shown = PAGE;
    rerenderPanel();
    await load();
    return true;
  }
  if (!ui.open) return false;
  if (action === "close") { ui.open = false; rerenderPanel(); return true; }
  if (action === "unlock") { readFilters(); ui.askPassword = true; await load(); return true; }
  if (action === "reload") { await load(); return true; }
  if (action === "more") { ui.shown += PAGE; rerenderPanel(); return true; }
  if (action === "clear") { Object.assign(ui, { from: "", to: "", who: "", staff: "", week: "", type: "", q: "", shown: PAGE }); rerenderPanel(); return true; }
  return false;
}

if (typeof document !== "undefined") {
  document.addEventListener("click", (event) => {
    const button = event.target.closest && event.target.closest("[data-eh]");
    if (!button) return;
    handleHistoryAction(button);
  });
  const onFilter = (event) => {
    const el = event.target;
    if (!el || !el.dataset || !el.dataset.ehFilter || !ui.open) return;
    readFilters();
    ui.shown = PAGE;
    const id = el.id;
    const pos = el.selectionStart;
    rerenderPanel();
    if (event.type === "input") {
      const again = document.querySelector("#" + id);
      if (again) { again.focus(); try { if (pos != null) again.setSelectionRange(pos, pos); } catch { /* date inputs */ } }
    }
  };
  document.addEventListener("change", (event) => {
    const t = event.target;
    if (t && (t.tagName === "SELECT" || t.type === "date") && t.dataset && t.dataset.ehFilter) onFilter(event);
  });
  document.addEventListener("input", (event) => {
    if (event.target && event.target.type === "search") onFilter(event);
  });
}
