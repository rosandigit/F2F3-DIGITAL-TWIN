(() => {
  const CFG = window.LOADING_CONFIG || {};
  // Only a name saved with "Remember me" is kept between visits.
  const LS_WHO = "ukload_who_remembered_v2";
  const LS_NAMES = "ukload_names_v1";
  const LS_TICKS = "ukload_ticks_v1";
  const LS_SYNC = "ukload_sync_url_v1";

  const KIND_LABEL = {
    u3: "Unit 3 van",
    refill: "Shelf refill",
    euro: "Euro refill",
    uk: "UK pallet"
  };

  let DATA = null; // { containers, imgs }
  let cid = "";
  let view = "products"; // products | u3 | f2 | final
  let f2Type = "all"; // all | refill | euro | uk
  let palFilter = "ALL";
  let query = "";
  let who = "";
  let names = [];
  let ticks = {}; // key -> { who, at, ms }
  let syncUrl = "";
  let pollTimer = null;
  let polling = false;
  let lastSyncStr = "";

  const $ = (id) => document.getElementById(id);

  // Use browser storage when available; otherwise keep values in memory for this visit.
  const memoryStore = new Map();
  const failedWrites = new Set();
  let storageAvailable = true;
  try {
    window.localStorage.setItem("ukload_storage_test", "1");
    window.localStorage.removeItem("ukload_storage_test");
  } catch { storageAvailable = false; }

  function lsGet(k, def = "") {
    if (storageAvailable && !failedWrites.has(k)) {
      try { return window.localStorage.getItem(k) ?? def; }
      catch { storageAvailable = false; }
    }
    return memoryStore.has(k) ? memoryStore.get(k) : def;
  }
  function lsSet(k, v) {
    memoryStore.set(k, String(v));
    if (!storageAvailable) return;
    try { window.localStorage.setItem(k, String(v)); failedWrites.delete(k); }
    catch { failedWrites.add(k); /* keep the in-memory copy */ }
  }
  function lsDel(k) {
    memoryStore.delete(k);
    failedWrites.delete(k);
    try { window.localStorage.removeItem(k); } catch {}
  }

  function slNow() {
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Colombo", day: "2-digit", month: "short",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).format(new Date());
    } catch {
      return new Date().toTimeString().slice(0, 5);
    }
  }

  // Sheets may convert the time text into a date; the numeric timestamp is exact.
  function tickTime(info) {
    const ms = Number(info.ms);
    if (!ms) return info.at || "";
    const d = new Date(ms);
    if (isNaN(d.getTime())) return info.at || "";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Colombo", day: "2-digit", month: "short",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(d);
  }

  function cartonKey(cId, pId, ln, num) {
    return `${cId}|${pId}|${ln.s}|${ln.d}|${num}`;
  }

  function loadLocalState() {
    // Ignore and remove the name automatically saved by the first version.
    lsDel("ukload_who_v1");
    lsDel("ukload_pwd_v1");
    who = lsGet(LS_WHO, "");
    try {
      const saved = JSON.parse(lsGet(LS_NAMES, "[]"));
      const set = new Set([...(CFG.DEFAULT_NAMES || ["Mano", "Nanthu"]), ...(Array.isArray(saved) ? saved : [])]);
      names = [...set];
    } catch {
      names = [...(CFG.DEFAULT_NAMES || ["Mano", "Nanthu"])];
    }
    try {
      const savedT = JSON.parse(lsGet(LS_TICKS, "{}"));
      if (savedT && typeof savedT === "object") ticks = savedT;
    } catch { ticks = {}; }

    const qApi = new URLSearchParams(location.search).get("api") || "";
    if (qApi && qApi.startsWith("https://")) lsSet(LS_SYNC, qApi);
    syncUrl = (CFG.SYNC_URL || "").trim() || lsGet(LS_SYNC, "").trim();
  }

  function saveLocalTicks() {
    lsSet(LS_TICKS, JSON.stringify(ticks));
  }

  function setSyncBadge(state, text) {
    const b = $("syncBadge");
    b.className = "badge " + (state === "live" ? "live" : state === "err" ? "err" : "warn");
    b.textContent = text;
    $("syncBanner").classList.toggle("hidden", !!syncUrl);
  }

  async function pollRemote() {
    if (!syncUrl || polling) return;
    polling = true;
    const requested = cid;
    const pollStart = Date.now();
    try {
      const sep = syncUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${syncUrl}${sep}container=${encodeURIComponent(requested)}&_=${Date.now()}`, {
        method: "GET", cache: "no-store"
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || !data.ok) throw new Error(data && data.error || "Bad response");
      const before = productState();
      // Replace ticks for the requested container with authoritative remote state
      const cId = requested;
      const prefix = cId + "|";
      const aprefix = "ALLOC|" + cId + "|";
      const keepLocal = (k) => {
        const st = allocLocal.get(k);
        return !!st && (allocProtected(k) || pollStart <= (st.confirmedAt || 0));
      };
      for (const k of Object.keys(ticks)) {
        if (k.startsWith(prefix) || (k.startsWith(aprefix) && !keepLocal(k))) delete ticks[k];
      }
      for (const [k, v] of Object.entries(data.ticks || {})) {
        if (keepLocal(k)) continue;
        ticks[k] = v;
      }
      for (const [k, st] of allocLocal) {
        if (st.cId === cId && st.status === "saved" && !keepLocal(k)) allocLocal.delete(k);
      }
      saveLocalTicks();
      lastSyncStr = slNow().slice(-5);
      setSyncBadge("live", `Live ✓ ${lastSyncStr}`);
      if (view === "products" || !editingProduct()) {
        if (view !== "products" || before !== productState()) render();
        else updateAllocStatuses();
      }
    } catch (err) {
      setSyncBadge("err", "Sync error (retry)");
    } finally {
      polling = false;
    }
  }

  async function pushItems(items) {
    if (!syncUrl) return;
    try {
      setSyncBadge("live", "Saving...");
      const res = await fetch(syncUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ items })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || !data.ok) throw new Error(data && data.error || "Save failed");
      lastSyncStr = (data.at || slNow()).slice(-5);
      setSyncBadge("live", `Live ✓ ${lastSyncStr}`);
    } catch (err) {
      setSyncBadge("err", "Save failed (local kept)");
    }
  }

  function ensureWho() {
    if (who) return true;
    openNameModal();
    return false;
  }

  async function toggleCarton(pal, ln, num) {
    if (!ensureWho()) return;
    const k = cartonKey(cid, pal.id, ln, num);
    const nextOn = !ticks[k];
    const nowStr = slNow();
    const nowMs = Date.now();
    if (nextOn) ticks[k] = { who, at: nowStr, ms: nowMs };
    else delete ticks[k];
    saveLocalTicks();
    render();
    await pushItems([{
      key: k, container: cid, pallet: pal.id, sku: ln.s, dims: ln.d,
      carton: num, ticked: nextOn, who
    }]);
  }

  async function tickNext(pal, ln) {
    if (!ensureWho()) return;
    for (let n = 1; n <= ln.c; n++) {
      if (!ticks[cartonKey(cid, pal.id, ln, n)]) {
        await toggleCarton(pal, ln, n);
        return;
      }
    }
  }

  async function tickAll(pal, ln, on) {
    if (!ensureWho()) return;
    const nowStr = slNow();
    const nowMs = Date.now();
    const items = [];
    for (let n = 1; n <= ln.c; n++) {
      const k = cartonKey(cid, pal.id, ln, n);
      const cur = !!ticks[k];
      if (cur === on) continue;
      if (on) ticks[k] = { who, at: nowStr, ms: nowMs };
      else delete ticks[k];
      items.push({
        key: k, container: cid, pallet: pal.id, sku: ln.s, dims: ln.d,
        carton: n, ticked: on, who
      });
    }
    if (!items.length) return;
    saveLocalTicks();
    render();
    await pushItems(items);
  }

  function getContainer() {
    return DATA.containers.find((c) => c.id === cid) || DATA.containers[0];
  }

  function lineTickedCount(pal, ln) {
    let n = 0;
    for (let i = 1; i <= ln.c; i++) {
      if (ticks[cartonKey(cid, pal.id, ln, i)]) n++;
    }
    return n;
  }

  function palletTickedCount(pal) {
    return pal.lines.reduce((a, ln) => a + lineTickedCount(pal, ln), 0);
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[m]);
  }

  // ---------- Products view: per-product allocation (Unit 3 -> F2F3 shelf -> F2F3 pallet) ----------
  // Saved in the same Ticks sheet through the existing script, as one row per product:
  //   Key "ALLOC|<container>|<sku>", Ticked TRUE, Who "A1~<unit3 boxes>~<shelf target>~<name>".
  // Resetting to the plan writes Ticked FALSE, so the row stops being returned.
  let prodFilter = "all"; // all | u3 | bal

  function allocKey(cId, sku) { return `ALLOC|${cId}|${sku}`; }
  function isAllocKey(k) { return k.startsWith("ALLOC|"); }

  function parseAlloc(v) {
    if (!v) return null;
    const parts = String(v.who || "").split("~");
    if ((parts[0] !== "A1" && parts[0] !== "A2") || parts.length < 4) return null;
    const u = parseInt(parts[1], 10);
    const auto = parts[0] === "A2" && parts[2] === "auto";
    const s = auto ? null : parseInt(parts[2], 10);
    if (isNaN(u) || (!auto && isNaN(s))) return null;
    return { u, s, auto, legacy: parts[0] === "A1", by: parts.slice(3).join("~"), at: tickTime(v), ms: Number(v.ms) || 0 };
  }

  function clampInt(n, lo, hi) {
    n = Math.round(Number(n));
    if (isNaN(n)) n = lo;
    return Math.max(lo, Math.min(hi, n));
  }

  function productAlloc(cId, p) {
    const saved = parseAlloc(ticks[allocKey(cId, p.s)]);
    const u = clampInt(saved ? saved.u : p.u3, 0, p.tot);
    const bal = p.tot - u;
    let shelf, target, explicit = false;
    if (!saved) {
      // Untouched products and "Reset to plan" show the original plan.
      target = p.sh;
      shelf = Math.min(target, bal);
    } else {
      // Older edits saved the plan's shelf count automatically; treat those as automatic too.
      const auto = saved.auto || (saved.legacy && saved.s === p.sh);
      if (auto) {
        shelf = bal;
      } else {
        explicit = true;
        shelf = clampInt(saved.s, 0, bal);
      }
      target = shelf;
    }
    return { u, target, bal, shelf, pal: bal - shelf, saved, explicit, full: u >= p.tot };
  }

  // Split pallet boxes over the plan's pallets: plan order and plan counts first,
  // anything extra goes on the last planned pallet.
  function palletSplit(p, n) {
    const out = [];
    if (n <= 0) return out;
    let left = n;
    for (const [id, kind, cnt] of p.pals) {
      if (left <= 0) break;
      const take = Math.min(cnt, left);
      out.push({ id, kind, n: take });
      left -= take;
    }
    if (left > 0) {
      if (out.length) out[out.length - 1].n += left;
      else out.push({ id: "", kind: "", n: left });
    }
    return out;
  }

  const PAL_KIND = { uk: "UK pallet", euro: "Euro refill" };

  function palletLocText(p) {
    if (p.bulk) return `Bulk loc: <b>${esc(p.bulk)}</b>`;
    if (p.loc.length) return `F2F3 loc: <b>${esc(p.loc.join(" / "))}</b>`;
    return `<b>No F2F3 location</b>`;
  }

  function sizeText(p) {
    return p.sizes.map((z) => {
      const kg = z.kg && z.kg.length ? z.kg.map((w) => `${w} kg`).join(" / ") : "— kg";
      const multi = p.sizes.length > 1 ? ` (${z.c} box)` : "";
      return `${esc(z.d.replace(/x/g, "×"))} cm · ${esc(kg)}${multi}`;
    }).join("<br>");
  }

  function stepper(kind, val, label) {
    return `<div class="stepper" role="group" aria-label="${label}">
      <button type="button" class="step-btn" data-act="${kind}-" aria-label="${label} minus">−</button>
      <input type="number" inputmode="numeric" pattern="[0-9]*" class="step-in" data-in="${kind}" value="${val}" min="0" aria-label="${label}">
      <button type="button" class="step-btn" data-act="${kind}+" aria-label="${label} plus">+</button>
    </div>`;
  }

  function productCard(c, p) {
    const a = productAlloc(c.id, p);
    const img = DATA.imgs[p.s] || "";
    const card = document.createElement("article");
    card.className = "pcard" + (a.full ? " full" : "");
    card.dataset.sku = p.s;

    const chips = [`<span class="chip chip-u3">Unit 3 · ${a.u}</span>`];
    if (!a.full) {
      if (a.shelf > 0) chips.push(`<span class="chip chip-sh">Refill · ${a.shelf}</span>`);
      if (a.pal > 0) chips.push(`<span class="chip chip-pl">Pallet · ${a.pal}</span>`);
    }

    let flow = "";
    if (a.full) {
      flow = `<div class="full-ok">Full to Unit 3 ✓ OK</div>`;
    } else {
      const shelfLoc = p.loc.length ? `<b>${esc(p.loc.join(" / "))}</b>` : `<b>No shelf location</b>`;
      const split = palletSplit(p, a.pal);
      let palHtml;
      if (a.pal <= 0) {
        palHtml = `<div class="prow-none">Nothing left for pallet</div>`;
      } else {
        palHtml = split.map((x) => x.id
          ? `<div class="pal-line"><b>${esc(x.id)}</b> <span class="pill-type pill-${x.kind}">${PAL_KIND[x.kind] || esc(x.kind)}</span> · <b>${x.n}</b> box${x.n === 1 ? "" : "es"}<br><span class="ploc">${palletLocText(p)}</span></div>`
          : `<div class="pal-line"><b>${x.n}</b> box${x.n === 1 ? "" : "es"} · no pallet in plan<br><span class="ploc">${palletLocText(p)}</span></div>`
        ).join("");
      }
      flow = `
        <div class="prow prow-sh">
          <div class="prow-head"><span class="chip chip-sh">2 · Refill (F2F3 shelf)</span><span class="ploc">Shelf: ${shelfLoc}</span></div>
          ${stepper("sh", a.shelf, "Boxes to refill")}
        </div>
        <div class="prow prow-pl">
          <div class="prow-head"><span class="chip chip-pl">3 · F2F3 pallet · ${a.pal}</span></div>
          ${palHtml}
        </div>`;
    }

    const by = a.saved
      ? `<div class="set-by">Set by <b>${esc(a.saved.by)}</b> · ${esc(a.saved.at)}</div>`
      : `<div class="set-by plan">Plan default</div>`;
    const changed = !!a.saved;

    card.innerHTML = `
      <div class="pcard-top">
        ${img ? `<img class="pthumb" src="${img}" alt="${esc(p.s)}" loading="lazy">` : `<div class="pthumb"></div>`}
        <div class="pinfo">
          <div class="sku">${esc(p.s)}</div>
          <div class="desc">${esc(p.n)}</div>
          <div class="pspecs"><b>${p.tot}</b> boxes · ${sizeText(p)}</div>
        </div>
      </div>
      <div class="chips">${chips.join("")}</div>
      <div class="prow prow-u3">
        <div class="prow-head"><span class="chip chip-u3">1 · Unit 3 van</span>${p.u3p.length ? `<span class="ploc">${esc(p.u3p.join(", "))}</span>` : ""}</div>
        <div class="stepper-row">
          ${stepper("u3", a.u, "Boxes to Unit 3")}
          <button type="button" class="all-btn" data-act="all">All</button>
        </div>
      </div>
      ${flow}
      <div class="pcard-foot">${by}<span class="save-holder">${allocStatusHtml(allocKey(c.id, p.s))}</span>${changed ? `<button type="button" class="reset-btn" data-act="reset">Reset to plan</button>` : ""}</div>`;

    const imgEl = card.querySelector("img.pthumb");
    if (imgEl) imgEl.addEventListener("click", () => { $("zoomImg").src = img; $("zoomModal").classList.remove("hidden"); });
    return card;
  }

  function renderProducts(c, root) {
    const prods = c.products || [];
    const q = query.trim().toLowerCase();
    const list = prods.filter((p) => {
      const a = productAlloc(c.id, p);
      // Keep a card in place while the user is changing it.
      const holding = allocProtected(allocKey(c.id, p.s));
      if (!holding && prodFilter === "u3" && a.u <= 0) return false;
      if (!holding && prodFilter === "bal" && a.bal <= 0) return false;
      if (!q) return true;
      return p.s.toLowerCase().includes(q) || p.n.toLowerCase().includes(q) ||
        p.loc.some((l) => l.toLowerCase().includes(q)) || (p.bulk || "").toLowerCase().includes(q) ||
        p.pals.some((x) => x[0].toLowerCase().includes(q)) || p.u3p.some((x) => x.toLowerCase().includes(q));
    });
    if (!list.length) {
      root.innerHTML = `<div class="stat-card">No matching products.</div>`;
      return;
    }
    let wrap = root.querySelector(":scope > .plist");
    if (!wrap) {
      root.innerHTML = "";
      wrap = document.createElement("div");
      wrap.className = "plist";
      root.appendChild(wrap);
    }
    const existing = new Map([...wrap.children].map((el) => [el.dataset.sku, el]));
    const wanted = new Set(list.map((p) => p.s));
    for (const [sku, el] of existing) {
      if (!wanted.has(sku)) el.remove();
    }
    let index = 0;
    for (const p of list) {
      const k = allocKey(c.id, p.s);
      const sig = JSON.stringify([c.id, ticks[k] ? ticks[k].who : "", ticks[k] ? ticks[k].ms : 0]);
      let card = existing.get(p.s);
      if (!card || card.dataset.sig !== sig) {
        // Ignore timestamp-only changes from server confirmation when the value is the same.
        const valueSig = JSON.stringify([c.id, ticks[k] ? ticks[k].who : ""]);
        if (card && card.dataset.valueSig === valueSig && document.activeElement && card.contains(document.activeElement) && document.activeElement.classList.contains("step-in")) {
          card.dataset.sig = sig;
        } else {
          const fresh = productCard(c, p);
          fresh.dataset.sig = sig;
          fresh.dataset.valueSig = valueSig;
          if (card && document.activeElement && card.contains(document.activeElement) && document.activeElement.classList.contains("step-in")) {
            card = patchFocusedCard(card, fresh);
          } else if (card) {
            card.replaceWith(fresh);
            card = fresh;
          } else {
            card = fresh;
          }
        }
      }
      const at = wrap.children[index];
      if (at !== card) wrap.insertBefore(card, at || null);
      index++;
    }
    updateAllocStatuses();
  }

  // Update a card without removing the input the user is typing in.
  function patchFocusedCard(card, fresh) {
    const active = document.activeElement;
    const sel = active.dataset.in === "u3" ? ".prow-u3" : ".prow-sh";
    const keep = card.querySelector(sel);
    const target = fresh.querySelector(sel);
    if (!keep || !target) {
      card.replaceWith(fresh);
      return fresh;
    }
    while (keep.previousSibling) keep.previousSibling.remove();
    while (keep.nextSibling) keep.nextSibling.remove();
    const nodes = [...fresh.childNodes];
    const idx = nodes.indexOf(target);
    for (let i = 0; i < idx; i++) card.insertBefore(nodes[i], keep);
    for (let i = idx + 1; i < nodes.length; i++) card.appendChild(nodes[i]);
    keep.querySelector(".prow-head").replaceWith(target.querySelector(".prow-head"));
    card.className = fresh.className;
    card.dataset.sig = fresh.dataset.sig;
    card.dataset.valueSig = fresh.dataset.valueSig;
    return card;
  }

  function productState() {
    const a = [];
    const prefix = "ALLOC|" + cid + "|";
    for (const k of Object.keys(ticks)) {
      if (k.startsWith(prefix)) a.push([k, ticks[k].who, ticks[k].ms]);
    }
    return JSON.stringify(a);
  }

  function renderProductSummary(c) {
    let u = 0, sh = 0, pl = 0, tot = 0, full = 0;
    for (const p of c.products || []) {
      const a = productAlloc(c.id, p);
      tot += p.tot; u += a.u; sh += a.shelf; pl += a.pal;
      if (a.full) full++;
    }
    $("summaryBar").innerHTML = `
      <div class="tot-strip">
        <div class="tot tot-all"><span>Total</span><b>${tot}</b></div>
        <div class="tot tot-u3"><span>Unit 3</span><b>${u}</b></div>
        <div class="tot tot-sh"><span>Refill</span><b>${sh}</b></div>
        <div class="tot tot-pl"><span>Pallet</span><b>${pl}</b></div>
      </div>
      <div class="tot-note">${(c.products || []).length} products · ${full} full to Unit 3 · boxes</div>`;
  }

  const LS_ALLOC_PENDING = "ukload_alloc_pending_v2";
  const ALLOC_HOLD_MS = 30000;
  const allocLocal = new Map();
  let allocRev = 0;
  let allocWorker = false;
  let allocWorkerTimer = null;

  function allocProtected(k) {
    const s = allocLocal.get(k);
    return !!s && (s.status !== "saved" || Date.now() - s.editedAt < ALLOC_HOLD_MS);
  }

  function persistPendingAlloc() {
    const out = {};
    for (const [k, s] of allocLocal) {
      if (s.status !== "saved") out[k] = { entry: s.entry, sku: s.sku, cId: s.cId, editedAt: s.editedAt };
    }
    lsSet(LS_ALLOC_PENDING, JSON.stringify(out));
  }

  function restorePendingAlloc() {
    try {
      const saved = JSON.parse(lsGet(LS_ALLOC_PENDING, "{}"));
      for (const [k, v] of Object.entries(saved || {})) {
        if (!v || !v.entry || !isAllocKey(k)) continue;
        allocLocal.set(k, { ...v, rev: ++allocRev, status: "saving", due: Date.now() + 300 });
        if (v.entry.off) delete ticks[k]; else ticks[k] = v.entry;
      }
    } catch {}
    queueAllocSave();
  }

  function allocStatusHtml(k) {
    const s = allocLocal.get(k);
    if (s && s.status === "error") {
      return `<button type="button" class="save-status save-error" data-act="retry">Not saved – retry</button>`;
    }
    if (s && s.status === "saving") return `<span class="save-status save-saving" role="status">Saving…</span>`;
    if (s && s.status === "saved") return `<span class="save-status save-ok" role="status">Saved ✓</span>`;
    if (parseAlloc(ticks[k])) return `<span class="save-status save-ok">Saved ✓</span>`;
    return "";
  }

  function updateAllocStatuses() {
    for (const card of document.querySelectorAll(".pcard")) {
      const holder = card.querySelector(".save-holder");
      if (!holder) continue;
      const html = allocStatusHtml(allocKey(cid, card.dataset.sku));
      if (holder.innerHTML !== html) holder.innerHTML = html;
    }
  }

  function setAlloc(p, u, target, reset, cId = cid) {
    if (!ensureWho()) { render(); return; }
    const k = allocKey(cId, p.s);
    u = clampInt(u, 0, p.tot);
    const encoded = target === null ? "auto" : String(clampInt(target, 0, p.tot - u));
    const now = Date.now();
    const entry = reset
      ? { who: who, at: "", ms: now, off: true }
      : { who: `A2~${u}~${encoded}~${who}`, at: slNow(), ms: now };
    if (reset) delete ticks[k]; else ticks[k] = entry;
    allocLocal.set(k, {
      entry, sku: p.s, cId, rev: ++allocRev, editedAt: now,
      status: "saving", due: now + 700, confirmedAt: 0
    });
    saveLocalTicks();
    persistPendingAlloc();
    render();
    queueAllocSave();
  }

  function queueAllocSave() {
    clearTimeout(allocWorkerTimer);
    allocWorkerTimer = null;
    if (allocWorker) return;
    let soon = Infinity;
    for (const s of allocLocal.values()) {
      if (s.status !== "saved") soon = Math.min(soon, s.due);
    }
    if (soon !== Infinity) {
      allocWorkerTimer = setTimeout(runAllocSave, Math.max(0, soon - Date.now()));
    }
  }

  async function allocFetch(url, options = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetch(url, { ...options, signal: ctl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || !data.ok) throw new Error("Server did not confirm the save");
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function allocMatches(entry, remote) {
    if (entry.off) return !remote;
    return !!remote && String(remote.who) === String(entry.who);
  }

  // One write at a time, so an older save can never overwrite a newer edit.
  async function runAllocSave() {
    allocWorkerTimer = null;
    if (allocWorker) return;
    const now = Date.now();
    const batch = [];
    for (const [k, s] of allocLocal) {
      if (s.status !== "saved" && s.due <= now) {
        batch.push({ k, s, rev: s.rev, entry: s.entry });
      }
    }
    if (!batch.length) { queueAllocSave(); return; }
    allocWorker = true;
    try {
      if (!syncUrl) throw new Error("Shared sync not connected");
      setSyncBadge("live", "Saving...");
      await allocFetch(syncUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ items: batch.map(({ k, s, entry }) => ({
          key: k, container: s.cId, pallet: "PRODUCT", sku: s.sku, dims: "", carton: 0,
          ticked: !entry.off, who: entry.who
        })) })
      });
      const sep = syncUrl.includes("?") ? "&" : "?";
      const check = await allocFetch(`${syncUrl}${sep}_=${Date.now()}`, { cache: "no-store" });
      const remote = check.ticks || {};
      let failed = false;
      for (const b of batch) {
        const s = allocLocal.get(b.k);
        if (s !== b.s || s.rev !== b.rev) continue; // a newer edit is waiting
        if (allocMatches(b.entry, remote[b.k])) {
          s.status = "saved";
          s.confirmedAt = Date.now();
          if (!b.entry.off) ticks[b.k] = remote[b.k];
        } else {
          failed = true;
          s.status = "error";
          s.due = Date.now() + 10000;
        }
      }
      lastSyncStr = slNow().slice(-5);
      if (failed) setSyncBadge("err", "Not saved – retry");
      else setSyncBadge("live", `Live ✓ ${lastSyncStr}`);
    } catch (err) {
      for (const b of batch) {
        const s = allocLocal.get(b.k);
        if (s === b.s && s.rev === b.rev) {
          s.status = "error";
          s.due = Date.now() + 10000;
        }
      }
      setSyncBadge("err", "Not saved – retry");
    } finally {
      allocWorker = false;
      saveLocalTicks();
      persistPendingAlloc();
      updateAllocStatuses();
      queueAllocSave();
    }
  }

  function changeUnit(p, value) {
    const a = productAlloc(cid, p);
    const u = clampInt(value, 0, p.tot);
    if (u === a.u) return;
    // All remaining boxes go to Refill unless the user explicitly chose a Refill count.
    const target = a.explicit ? Math.min(a.shelf, p.tot - u) : null;
    setAlloc(p, u, target, false);
  }

  function changeRefill(p, value) {
    const a = productAlloc(cid, p);
    const n = clampInt(value, 0, a.bal);
    if (n === a.shelf && a.saved) return;
    setAlloc(p, a.u, n, false);
  }

  function onProductAction(e) {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const card = btn.closest(".pcard");
    const c = getContainer();
    const p = (c.products || []).find((x) => x.s === card.dataset.sku);
    if (!p) return;
    const a = productAlloc(c.id, p);
    const act = btn.dataset.act;
    if (act === "u3+") changeUnit(p, a.u + 1);
    else if (act === "u3-") changeUnit(p, a.u - 1);
    else if (act === "all") changeUnit(p, p.tot);
    else if (act === "sh+") changeRefill(p, a.shelf + 1);
    else if (act === "sh-") changeRefill(p, a.shelf - 1);
    else if (act === "reset") setAlloc(p, p.u3, null, true);
    else if (act === "retry") {
      const s = allocLocal.get(allocKey(c.id, p.s));
      if (s && s.status !== "saved") {
        s.status = "saving";
        s.due = Date.now();
        updateAllocStatuses();
        queueAllocSave();
      }
    }
  }

  function onProductInput(e) {
    const inp = e.target.closest("input[data-in]");
    if (!inp || !inp.isConnected) return;
    const card = inp.closest(".pcard");
    const c = getContainer();
    const p = (c.products || []).find((x) => x.s === card.dataset.sku);
    if (!p) return;
    const raw = String(inp.value).trim();
    const n = Number(raw);
    if (raw !== "" && Number.isFinite(n)) {
      const field = inp.dataset.in;
      if (e.type === "input") {
        // Let the user type multiple digits; out-of-range values are clamped when finished.
        const a = productAlloc(c.id, p);
        const max = field === "u3" ? p.tot : a.bal;
        if (n < 0 || n > max) return;
      }
      if (inp.dataset.in === "u3") changeUnit(p, n);
      else changeRefill(p, n);
    }
    if (e.type === "change" && inp.isConnected) {
      const a = productAlloc(c.id, p);
      inp.value = String(inp.dataset.in === "u3" ? a.u : a.shelf);
    }
  }


  function editingProduct() {
    const el = document.activeElement;
    return view === "products" && el && el.classList && el.classList.contains("step-in");
  }

  function placeControls() {
    const controls = document.querySelector(".controls");
    const bar = $("summaryBar");
    if (view === "products") {
      if (controls.nextElementSibling !== bar) bar.parentNode.insertBefore(controls, bar);
      controls.classList.add("stuck");
    } else {
      if (bar.nextElementSibling !== controls) bar.parentNode.insertBefore(controls, bar.nextElementSibling);
      controls.classList.remove("stuck");
    }
    controls.style.top = $("topbar").offsetHeight + "px";
  }

  function renderSummary(c) {
    const u3 = c.pallets.filter((p) => p.kind === "u3");
    const f2 = c.pallets.filter((p) => p.kind !== "u3");
    const stat = (ps) => {
      const tot = ps.reduce((a, p) => a + p.boxes, 0);
      const t = ps.reduce((a, p) => a + palletTickedCount(p), 0);
      const done = ps.filter((p) => palletTickedCount(p) === p.boxes).length;
      return { tot, t, done, count: ps.length };
    };
    const su = stat(u3), sf = stat(f2);
    const rf = stat(f2.filter((p) => p.kind === "refill"));
    const eu = stat(f2.filter((p) => p.kind === "euro"));
    const uk = stat(f2.filter((p) => p.kind === "uk"));

    $("summaryBar").innerHTML = `
      <div class="stat-card">
        <div class="lbl">Unit 3 Van</div>
        <div class="val">${su.t} / ${su.tot} ctn</div>
        <div class="sub">${su.done} / ${su.count} pallets complete</div>
      </div>
      <div class="stat-card">
        <div class="lbl">F2F3 All Pallets</div>
        <div class="val">${sf.t} / ${sf.tot} ctn</div>
        <div class="sub">${sf.done} / ${sf.count} pallets complete</div>
      </div>
      <div class="stat-card">
        <div class="lbl">F2F3 Breakdown</div>
        <div class="val" style="font-size:14px;line-height:1.4">
          Refill ${rf.t}/${rf.tot} · Euro ${eu.t}/${eu.tot} · UK ${uk.t}/${uk.tot}
        </div>
        <div class="sub">${rf.count} Refill · ${eu.count} Euro · ${uk.count} UK pallets</div>
      </div>
    `;
  }

  function renderControls(c) {
    $("f2Seg").classList.toggle("hidden", view !== "f2");
    $("prodSeg").classList.toggle("hidden", view !== "products");
    $("palletSel").classList.toggle("hidden", view === "products");
    $("searchInput").placeholder = view === "products" ? "Search SKU, product, location, pallet..." : "Search SKU, product, location, pallet, supplier...";
    for (const btn of $("prodSeg").querySelectorAll("button")) {
      btn.classList.toggle("active", btn.dataset.p === prodFilter);
    }
    $("filterRow").classList.toggle("hidden", view === "final");

    for (const btn of $("viewSeg").querySelectorAll("button")) {
      btn.classList.toggle("active", btn.dataset.v === view);
    }
    for (const btn of $("f2Seg").querySelectorAll("button")) {
      btn.classList.toggle("active", btn.dataset.t === f2Type);
    }

    const pool = view === "u3"
      ? c.pallets.filter((p) => p.kind === "u3")
      : view === "f2"
        ? c.pallets.filter((p) => p.kind !== "u3" && (f2Type === "all" || p.kind === f2Type))
        : [];

    if (palFilter !== "ALL" && !pool.some((p) => p.id === palFilter)) palFilter = "ALL";
    const sel = $("palletSel");
    sel.innerHTML = `<option value="ALL">All pallets (${pool.length})</option>` +
      pool.map((p) => {
        const d = palletTickedCount(p);
        return `<option value="${esc(p.id)}"${p.id === palFilter ? " selected" : ""}>${esc(p.id)} · ${KIND_LABEL[p.kind]} · ${d}/${p.boxes} ticked</option>`;
      }).join("");
  }

  function render() {
    if (!DATA) return;
    const c = getContainer();
    $("whoBtn").textContent = who ? `${who} · Switch name` : "Choose your name";
    if (view === "products") renderProductSummary(c);
    else renderSummary(c);
    renderControls(c);
    placeControls();

    const root = $("content");
    if (view === "products") {
      renderProducts(c, root);
      return;
    }
    root.innerHTML = "";

    if (view === "final") {
      renderFinal(c, root);
      return;
    }

    const pool = view === "u3"
      ? c.pallets.filter((p) => p.kind === "u3")
      : c.pallets.filter((p) => p.kind !== "u3" && (f2Type === "all" || p.kind === f2Type));

    const q = query.trim().toLowerCase();
    const shown = pool
      .filter((p) => palFilter === "ALL" || p.id === palFilter)
      .map((p) => ({
        pal: p,
        lines: !q ? p.lines : p.lines.filter((ln) =>
          ln.s.toLowerCase().includes(q) ||
          ln.n.toLowerCase().includes(q) ||
          ln.loc.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q) ||
          p.sup.toLowerCase().includes(q)
        )
      }))
      .filter((g) => g.lines.length > 0);

    if (!shown.length) {
      root.innerHTML = `<div class="stat-card">No matching items for "${esc(query)}".</div>`;
      return;
    }

    for (const { pal, lines } of shown) {
      const done = palletTickedCount(pal);
      const isDone = done === pal.boxes;
      const sec = document.createElement("section");
      sec.className = "pallet";

      const head = document.createElement("div");
      head.className = "pallet-head";
      head.innerHTML = `
        <div>
          <div class="pallet-title">
            <span>${esc(pal.id)}</span>
            <span class="pill-type pill-${pal.kind}">${KIND_LABEL[pal.kind]}</span>
            <span style="font-weight:600;color:var(--muted);font-size:13px">${esc(pal.sup)}</span>
          </div>
          <div class="pallet-meta">
            <b>${done} / ${pal.boxes}</b> cartons ticked · ${pal.pcs.toLocaleString()} pcs ·
            Final height <b>${pal.h.toFixed(2)} m</b> incl. pallet · ${pal.kg.toFixed(1)} kg · ${esc(pal.size)} mm ·
            Layers: ${esc(pal.lays)} cm
          </div>
        </div>
        <span class="badge ${isDone ? "live" : ""}">${isDone ? "Complete ✓" : `${pal.boxes - done} left`}</span>
      `;
      sec.appendChild(head);

      const grid = document.createElement("div");
      grid.className = "cards";

      for (const ln of lines) {
        const k = lineTickedCount(pal, ln);
        const allDone = k === ln.c;
        const card = document.createElement("div");
        card.className = "card" + (allDone ? " done" : "");

        const locLabel = pal.kind === "u3" ? "Unit 3 loc" : pal.kind === "refill" ? "Refill loc" : "F2F3 loc";
        const imgSrc = DATA.imgs[ln.s] || "";

        const top = document.createElement("div");
        top.className = "card-top";
        top.innerHTML = `
          ${imgSrc ? `<img class="thumb" src="${imgSrc}" alt="${esc(ln.s)}">` : ""}
          <div style="flex:1;min-width:0">
            <div class="sku-row">
              <span class="sku">${esc(ln.s)}</span>
              <span class="badge ${allDone ? "live" : ""}">${k}/${ln.c} ctn</span>
            </div>
            <div class="desc">${esc(ln.n)}</div>
            <div class="specs">
              <b>${ln.c} ctn</b> · ${ln.q.toLocaleString()} pcs · ${esc(ln.d)} cm · ${esc(ln.l)}<br>
              ${locLabel}: <b>${esc(ln.loc || "—")}</b>
            </div>
            ${ln.note ? `<div class="note-warn">${esc(ln.note)}</div>` : ""}
          </div>
        `;
        const imgEl = top.querySelector("img");
        if (imgEl) {
          imgEl.addEventListener("click", () => {
            $("zoomImg").src = imgSrc;
            $("zoomModal").classList.remove("hidden");
          });
        }
        card.appendChild(top);

        // Per-carton tick buttons
        const bgrid = document.createElement("div");
        bgrid.className = "box-grid";
        const logParts = [];
        for (let n = 1; n <= ln.c; n++) {
          const info = ticks[cartonKey(cid, pal.id, ln, n)];
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cbtn" + (info ? " on" : "");
          btn.textContent = info ? `✓ ${n}` : String(n);
          if (info) {
            btn.title = `${info.who} · ${tickTime(info)}`;
            logParts.push(`#${n} ${info.who} (${tickTime(info)})`);
          }
          btn.addEventListener("click", () => toggleCarton(pal, ln, n));
          bgrid.appendChild(btn);
        }
        card.appendChild(bgrid);

        if (logParts.length) {
          const log = document.createElement("div");
          log.className = "who-log";
          log.textContent = "Ticked: " + logParts.slice(0, 6).join(" · ") + (logParts.length > 6 ? ` (+${logParts.length - 6} more)` : "");
          card.appendChild(log);
        }

        const acts = document.createElement("div");
        acts.className = "card-actions";
        if (!allDone) {
          const nextBtn = document.createElement("button");
          nextBtn.type = "button";
          nextBtn.className = "btn small primary";
          nextBtn.textContent = "Tick next";
          nextBtn.addEventListener("click", () => tickNext(pal, ln));
          acts.appendChild(nextBtn);
        }
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.className = "btn small";
        allBtn.textContent = allDone ? "Untick all" : "Tick all";
        allBtn.addEventListener("click", () => tickAll(pal, ln, !allDone));
        acts.appendChild(allBtn);
        card.appendChild(acts);

        grid.appendChild(card);
      }

      sec.appendChild(grid);
      root.appendChild(sec);
    }
  }

  function renderFinal(c, root) {
    const box = document.createElement("div");
    box.className = "pallet";
    box.innerHTML = `
      <div class="pallet-head">
        <div class="pallet-title">Final Summary — ${esc(c.label)}</div>
        <div class="pallet-meta">${c.pallets.length} pallets total</div>
      </div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Pallet</th><th>Type</th><th>Supplier(s)</th>
              <th class="num">Boxes</th><th class="num">Pieces</th>
              <th class="num">Final Height</th><th class="num">Weight</th><th class="num">Ticked</th>
            </tr>
          </thead>
          <tbody>
            ${c.pallets.map((p) => {
              const d = palletTickedCount(p);
              return `<tr>
                <td><b>${esc(p.id)}</b></td>
                <td><span class="pill-type pill-${p.kind}">${KIND_LABEL[p.kind]}</span></td>
                <td>${esc(p.sup)}</td>
                <td class="num">${p.boxes}</td>
                <td class="num">${p.pcs.toLocaleString()}</td>
                <td class="num">${p.h.toFixed(2)} m</td>
                <td class="num">${p.kg.toFixed(1)} kg</td>
                <td class="num" style="font-weight:700;color:${d === p.boxes ? "var(--green)" : "inherit"}">${d} / ${p.boxes}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
    root.appendChild(box);

    for (const p of c.pallets) {
      const d = palletTickedCount(p);
      const det = document.createElement("details");
      det.className = "fin-pal";
      det.innerHTML = `
        <summary>${esc(p.id)} — ${KIND_LABEL[p.kind]} (${d}/${p.boxes} ticked · ${p.h.toFixed(2)} m · ${esc(p.sup)})</summary>
        <div class="tbl-wrap">
          <table>
            <thead>
              <tr><th>SKU</th><th class="num">Ctn</th><th class="num">Pcs</th><th>Box (cm)</th><th>Layers</th><th>Location</th><th class="num">Ticked</th><th>Who</th></tr>
            </thead>
            <tbody>
              ${p.lines.map((ln) => {
                const k = lineTickedCount(p, ln);
                const whos = new Set();
                for (let n = 1; n <= ln.c; n++) {
                  const t = ticks[cartonKey(cid, p.id, ln, n)];
                  if (t && t.who) whos.add(t.who);
                }
                return `<tr>
                  <td><b>${esc(ln.s)}</b></td>
                  <td class="num">${ln.c}</td>
                  <td class="num">${ln.q.toLocaleString()}</td>
                  <td>${esc(ln.d)}</td>
                  <td>${esc(ln.l)}</td>
                  <td>${esc(ln.loc || "—")}</td>
                  <td class="num" style="font-weight:700;color:${k === ln.c ? "var(--green)" : "inherit"}">${k} / ${ln.c}</td>
                  <td>${esc([...whos].join(", ") || "—")}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      `;
      root.appendChild(det);
    }
  }

  function chooseName(nm) {
    who = nm;
    if ($("rememberName").checked) lsSet(LS_WHO, who);
    else lsDel(LS_WHO);
    $("customName").value = "";
    $("nameModal").classList.add("hidden");
    if (!DATA) $("loadScreen").classList.remove("hidden");
    render();
  }

  function openNameModal() {
    const wrap = $("namePills");
    wrap.innerHTML = "";
    for (const nm of names) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "name-pill" + (nm === who ? " active" : "");
      b.textContent = nm;
      b.addEventListener("click", () => chooseName(nm));
      wrap.appendChild(b);
    }
    $("rememberName").checked = !!lsGet(LS_WHO, "");
    $("addNameForm").classList.add("hidden");
    $("showAddNameBtn").classList.remove("hidden");
    $("closeNameBtn").classList.toggle("hidden", !who);
    $("nameModal").classList.remove("hidden");
    $("nameModal").scrollTop = 0;
  }

  function startApp(payload) {
    DATA = payload;
    const chosen = who;
    loadLocalState();
    if (chosen) who = chosen;
    cid = DATA.containers[0].id;

    const sel = $("containerSel");
    sel.innerHTML = DATA.containers.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
    sel.value = cid;

    $("sheetLinkModal").href = CFG.SHEET_URL || "#";
    $("sheetLinkBanner").href = CFG.SHEET_URL || "#";

    $("loadScreen").classList.add("hidden");
    $("app").classList.remove("hidden");

    restorePendingAlloc();
    if (syncUrl) {
      setSyncBadge("live", "Connecting...");
      pollRemote();
    } else {
      setSyncBadge("warn", "Local only");
    }

    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(pollRemote, CFG.POLL_MS || 15000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pollRemote(); });

    // Show the picker before drawing the pallets so it is always presented.
    if (!who) openNameModal();
    render();
  }

  async function loadData() {
    try {
      const res = await fetch("./data.json?v=20261230-1146", { cache: "no-cache" });
      if (!res.ok) throw new Error("Could not load pallet data (HTTP " + res.status + ")");
      const payload = await res.json();
      startApp(payload);
    } catch (e) {
      console.error(e);
      $("loadMsg").textContent = "The pallet data could not load. Check your connection and try again.";
      $("retryLoadBtn").classList.remove("hidden");
      $("loadScreen").classList.remove("hidden");
    }
  }

  // GitHub Pages can cache index.html; check for a newer version without using that cache.
  const PAGE_VERSION = "20261230-1146";
  let checkingVersion = false;
  async function checkVersion() {
    if (checkingVersion) return;
    checkingVersion = true;
    try {
      const res = await fetch("./version.json?_=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const info = await res.json();
      const unsaved = [...allocLocal.values()].some((s) => s.status !== "saved");
      if (info.version && info.version !== PAGE_VERSION && !unsaved && !editingProduct()) {
        const guard = "ukload_reload_" + info.version;
        try {
          if (sessionStorage.getItem(guard)) return;
          sessionStorage.setItem(guard, "1");
        } catch {}
        const url = new URL(location.href);
        url.searchParams.set("v", info.version);
        location.replace(url.toString());
      }
    } catch {}
    finally { checkingVersion = false; }
  }

  // Wire events
  $("retryLoadBtn").addEventListener("click", () => location.reload());

  $("containerSel").addEventListener("change", (e) => {
    cid = e.target.value;
    palFilter = "ALL";
    query = "";
    $("searchInput").value = "";
    render();
    pollRemote();
  });

  $("viewSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    view = b.dataset.v;
    palFilter = "ALL";
    render();
  });

  $("prodSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    prodFilter = b.dataset.p;
    render();
  });
  $("content").addEventListener("click", onProductAction);
  $("content").addEventListener("input", onProductInput);
  $("content").addEventListener("change", onProductInput);
  $("content").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input[data-in]")) e.target.blur();
  });
  window.addEventListener("online", () => {
    for (const s of allocLocal.values()) if (s.status === "error") s.due = Date.now();
    queueAllocSave();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      for (const s of allocLocal.values()) if (s.status === "saving") s.due = Date.now();
      queueAllocSave();
    }
  });
  window.addEventListener("resize", placeControls);

  $("f2Seg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    f2Type = b.dataset.t;
    palFilter = "ALL";
    render();
  });

  $("searchInput").addEventListener("input", (e) => {
    query = e.target.value;
    render();
  });

  $("palletSel").addEventListener("change", (e) => {
    palFilter = e.target.value;
    render();
  });

  $("whoBtn").addEventListener("click", openNameModal);
  $("closeNameBtn").addEventListener("click", () => {
    if (who) $("nameModal").classList.add("hidden");
  });
  $("showAddNameBtn").addEventListener("click", () => {
    $("showAddNameBtn").classList.add("hidden");
    $("addNameForm").classList.remove("hidden");
    $("customName").focus();
  });
  $("addNameBtn").addEventListener("click", () => {
    const v = $("customName").value.trim();
    if (!v) return;
    const existing = names.find((n) => n.toLowerCase() === v.toLowerCase());
    if (!existing) {
      names.push(v);
      lsSet(LS_NAMES, JSON.stringify(names));
    }
    chooseName(existing || v);
  });
  $("customName").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("addNameBtn").click();
  });

  const openSync = () => {
    $("syncUrlInput").value = syncUrl;
    $("syncModalErr").classList.add("hidden");
    $("syncModal").classList.remove("hidden");
  };
  $("syncBadge").addEventListener("click", openSync);
  $("openSyncBtn").addEventListener("click", openSync);
  $("closeSyncBtn").addEventListener("click", () => $("syncModal").classList.add("hidden"));
  $("saveSyncBtn").addEventListener("click", () => {
    const v = $("syncUrlInput").value.trim();
    if (v && !v.startsWith("https://script.google.com/")) {
      $("syncModalErr").textContent = "URL must start with https://script.google.com/";
      $("syncModalErr").classList.remove("hidden");
      return;
    }
    syncUrl = v;
    if (v) lsSet(LS_SYNC, v);
    else lsDel(LS_SYNC);
    $("syncModal").classList.add("hidden");
    if (syncUrl) {
      setSyncBadge("live", "Connecting...");
      pollRemote();
    } else {
      setSyncBadge("warn", "Local only");
    }
  });

  $("refreshBtn").addEventListener("click", () => {
    if (syncUrl) pollRemote();
    else render();
  });

  $("zoomModal").addEventListener("click", () => $("zoomModal").classList.add("hidden"));

  window.addEventListener("pageshow", (e) => {
    if (e.persisted && !lsGet(LS_WHO, "")) {
      who = "";
      openNameModal();
      render();
    }
  });

  // First screen: name picker, unless the person chose to remember their name.
  loadLocalState();
  if (!who) openNameModal();
  else $("loadScreen").classList.remove("hidden");
  loadData();
  checkVersion();
  setInterval(checkVersion, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
})();
