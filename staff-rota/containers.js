
// Admin "Containers" panel: incoming container dates, times and crew start.
// The list is read from the "Containers" tab (gviz CSV, headers=0). Saves go to the Apps Script
// (containerSave / containerDelete), which fills the week's existing Delivery planning / unloading rows.
import { SHEET_ID, ISSUES_AUDIO_URL } from "./config.js?v=audio";
import { parseCsv, rangeFromTab } from "./parser.js?v=containers1";
import { sha256Hex, findAccount, storedAdminPassword, rememberAdminPassword, forgetAdminPassword } from "./login.js?v=containers1";

export const CONTAINERS_TAB = "Containers";
const ADMINS = ["Manoranjani", "Nanthini", "Tharsini"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

let rows = [];
let loaded = false;
const ui = {
  open: false, mode: "", id: "", ref: "", notes: "", date: "", time: "11:00", crewStart: "", status: "Expected",
  password: "", askPassword: false, stage: "list", error: "", message: "", flags: [], support: null, confirmCancel: "", showPast: false,
};
let rerenderPanel = () => {};
let afterSave = async () => {};
let currentUser = () => null;
let todayIso = () => new Date().toISOString().slice(0, 10);

export function bindContainers({ rerender, reload, user, today }) {
  rerenderPanel = rerender;
  afterSave = reload;
  currentUser = user;
  if (today) todayIso = today;
}

function isAdmin(user) {
  return Boolean(user && user.role === "admin" && ADMINS.includes(user.name));
}

export function containersButtonHtml(user) {
  if (!isAdmin(user)) return "";
  return '<button type="button" class="ghost" data-action="containers-open">Containers</button>';
}

function isoOf(text) {
  const t = String(text || "").trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = t.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);
  if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  return "";
}

function timeOf(text) {
  const m = String(text || "").trim().match(/^(\d{1,2}):(\d{2})/);
  return m ? m[1].padStart(2, "0") + ":" + m[2] : String(text || "").trim();
}

export function dayLabel(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00Z");
  return DAY[d.getUTCDay()] + " " + d.getUTCDate() + " " + MON[d.getUTCMonth()];
}

export async function loadContainers() {
  const url = "https://docs.google.com/spreadsheets/d/" + SHEET_ID + "/gviz/tq?tqx=out:csv&headers=0&sheet=" + encodeURIComponent(CONTAINERS_TAB) + "&t=" + Date.now();
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return rows;
    const table = parseCsv(await response.text());
    if (!table.length || String(table[0][0] || "").trim() !== "ID") return rows; // tab missing: gviz falls back to the first tab
    rows = table.slice(1).map((r) => ({
      id: String(r[0] || "").trim(), ref: String(r[1] || "").trim(), notes: String(r[2] || "").trim(), date: isoOf(r[3]),
      time: timeOf(r[4]), crewStart: timeOf(r[5]), status: String(r[6] || "Expected").trim() || "Expected",
      addedBy: String(r[7] || "").trim(), updated: String(r[8] || "").trim(), appliedTab: String(r[9] || "").trim(),
      flags: String(r[13] || "").trim(),
    })).filter((c) => c.id && c.date);
    loaded = true;
  } catch { /* keep last copy */ }
  return rows;
}

export function containersLoaded() {
  return loaded;
}

function addMinutes(hhmm, mins) {
  const m = String(hhmm).match(/^(\d{2}):(\d{2})$/);
  if (!m) return "";
  const t = Number(m[1]) * 60 + Number(m[2]) + mins;
  return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
}

function isoUtc(d) { return d.toISOString().slice(0, 10); }

function weekRange(week) {
  if (week.startIso && week.endIso) return { start: week.startIso, end: week.endIso };
  const r = rangeFromTab(week.tabName);
  return r ? { start: isoUtc(r.start), end: isoUtc(r.end) } : null;
}

// Banner lines for a week, built from the Containers tab.
export function containerBannerHtml(week) {
  if (!loaded || !week || !week.tabName) return "";
  const range = weekRange(week);
  if (!range) return "";
  const list = rows.filter((c) => !/^cancelled$/i.test(c.status) && c.date >= range.start && c.date <= range.end).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) return '<p class="note container-line">No container this week.</p>';
  return list.map((c) => '<p class="note container-line">📦 Container arriving ' + esc(dayLabel(c.date)) + (c.time ? " " + esc(c.time) : "")
    + (c.time ? " (unloading " + esc(c.time) + "–" + esc(addMinutes(c.time, 180)) + ")" : "")
    + (c.crewStart ? " (crew start " + esc(c.crewStart) + ")" : "")
    + (c.ref && !/^Container /.test(c.ref) ? " · " + esc(c.ref) : "")
    + (/^arrived$/i.test(c.status) ? " · Arrived" : "") + "</p>").join("");
}

// Remove the container sentences from the sheet note, so the banner shows the tab's data instead.
export function noteWithoutContainers(note) {
  if (!loaded) return note;
  return String(note || "").split(/(?<=\.)\s+/).filter((p) => p.trim() && !/^container delivery\b/i.test(p.trim()) && !/^no container\b/i.test(p.trim())).join(" ");
}

function jsonp(params) {
  return new Promise((resolve, reject) => {
    const cb = "ctCb" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 15000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    script.src = ISSUES_AUDIO_URL + "?" + new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) }).toString();
    document.head.appendChild(script);
  });
}

async function checkSupport() {
  try {
    const data = await jsonp({ action: "rotaEditSupport" });
    ui.support = Boolean(data && data.ok && Number(data.containers) >= 1);
  } catch { ui.support = false; }
  if (ui.open) rerenderPanel();
}

async function adminAuth(admin, password) {
  const account = findAccount(admin);
  if (!account) return "";
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  if (hash !== account.hash) return null;
  return sha256Hex(admin + "|" + account.salt + ":" + account.hash);
}

// Returns {auth} or null after showing the password error.
async function getAuth() {
  const user = currentUser();
  const usedStored = !ui.askPassword && Boolean(storedAdminPassword(user.name));
  const typed = usedStored ? storedAdminPassword(user.name) : ui.password;
  const auth = await adminAuth(user.name, typed);
  if (auth === null) {
    if (usedStored) forgetAdminPassword();
    ui.askPassword = true;
    ui.password = "";
    ui.error = usedStored ? "Your saved password was not accepted. Enter your password again." : "Wrong password.";
    rerenderPanel();
    return null;
  }
  if (!usedStored && typed) rememberAdminPassword(user.name, typed);
  return { auth, usedStored };
}

function openPanel() {
  if (!isAdmin(currentUser())) return;
  Object.assign(ui, { open: true, mode: "", error: "", message: "", flags: [], confirmCancel: "", password: "", stage: "list" });
  checkSupport();
  loadContainers().then(() => rerenderPanel());
  rerenderPanel();
}

function startForm(c) {
  Object.assign(ui, {
    mode: c ? "edit" : "add", id: c ? c.id : "", ref: c ? c.ref : "", notes: c ? c.notes : "", date: c ? c.date : "",
    time: c ? c.time : "11:00", crewStart: c ? c.crewStart : "", status: c && !/^cancelled$/i.test(c.status) ? c.status : "Expected",
    error: "", message: "", flags: [], confirmCancel: "",
  });
}

function readInputs() {
  const root = document.querySelector(".ct-dialog");
  if (!root) return;
  const val = (sel) => { const el = root.querySelector(sel); return el ? el.value : null; };
  const map = { ref: "#ct-ref", notes: "#ct-notes", date: "#ct-date", time: "#ct-time", crewStart: "#ct-crew", status: "#ct-status", password: "#ct-password" };
  for (const [k, sel] of Object.entries(map)) { const v = val(sel); if (v != null) ui[k] = v; }
}

function passwordHtml(disabled) {
  const me = currentUser();
  if (me && !ui.askPassword && storedAdminPassword(me.name)) return "";
  return '<label class="edit-pass">Your password <input type="password" id="ct-password" autocomplete="current-password" value="' + esc(ui.password) + '" ' + disabled + "></label>";
}

function flagsHtml(flags) {
  if (!flags || !flags.length) return "";
  return '<ul class="ct-flags">' + flags.map((f) => '<li class="' + (/⚠/.test(f) ? "ct-warn" : "") + '">' + esc(f) + "</li>").join("") + "</ul>";
}

function itemHtml(c, disabled) {
  const cancelled = /^cancelled$/i.test(c.status);
  const past = c.date < todayIso();
  const flags = c.flags ? c.flags.split(/\n+/) : [];
  return '<li class="ct-item' + (cancelled ? " ct-cancelled" : "") + (past ? " ct-past" : "") + '">'
    + '<div class="ct-when"><strong>' + esc(dayLabel(c.date)) + " " + esc(c.date.slice(0, 4)) + "</strong>"
    + (c.time ? " · " + esc(c.time) + "–" + esc(addMinutes(c.time, 180)) + " UK" : "")
    + (c.crewStart ? " · crew start " + esc(c.crewStart) : "") + "</div>"
    + '<div class="ct-ref">' + esc(c.ref) + ' <span class="ct-status">' + esc(c.status) + "</span>" + (c.notes ? '<small class="ol-future">' + esc(c.notes) + "</small>" : "") + "</div>"
    + (!c.appliedTab && !cancelled && !past ? '<small class="ol-future">Week tab not ready yet: tasks are added when the week is drafted.</small>' : "")
    + flagsHtml(flags)
    + (cancelled ? "" : '<div class="ct-actions"><button type="button" class="ol-small" data-ct="edit" data-id="' + esc(c.id) + '" ' + disabled + ">Edit</button> "
      + (ui.confirmCancel === c.id
        ? '<button type="button" class="ol-small ol-danger" data-ct="cancel-confirm" data-id="' + esc(c.id) + '" ' + disabled + ">Yes, cancel container</button> <button type=\"button\" class=\"ol-small\" data-ct=\"cancel-back\">Back</button>"
        : '<button type="button" class="ol-small ol-danger" data-ct="cancel" data-id="' + esc(c.id) + '" ' + disabled + ">Cancel container</button>")
      + "</div>")
    + (ui.confirmCancel === c.id ? passwordHtml(disabled) : "")
    + "</li>";
}

function formHtml(disabled) {
  const statuses = ["Expected", "Arrived"];
  if (ui.status === "Cancelled") statuses.push("Cancelled");
  return '<div class="ct-form"><h4>' + (ui.mode === "edit" ? "Edit container" : "Add container") + "</h4>"
    + '<label class="staff-field">Container ref/name <input type="text" id="ct-ref" maxlength="80" value="' + esc(ui.ref) + '" ' + disabled + "></label>"
    + '<label class="staff-field">Arrival date <input type="date" id="ct-date" value="' + esc(ui.date) + '" ' + disabled + "></label>"
    + '<div class="ct-times"><label class="staff-field">Arrival time (UK) <input type="time" id="ct-time" value="' + esc(ui.time) + '" ' + disabled + "></label>"
    + '<label class="staff-field">Crew start time (UK) <input type="time" id="ct-crew" value="' + esc(ui.crewStart) + '" ' + disabled + "></label></div>"
    + '<label class="staff-field">Supplier/notes <input type="text" id="ct-notes" maxlength="200" value="' + esc(ui.notes) + '" ' + disabled + "></label>"
    + '<label class="staff-field">Status <select id="ct-status" ' + disabled + ">" + statuses.map((s) => '<option value="' + s + '" ' + (ui.status === s ? "selected" : "") + ">" + s + "</option>").join("") + "</select></label>"
    + passwordHtml(disabled)
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-ct="form-cancel">Back</button>'
    + '<button type="button" class="edit-save" data-ct="save" ' + (ui.stage === "saving" || ui.support === false ? "disabled" : "") + ">" + (ui.stage === "saving" ? "Saving…" : ui.support === false ? "Save (not available yet)" : "Save") + "</button></div>"
    + "</div>";
}

export function containersPanelHtml() {
  if (!ui.open) return "";
  const disabled = ui.stage === "saving" ? "disabled" : "";
  const today = todayIso();
  const sorted = rows.slice().sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = sorted.filter((c) => c.date >= today);
  const past = sorted.filter((c) => !upcoming.includes(c)).reverse();
  const support = ui.support === false ? '<p class="edit-note">Saving is not available yet. It needs a one-time update of the rota\'s Google Apps Script.</p>' : "";
  return '<div class="edit-backdrop ct-backdrop"><div class="edit-dialog ct-dialog" role="dialog" aria-modal="true" aria-label="Containers">'
    + "<h3>Containers</h3>"
    + '<p class="edit-note">Incoming containers. When a container is added or moved, that day\'s Delivery planning and Delivery unloading rows are filled in the week tab.</p>'
    + (ui.mode === "add" || ui.mode === "edit" ? formHtml(disabled) :
      '<p><button type="button" class="ol-small ct-add" data-ct="add" ' + disabled + ">+ Add container</button></p>"
      + "<h4>Upcoming containers</h4>"
      + (upcoming.length ? '<ul class="ct-list">' + upcoming.map((c) => itemHtml(c, disabled)).join("") + "</ul>" : '<p class="hint">No upcoming containers.</p>')
      + (past.length ? '<p><button type="button" class="ol-small" data-ct="toggle-past">' + (ui.showPast ? "Hide" : "Show") + " past and cancelled containers</button></p>" : "")
      + (ui.showPast ? '<ul class="ct-list">' + past.map((c) => itemHtml(c, disabled)).join("") + "</ul>" : ""))
    + support
    + (ui.error ? '<p class="edit-error" role="alert">' + esc(ui.error) + "</p>" : "")
    + (ui.message ? '<p class="edit-ok" role="status">' + esc(ui.message) + "</p>" : "")
    + (ui.mode ? "" : flagsHtml(ui.flags))
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-ct="close">Close</button></div>'
    + "</div></div>";
}

async function send(body) {
  await fetch(ISSUES_AUDIO_URL, {
    method: "POST", mode: "no-cors", cache: "no-store",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
  });
}

async function saveForm() {
  const user = currentUser();
  if (!isAdmin(user)) return;
  if (ui.support === false) { ui.error = "Saving is not available yet."; rerenderPanel(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ui.date)) { ui.error = "Choose the arrival date."; rerenderPanel(); return; }
  const a = await getAuth();
  if (!a) return;
  ui.stage = "saving"; ui.error = ""; ui.message = "";
  rerenderPanel();
  const idsBefore = new Set(rows.map((c) => c.id));
  const wantRef = ui.ref.trim();
  const matches = (c) => c.date === ui.date && c.time === ui.time && c.crewStart === ui.crewStart
    && c.status.toLowerCase() === ui.status.toLowerCase() && (!wantRef || c.ref === wantRef) && c.notes === ui.notes.trim();
  try {
    await send({ action: "containerSave", admin: user.name, auth: a.auth, id: ui.id || null, ref: wantRef, notes: ui.notes.trim(), date: ui.date, time: ui.time, crewStart: ui.crewStart, status: ui.status });
  } catch {
    ui.stage = "list"; ui.error = "Could not reach the sheet. Check the internet and try again."; rerenderPanel(); return;
  }
  let saved = null;
  for (let i = 0; i < 10 && !saved; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    await loadContainers();
    saved = ui.id
      ? rows.find((c) => c.id === ui.id && matches(c)) || null
      : rows.find((c) => !idsBefore.has(c.id) && matches(c)) || null;
  }
  ui.stage = "list";
  if (saved) {
    ui.mode = "";
    ui.message = "Saved: " + saved.ref + ", " + dayLabel(saved.date) + ".";
    ui.flags = saved.flags ? saved.flags.split(/\n+/) : [];
    await afterSave();
  } else {
    const clash = rows.find((c) => c.date === ui.date && c.id !== ui.id && !/^cancelled$/i.test(c.status));
    ui.error = clash
      ? "Not saved. There is already a container on " + dayLabel(ui.date) + " (" + clash.ref + ")."
      : "Not saved. Please try again, or check that the rota's Google Apps Script is up to date.";
  }
  rerenderPanel();
}

async function cancelContainer(id) {
  const user = currentUser();
  if (!isAdmin(user)) return;
  if (ui.support === false) { ui.error = "Saving is not available yet."; rerenderPanel(); return; }
  const a = await getAuth();
  if (!a) return;
  ui.stage = "saving"; ui.error = ""; ui.message = "";
  rerenderPanel();
  try {
    await send({ action: "containerDelete", admin: user.name, auth: a.auth, id });
  } catch {
    ui.stage = "list"; ui.error = "Could not reach the sheet. Check the internet and try again."; rerenderPanel(); return;
  }
  let done = false;
  for (let i = 0; i < 8 && !done; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    await loadContainers();
    const c = rows.find((x) => x.id === id);
    done = Boolean(c && /^cancelled$/i.test(c.status));
  }
  ui.stage = "list";
  ui.confirmCancel = "";
  if (done) { ui.message = "Container cancelled. Its delivery tasks were cleared."; await afterSave(); }
  else ui.error = "Not saved. Please try again.";
  rerenderPanel();
}

export async function handleContainersAction(button) {
  const action = button.dataset.ct || button.dataset.action;
  if (action === "containers-open") { openPanel(); return true; }
  if (!ui.open) return false;
  if (action === "close") { ui.open = false; rerenderPanel(); return true; }
  if (action === "add") { startForm(null); rerenderPanel(); return true; }
  if (action === "edit") { startForm(rows.find((c) => c.id === button.dataset.id)); rerenderPanel(); return true; }
  if (action === "form-cancel") { readInputs(); ui.mode = ""; ui.error = ""; rerenderPanel(); return true; }
  if (action === "toggle-past") { ui.showPast = !ui.showPast; rerenderPanel(); return true; }
  if (action === "cancel") { ui.confirmCancel = button.dataset.id; ui.error = ""; rerenderPanel(); return true; }
  if (action === "cancel-back") { ui.confirmCancel = ""; rerenderPanel(); return true; }
  if (action === "cancel-confirm") { readInputs(); await cancelContainer(button.dataset.id); return true; }
  if (action === "save") { readInputs(); await saveForm(); return true; }
  return false;
}

export function containersIsOpen() {
  return ui.open;
}

if (typeof document !== "undefined") document.addEventListener("click", (event) => {
  const button = event.target.closest && event.target.closest("[data-ct]");
  if (!button) return;
  handleContainersAction(button);
});
