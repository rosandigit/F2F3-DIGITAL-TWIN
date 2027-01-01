// Login accounts for the staff rota page. Passwords are NOT stored here: only a salted SHA-256 hash
// of each password. The password list is kept in a private Google Sheet.
export const LOGIN_ACCOUNTS = [
  { name: "Manoranjani", role: "admin", person: null, salt: "d770e3e364b789b6", hash: "f68e6c686c6463fb06e59461da9f261aff53ce8ed3fe09b5b842f1d370d8ba04" },
  { name: "Chandra", role: "staff", person: "Chandra", salt: "9af368e2945b520a", hash: "b07c8f7fc52a78f2b96678d7f0e5e2e5848fba0cd2209d2283082e312f372611" },
  { name: "Jeyanthan", role: "staff", person: "Jeyanthan", salt: "c43e76f875ca605e", hash: "784a34b6da84c2ae1b761b347ded9819936a1e9ec1fa6f0d1b4a66732692203f" },
  { name: "Laxshan", role: "staff", person: "Laxshan", salt: "cac9be6c4682fa70", hash: "aa73a2bcd862172f22d35372c168c7b8ac37951cd4fda3ccc9ff65b0c520b20a" },
  { name: "Nanthini", role: "admin", person: "Nanthini", salt: "4f26869290390138", hash: "34281cab3f600ced3dcf68e7fb37c604a3332164d7eccb108824313d1775351d" },
  { name: "Nanthu", role: "staff", person: "Nanthu", salt: "8fa70e105f16f18d", hash: "ffacc2c7c22bf285d6511f5c4e5434f8c802f0041c08b5e758165c0875a44e4b" },
  { name: "Ram", role: "staff", person: "Ram", salt: "f96c62a57867f17f", hash: "c894a1039331c394e6a34e65affbb8a88b53b1a09da6a12e31e1d9269a7f7d9d" },
  { name: "Roger", role: "staff", person: "Roger", salt: "c514c6555124dfb7", hash: "63b6969d5b53379e71b4a5cc71275f2bd75b180e1a0126412905853ac745ea1b" },
  { name: "Sevanthi", role: "staff", person: "Sevanthi", salt: "4ff79fb24bb110c0", hash: "8b95d98e9f25d11de6266efec9c10370aa95dc0f8a0a6f0d25e4bbe7b4ea7b94" },
  { name: "Simran", role: "staff", person: "Simran", salt: "1d1660cadaecc816", hash: "4d53504d26879729035e9c1509bfdb65fbae6ba859ed588fdd34e57ab4fe68cc" },
  { name: "Suresh", role: "staff", person: "Suresh", salt: "4af5b3b87ee94c8d", hash: "64b90e06ad8da5bd2c198bd8c98f6d7dd91b2b1a961598c42b5045e1f9af20c7" },
  { name: "Tharsan", role: "staff", person: "Tharsan", salt: "3e5ffe220fd9dc3a", hash: "c15124cc92bb2bbffe4b5ed937946da31c2eed3cb823c0a9c90a532e03647783" },
  { name: "Tharsini", role: "admin", person: "Tharsini", salt: "cc0e0708ff9368cc", hash: "097416769d7b40c2cc37fa6d822f8b7ebb6e1efb61e9da684e8eddd06f45a761" },
  { name: "Thulasi", role: "staff", person: "Thulasi", salt: "14c90e4f86dd259c", hash: "b2c15e0420697ef614563325194464afcfe34a323e0737d1a46e61586065da1e" },
  { name: "Vasu", role: "staff", person: "Vasu", salt: "04bb1569c4b0f6de", hash: "c84e6171191e3a3b17104f541a8dc0893dbba8e61a432414cc233bfe2bae4b87" },
  { name: "Ravi", role: "staff", person: "Ravi", salt: "352de61ac92b08f5", hash: "332ba880a373d4622956979999ea1bf4ecd5d141cf9e8495c63c1dec0552e1e9" },
];

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function checkLogin(name, password) {
  const account = findAccount(name);
  if (!account) return null;
  const hash = await sha256Hex(account.salt + ":" + String(password || ""));
  return hash === account.hash ? { name: account.name, role: account.role, person: account.person } : null;
}

// Staff added from the page (admin "Add staff") are served by the Apps Script (action "staffList")
// as name + role + salt + salted hash only, never plain passwords. They are merged with the built-in
// list above, so no code push is needed for a new person to log in. Built-in accounts always win.
const EXTRA_KEY = "ledsone-rota-staff-extra";
const extraAccounts = [];

function cleanExtra(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = String(item && item.name || "").trim();
    const salt = String(item && item.salt || "").trim().toLowerCase();
    const hash = String(item && item.hash || "").trim().toLowerCase();
    if (!name || !/^[0-9a-f]{8,64}$/.test(salt) || !/^[0-9a-f]{64}$/.test(hash)) continue;
    if (LOGIN_ACCOUNTS.some((a) => a.name.toLowerCase() === name.toLowerCase())) continue;
    if (out.some((a) => a.name.toLowerCase() === name.toLowerCase())) continue;
    // Added staff are always Staff, never admins.
    out.push({ name, role: "staff", person: name, salt, hash, extra: true });
  }
  return out;
}

export function mergeExtraAccounts(list) {
  const clean = cleanExtra(list);
  extraAccounts.splice(0, extraAccounts.length, ...clean);
  try { localStorage.setItem(EXTRA_KEY, JSON.stringify(clean.map(({ name, salt, hash }) => ({ name, salt, hash })))); } catch { /* ignore */ }
  return extraAccounts.length;
}

export function loadCachedExtraAccounts() {
  try { mergeExtraAccountsKeepCache(JSON.parse(localStorage.getItem(EXTRA_KEY) || "[]")); } catch { /* ignore */ }
}

function mergeExtraAccountsKeepCache(list) {
  const clean = cleanExtra(list);
  extraAccounts.splice(0, extraAccounts.length, ...clean);
}

export function allAccounts() {
  return LOGIN_ACCOUNTS.concat(extraAccounts);
}

export function extraStaffNames() {
  return extraAccounts.map((a) => a.name);
}

export function findAccount(name) {
  return allAccounts().find((item) => item.name === name) || null;
}

// Admin password for this browser tab only (sessionStorage, never localStorage).
const ADMIN_PASS_KEY = "ledsone-rota-admin-session";

export function rememberAdminPassword(name, password) {
  try { sessionStorage.setItem(ADMIN_PASS_KEY, JSON.stringify({ name, password: String(password || "") })); } catch { /* ignore */ }
}

export function storedAdminPassword(name) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ADMIN_PASS_KEY) || "null");
    return saved && saved.name === name && saved.password ? String(saved.password) : "";
  } catch {
    return "";
  }
}

export function forgetAdminPassword() {
  try { sessionStorage.removeItem(ADMIN_PASS_KEY); } catch { /* ignore */ }
}

export function hasStoredAdminPassword(name) {
  return Boolean(storedAdminPassword(name));
}
