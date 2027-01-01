
// Admin "Add staff": "+ Add staff" in the Staff off & leave panel opens this dialog.
// Saves go to the Apps Script (action "addStaff"). The staff list with salted hashes only comes
// from GET action "staffList" and is merged with the built-in login list.
import { ISSUES_AUDIO_URL } from "./config.js?v=audio";
import { sha256Hex, findAccount, storedAdminPassword, rememberAdminPassword, forgetAdminPassword, mergeExtraAccounts, loadCachedExtraAccounts } from "./login.js?v=containers1";

const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sun", "Sun"]];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

const ui = {
  open: false, name: "", site: "both", offDays: [], start: "", pin: "", pin2: "", password: "", askPassword: false,
  stage: "edit", error: "", message: "", support: null,
};
let rerenderDialog = () => {};
let afterSave = async () => {};
let currentUser = () => null;
let todayIso = () => new Date().toISOString().slice(0, 10);

export function bindAddStaff({ rerender, reload, user, today }) {
  rerenderDialog = rerender;
  afterSave = reload;
  currentUser = user;
  if (today) todayIso = today;
}

function isAdmin(user) {
  return Boolean(user && user.role === "admin" && ["Manoranjani", "Nanthini", "Tharsini"].includes(user.name));
}

export function addStaffButtonHtml() {
  if (!isAdmin(currentUser())) return "";
  return '<p class="staff-add-row"><button type="button" class="ol-small staff-add-btn" data-action="staff-add-open">+ Add staff</button></p>';
}

function jsonp(params) {
  return new Promise((resolve, reject) => {
    const cb = "staffCb" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("timeout")); }, 15000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("load")); };
    script.src = ISSUES_AUDIO_URL + "?" + new URLSearchParams({ ...params, callback: cb, t: String(Date.now()) }).toString();
    document.head.appendChild(script);
  });
}

// Load added staff (salted hashes only) and merge them into the login list.
export async function loadStaffList() {
  loadCachedExtraAccounts();
  try {
    const data = await jsonp({ action: "staffList" });
    if (data && data.ok && Array.isArray(data.staff)) mergeExtraAccounts(data.staff);
  } catch { /* keep built-in list and cached added staff */ }
}

async function checkSupport() {
  try {
    const data = await jsonp({ action: "rotaEditSupport" });
    ui.support = Boolean(data && data.ok && Number(data.addStaff) >= 1);
  } catch {
    ui.support = false;
  }
  if (ui.open) rerenderDialog();
}

function openDialog() {
  if (!isAdmin(currentUser())) return;
  Object.assign(ui, { open: true, name: "", site: "both", offDays: [], start: todayIso(), pin: "", pin2: "", password: "", askPassword: false, stage: "edit", error: "", message: "" });
  checkSupport();
  rerenderDialog();
}

function readInputs() {
  const root = document.querySelector(".staff-dialog");
  if (!root) return;
  const val = (sel) => { const el = root.querySelector(sel); return el ? el.value : null; };
  const n = val("#staff-name"); if (n != null) ui.name = n;
  const s = val("#staff-start"); if (s != null) ui.start = s;
  const p = val("#staff-pin"); if (p != null) ui.pin = p.trim();
  const p2 = val("#staff-pin2"); if (p2 != null) ui.pin2 = p2.trim();
  const pass = val("#staff-password"); if (pass != null) ui.password = pass;
  const site = root.querySelector("[data-staff-site]:checked"); if (site) ui.site = site.dataset.staffSite;
  if (root.querySelector("[data-staff-off]")) ui.offDays = [...root.querySelectorAll("[data-staff-off]")].filter((b) => b.checked).map((b) => b.dataset.staffOff);
}

export function staffDialogHtml() {
  if (!ui.open) return "";
  const me = currentUser();
  const disabled = ui.stage === "saving" ? "disabled" : "";
  const blocked = ui.support === false;
  const sites = [["u3", "Unit 3"], ["f2", "F2&amp;F3"], ["both", "Both"]].map(([id, label]) =>
    '<label class="staff-choice"><input type="radio" name="staff-site" data-staff-site="' + id + '" ' + (ui.site === id ? "checked" : "") + " " + disabled + "> " + label + "</label>").join("");
  const offs = DAYS.map(([k, label]) =>
    '<label class="staff-choice"><input type="checkbox" data-staff-off="' + label + '" ' + (ui.offDays.includes(label) ? "checked" : "") + " " + disabled + "> " + label + "</label>").join("");
  const passField = (me && !ui.askPassword && storedAdminPassword(me.name)) ? ""
    : '<label class="edit-pass">Your password <input type="password" id="staff-password" autocomplete="current-password" value="' + esc(ui.password) + '" ' + disabled + "></label>";
  const support = blocked ? '<p class="edit-note">Saving is not available yet. It needs a one-time update of the rota\'s Google Apps Script.</p>' : "";
  return '<div class="edit-backdrop staff-backdrop" data-staff-backdrop>'
    + '<div class="edit-dialog staff-dialog" role="dialog" aria-modal="true" aria-label="Add staff">'
    + "<h3>Add staff</h3>"
    + '<p class="edit-note">New people are added as Staff. They can log in with the 4-digit password you set here.</p>'
    + '<label class="staff-field">Name <input type="text" id="staff-name" maxlength="40" autocomplete="off" value="' + esc(ui.name) + '" ' + disabled + "></label>"
    + '<fieldset class="staff-group"><legend>Site(s)</legend><div class="staff-choices">' + sites + "</div></fieldset>"
    + '<fieldset class="staff-group"><legend>Weekly off day(s)</legend><div class="staff-choices">' + offs + '</div><p class="hint">Saturday is off for everyone.</p></fieldset>'
    + '<label class="staff-field">Start date <input type="date" id="staff-start" value="' + esc(ui.start) + '" ' + disabled + "></label>"
    + '<label class="staff-field">4-digit password <input type="password" id="staff-pin" inputmode="numeric" maxlength="4" autocomplete="new-password" value="' + esc(ui.pin) + '" ' + disabled + "></label>"
    + '<label class="staff-field">Type the password again <input type="password" id="staff-pin2" inputmode="numeric" maxlength="4" autocomplete="new-password" value="' + esc(ui.pin2) + '" ' + disabled + "></label>"
    + passField
    + support
    + (ui.error ? '<p class="edit-error" role="alert">' + esc(ui.error) + "</p>" : "")
    + (ui.message ? '<p class="edit-ok" role="status">' + esc(ui.message) + "</p>" : "")
    + '<div class="edit-actions"><button type="button" class="edit-cancel" data-action="staff-add-cancel">' + (ui.message ? "Close" : "Cancel") + "</button>"
    + (ui.message ? "" : '<button type="button" class="edit-save" data-action="staff-add-save" ' + (ui.stage === "saving" || blocked ? "disabled" : "") + ">" + (ui.stage === "saving" ? "Saving…" : blocked ? "Save (not available yet)" : "Save") + "</button>")
    + "</div></div></div>";
}

async function adminAuth(admin, password) {
  const account = findAccount(admin);
  if (!account) return "";
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  if (hash !== account.hash) return null;
  return sha256Hex(admin + "|" + account.salt + ":" + account.hash);
}

async function save() {
  const user = currentUser();
  if (!isAdmin(user)) { ui.error = "Only admins can add staff."; rerenderDialog(); return; }
  if (ui.support === false) { ui.error = "Saving is not available yet."; rerenderDialog(); return; }
  const name = ui.name.replace(/\s+/g, " ").trim();
  if (!/^[A-Za-z][A-Za-z .'-]{1,39}$/.test(name)) { ui.error = "Enter the staff name (letters only)."; rerenderDialog(); return; }
  if (findAccount(name) || findAccount(name.charAt(0).toUpperCase() + name.slice(1))) { ui.error = name + " is already in the staff list."; rerenderDialog(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ui.start)) { ui.error = "Choose a start date."; rerenderDialog(); return; }
  if (!/^\d{4}$/.test(ui.pin)) { ui.error = "The password must be 4 digits."; rerenderDialog(); return; }
  if (ui.pin !== ui.pin2) { ui.error = "The two passwords do not match."; rerenderDialog(); return; }
  const usedStored = !ui.askPassword && Boolean(storedAdminPassword(user.name));
  const typed = usedStored ? storedAdminPassword(user.name) : ui.password;
  const auth = await adminAuth(user.name, typed);
  if (auth === null) {
    if (usedStored) forgetAdminPassword();
    ui.askPassword = true;
    ui.password = "";
    ui.error = usedStored ? "Your saved password was not accepted. Enter your password again." : "Wrong password.";
    rerenderDialog();
    return;
  }
  if (!usedStored && typed) rememberAdminPassword(user.name, typed);
  ui.stage = "saving";
  ui.error = "";
  rerenderDialog();
  try {
    await fetch(ISSUES_AUDIO_URL, {
      method: "POST", mode: "no-cors", cache: "no-store",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "addStaff", admin: user.name, auth, name, site: ui.site, offDays: ui.offDays, start: ui.start, pin: ui.pin, pinConfirm: ui.pin2 }),
    });
  } catch {
    ui.stage = "edit";
    ui.error = "Could not reach the sheet. Check the internet and try again.";
    rerenderDialog();
    return;
  }
  ui.pin = "";
  ui.pin2 = "";
  let found = false;
  const want = name.toLowerCase();
  for (let attempt = 0; attempt < 8 && !found; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const data = await jsonp({ action: "staffList" });
      if (data && data.ok && Array.isArray(data.staff)) {
        mergeExtraAccounts(data.staff);
        found = data.staff.some((s) => String(s.name || "").toLowerCase() === want);
      }
    } catch { /* retry */ }
  }
  ui.stage = "edit";
  ui.password = "";
  if (found) {
    ui.message = name.charAt(0).toUpperCase() + name.slice(1) + " was added. They can now log in with their password.";
    await afterSave();
  } else {
    ui.error = ui.support === false ? "Saving is not available yet." : "Not saved. Please try again, or check that the rota's Google Apps Script is up to date.";
    if (usedStored && ui.support !== false) {
      forgetAdminPassword();
      ui.askPassword = true;
      ui.error = "Not saved. If your password was changed, enter it again and retry.";
    }
  }
  rerenderDialog();
}

export async function handleAddStaffAction(action, button) {
  if (action === "staff-add-open") { openDialog(); return true; }
  if (!ui.open) return false;
  if (action === "staff-add-cancel") {
    const saved = Boolean(ui.message);
    ui.open = false;
    ui.pin = ""; ui.pin2 = ""; ui.password = "";
    rerenderDialog();
    if (saved) await afterSave();
    return true;
  }
  if (action === "staff-add-save") {
    readInputs();
    await save();
    return true;
  }
  return false;
}

export function addStaffIsOpen() {
  return ui.open;
}

// The off/leave panel and this dialog live outside #app, so handle their button clicks here.
if (typeof document !== "undefined") document.addEventListener("click", (event) => {
  const button = event.target.closest && event.target.closest('[data-action="staff-add-open"], #staff-root [data-action]');
  if (!button) return;
  handleAddStaffAction(button.dataset.action, button);
});
