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
    b.title = text;
    const short = text.startsWith("Live ✓") ? "Live ✓" : text === "Connecting..." ? "…" : text;
    if (short !== text) {
      b.innerHTML = `<span class="sync-full">${esc(text)}</span><span class="sync-short">${esc(short)}</span>`;
      b.setAttribute("aria-label", text);
    } else {
      b.textContent = text;
      b.removeAttribute("aria-label");
    }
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
      const vprefix = "VOICE|" + cId + "|";
      const beforeVoice = JSON.stringify(containerVoices(cId));
      const keepLocal = (k) => {
        if (k.startsWith("VOICE|")) return voiceProtected(k, pollStart);
        const st = allocLocal.get(k);
        if (!st) return false;
        if (st.status !== "saved" || pollStart <= (st.confirmedAt || 0)) return true;
        if (!allocProtected(k)) return false;
        // A later saved change from another session, including a reset, wins immediately.
        const remote = (data.ticks || {})[k];
        if (remote && st.serverMs && Number(remote.ms) > Number(st.serverMs) &&
            String(remote.who) !== String(st.entry.who)) return false;
        // Older versions reset by making the row inactive. A poll started after our
        // confirmation reads the current sheet, so accept that reset as well.
        if (!remote && !st.entry.off && parseAlloc(st.entry)) return false;
        return true;
      };
      for (const k of Object.keys(ticks)) {
        if (k.startsWith(prefix) || ((k.startsWith(aprefix) || k.startsWith(vprefix)) && !keepLocal(k))) delete ticks[k];
      }
      for (const [k, v] of Object.entries(data.ticks || {})) {
        if (keepLocal(k)) continue;
        ticks[k] = v;
      }
      voiceOtherCounts.set(cId, containerVoices(cId).length);
      for (const [k, st] of allocLocal) {
        if (st.cId === cId && st.status === "saved" && !keepLocal(k)) allocLocal.delete(k);
      }
      saveLocalTicks();
      lastSyncStr = slNow().slice(-5);
      setSyncBadge("live", `Live ✓ ${lastSyncStr}`);
      if (view === "products" || !editingProduct()) {
        if (view !== "products" || before !== productState() || (prodFilter === "voice" && beforeVoice !== JSON.stringify(containerVoices(cId)))) render();
        else updateAllocStatuses();
      }
      if (view === "products") updateVoiceViews();
    } catch (err) {
      setSyncBadge("err", "Sync error (retry)");
    } finally {
      polling = false;
      // If the user switched containers during this request, load the new one now.
      if (cid !== requested) setTimeout(pollRemote, 0);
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

  const U3_EMPTY = "No products set to Unit 3 yet — set them in Products";

  function confirmedU3(c, p) {
    const a = productAlloc(c.id, p);
    return a.saved && a.u > 0 ? a.u : 0;
  }

  function skuWeight(p, ln) {
    const sizes = p.sizes || [];
    const size = sizes.find((z) => z.d === ln.d) || sizes[0];
    return size && Array.isArray(size.kg) && size.kg.length ? Number(size.kg[0]) || 0 : 0;
  }

  // Only saved Products allocations put cartons in the Unit 3 van.
  function unit3Pallets(c) {
    const products = new Map((c.products || []).map((p) => [p.s, p]));
    const remaining = new Map();
    for (const p of c.products || []) {
      const n = confirmedU3(c, p);
      if (n > 0) remaining.set(p.s, n);
    }
    const original = c.pallets.filter((p) => p.kind === "u3");
    const last = new Map();
    for (const pal of original) {
      for (const ln of pal.lines) last.set(ln.s, ln);
    }
    const out = [];
    for (const pal of original) {
      const lines = [];
      let same = true;
      for (const ln of pal.lines) {
        const left = remaining.get(ln.s) || 0;
        let take = Math.min(ln.c, left);
        if (last.get(ln.s) === ln && left > take) take = left;
        remaining.set(ln.s, left - take);
        if (take !== ln.c) same = false;
        if (take <= 0) continue;
        const q = take === ln.c ? ln.q : Math.round((ln.c ? ln.q / ln.c : 0) * take);
        lines.push({ ...ln, c: take, q });
      }
      if (!lines.length) continue;
      if (same) {
        out.push(pal);
        continue;
      }
      let kg = 0;
      for (const ln of lines) kg += ln.c * skuWeight(products.get(ln.s), ln);
      out.push({
        ...pal, lines, adjusted: true,
        boxes: lines.reduce((n, ln) => n + ln.c, 0),
        pcs: lines.reduce((n, ln) => n + ln.q, 0),
        kg, h: null, lays: ""
      });
    }
    const added = [];
    for (const p of c.products || []) {
      if (last.has(p.s)) continue;
      let left = remaining.get(p.s) || 0;
      if (left <= 0) continue;
      const sizes = p.sizes && p.sizes.length ? p.sizes : [{ d: "", c: p.tot, kg: [0] }];
      sizes.forEach((z, i) => {
        if (left <= 0) return;
        const take = i === sizes.length - 1 ? left : Math.min(left, Number(z.c) || 0);
        if (take <= 0) return;
        const units = p.units && p.units.length ? Number(p.units[Math.min(i, p.units.length - 1)]) || 0 : 0;
        added.push({ s: p.s, n: p.n, c: take, q: take * units, d: z.d || "", l: "—", loc: p.u3loc || "", note: "" });
        left -= take;
      });
    }
    if (added.length) {
      out.push({
        id: "Added from Products", kind: "u3", sup: "", adjusted: true,
        boxes: added.reduce((n, ln) => n + ln.c, 0),
        pcs: added.reduce((n, ln) => n + ln.q, 0),
        kg: added.reduce((n, ln) => n + ln.c * skuWeight(products.get(ln.s), ln), 0),
        h: null, lays: "", size: "", lines: added
      });
    }
    return out;
  }

  function visiblePallets(c) {
    const u3 = unit3Pallets(c);
    const out = [];
    const planned = c.pallets.filter((p) => p.kind === "u3");
    const byId = new Map(u3.map((p) => [p.id, p]));
    let lastU3 = -1;
    c.pallets.forEach((p, i) => { if (p.kind === "u3") lastU3 = i; });
    c.pallets.forEach((p, i) => {
      if (p.kind !== "u3") out.push(p);
      else if (byId.has(p.id)) out.push(byId.get(p.id));
      if (i === lastU3 || (lastU3 === -1 && i === c.pallets.length - 1)) {
        const plannedIds = new Set(planned.map((x) => x.id));
        for (const x of u3) if (!plannedIds.has(x.id)) out.push(x);
      }
    });
    return out;
  }

  function palletHeight(p) {
    return p.h === null || p.h === undefined ? "—" : p.h.toFixed(2) + " m";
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

  // ---------- Voice notes ----------
  // Small metadata rows travel with normal polling. Audio chunks use a separate
  // Container value and are downloaded only when someone plays the note.
  const VOICE_MAX_SECS = 25;
  const VOICE_CHUNK = 30000;
  const voiceLocal = new Map(); // metadata key -> protected local change
  const voiceDrafts = new Map(); // metadata key -> unsaved recording or deletion
  const voiceAudio = new Map(); // metadata key -> object URL
  const voiceOtherCounts = new Map();
  let voiceRec = null;
  let voiceMessage = new Map(); // container|sku -> message
  let voiceDeleteAsk = "";
  let voicePlayer = null;
  let voicePlaying = "";
  let voiceLoading = "";
  let voiceCountBusy = false;
  let voiceRev = 0;
  const playUnlock = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAAAA=";

  function voiceChunkKey(cId, sku, id, n) { return `VOICE|${cId}|${sku}|${id}|${n}`; }
  function voiceStore(id) { return `VOICEDATA|${id}`; }

  function parseVoice(k, v) {
    if (!k.startsWith("VOICE|") || !v) return null;
    try {
      const raw = String(v.who || "");
      if (!raw.startsWith("VN1:")) return null;
      const m = JSON.parse(raw.slice(4));
      return { ...m, key: k, ms: Number(v.ms) || m.ms || 0, at: tickTime({ ms: Number(v.ms) || m.ms }) };
    } catch { return null; }
  }

  function containerVoices(cId) {
    const out = [];
    for (const k of Object.keys(ticks)) {
      if (!k.startsWith(`VOICE|${cId}|`)) continue;
      const v = parseVoice(k, ticks[k]);
      if (v) out.push(v);
    }
    return out.sort((a, b) => a.ms - b.ms);
  }

  function productVoices(cId, sku) {
    return containerVoices(cId).filter((v) => v.sku === sku);
  }

  function voiceProtected(k, pollStart = 0) {
    const s = voiceLocal.get(k);
    return !!s && (s.busy || Date.now() - s.time < 30000 || pollStart <= (s.confirmedAt || 0));
  }

  function applyVoiceLocal(k) {
    const s = voiceLocal.get(k);
    if (!s) return;
    if (s.entry) ticks[k] = s.entry; else delete ticks[k];
  }

  function voiceCount(cId) {
    if (cId === cid) return containerVoices(cId).length;
    const local = containerVoices(cId).length;
    return voiceOtherCounts.has(cId) ? voiceOtherCounts.get(cId) : local;
  }

  function voiceSummaryHtml(c) {
    const n = containerVoices(c.id).length;
    const others = DATA.containers.map((x) => {
      if (x.id !== c.id && !voiceOtherCounts.has(x.id)) return "";
      const label = String(x.label || x.id).replace(/^Container\s+/i, "").replace(/\s+2026$/, "");
      return `<span class="${x.id === c.id ? "vc-current" : ""}">${esc(label)}: ${voiceCount(x.id)}</span>`;
    }).filter(Boolean).join(" · ");
    return `<button type="button" id="voiceCountBtn" class="voice-count">🎤 ${n} voice note${n === 1 ? "" : "s"} in this container</button>
      <div class="voice-counts">${others}</div>`;
  }

  function bindVoiceCount() {
    const b = $("voiceCountBtn");
    if (b) b.addEventListener("click", () => {
      prodFilter = prodFilter === "voice" ? "all" : "voice";
      render();
    });
  }

  function voiceCardHtml(cId, sku) {
    const notes = productVoices(cId, sku);
    const drafts = [...voiceDrafts.values()].filter((d) => d.cId === cId && d.sku === sku);
    const shownKeys = new Set();
    let html = "";
    for (const d of drafts) {
      if (d.kind === "delete") continue;
      shownKeys.add(d.key);
      html += voiceItemHtml(d.note, d);
    }
    for (const v of notes) {
      if (!shownKeys.has(v.key)) html += voiceItemHtml(v, drafts.find((d) => d.key === v.key));
    }
    const recording = voiceRec && voiceRec.cId === cId && voiceRec.sku === sku;
    let recBtn;
    if (recording) {
      const secs = voiceRec.recorder ? Math.min(VOICE_MAX_SECS, Math.floor((Date.now() - voiceRec.start) / 1000)) : 0;
      recBtn = voiceRec.recorder
        ? `<button type="button" class="voice-record recording" data-voice="stop">■ Stop recording <span class="voice-timer">${secs}s / ${VOICE_MAX_SECS}s</span></button>`
        : `<button type="button" class="voice-record" disabled>Opening microphone…</button>`;
    } else {
      recBtn = `<button type="button" class="voice-record" data-voice="record" ${voiceRec ? "disabled" : ""}>🎤 Record voice</button>`;
    }
    const msg = voiceMessage.get(`${cId}|${sku}`) || "";
    return `<div class="voice-box">${html}${recBtn}${msg ? `<div class="voice-msg" role="status">${esc(msg)}</div>` : ""}</div>`;
  }

  function voiceItemHtml(v, d) {
    let status = "";
    if (d && d.status === "saving") status = `<div class="voice-msg">${d.kind === "delete" ? "Deleting…" : "Saving voice…"}</div>`;
    if (d && d.status === "error") {
      status = `<div class="voice-msg voice-error">${d.kind === "delete" ? "Not deleted" : "Voice not saved"}</div>
        <div class="voice-actions">
          <button type="button" class="voice-btn" data-voice="retry" data-id="${esc(v.key)}">Retry</button>
          ${d.kind === "add" ? `<button type="button" class="voice-btn voice-del" data-voice="discard" data-id="${esc(v.key)}">Discard</button>` : ""}
        </div>`;
    }
    const playing = voicePlaying === v.key;
    const loading = voiceLoading === v.key;
    const deleting = d && d.kind === "delete";
    return `<div class="voice-item" data-voice-key="${esc(v.key)}">
      <div class="voice-badge">🎤 Recorded voice</div>
      <div class="voice-meta"><b>${esc(v.by)}</b> · ${esc(v.at)} · ${Math.max(1, Math.round(v.secs))}s</div>
      ${deleting ? "" : `<div class="voice-actions">
        <button type="button" class="voice-btn voice-play" data-voice="play" data-id="${esc(v.key)}">${loading ? "Loading…" : playing ? "■ Stop playing" : "▶ Play"}</button>
        ${d ? "" : `<button type="button" class="voice-btn voice-del" data-voice="delete" data-id="${esc(v.key)}">${voiceDeleteAsk === v.key ? "Confirm delete" : "Delete"}</button>`}
      </div>`}
      ${status}
    </div>`;
  }

  function updateVoiceViews() {
    if (view !== "products" || !DATA) return;
    for (const card of document.querySelectorAll(".pcard")) {
      const holder = card.querySelector(".voice-holder");
      if (!holder) continue;
      const html = voiceCardHtml(cid, card.dataset.sku);
      if (holder._voiceHtml !== html) {
        holder.innerHTML = html;
        holder._voiceHtml = html;
      }
    }
    const summary = $("summaryBar").querySelector(".voice-summary");
    const html = voiceSummaryHtml(getContainer());
    if (summary && summary._voiceHtml !== html) {
      summary.innerHTML = html;
      summary._voiceHtml = html;
      bindVoiceCount();
    }
  }

  async function voiceGet(container) {
    const sep = syncUrl.includes("?") ? "&" : "?";
    const data = await allocFetch(`${syncUrl}${sep}container=${encodeURIComponent(container)}&_=${Date.now()}`, { cache: "no-store" });
    return data.ticks || {};
  }

  async function voicePost(items) {
    if (!syncUrl) throw new Error("Shared sync not connected");
    return allocFetch(syncUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ items })
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.onerror = () => reject(r.error || new Error("Could not read recording"));
      r.readAsDataURL(blob);
    });
  }

  async function startVoice(sku) {
    if (!ensureWho()) return;
    if (voiceRec) return;
    const cId = cid;
    const mk = `${cId}|${sku}`;
    voiceMessage.delete(mk);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      voiceMessage.set(mk, "Recording needs Chrome or Safari on a secure (HTTPS) page.");
      updateVoiceViews();
      return;
    }
    stopVoicePlayback();
    const rec = { cId, sku, by: who, stream: null, recorder: null, chunks: [], start: 0, timer: null, limit: null };
    voiceRec = rec;
    updateVoiceViews();
    try {
      rec.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      });
      const types = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];
      const mime = types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
      let recorder;
      try {
        recorder = new MediaRecorder(rec.stream, mime ? { mimeType: mime, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 });
      } catch {
        recorder = new MediaRecorder(rec.stream);
      }
      rec.recorder = recorder;
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
      recorder.onerror = () => { voiceMessage.set(mk, "Recording failed. Try again."); };
      recorder.onstop = () => finishVoice(rec);
      rec.start = Date.now();
      recorder.start(1000);
      rec.timer = setInterval(updateVoiceViews, 1000);
      rec.limit = setTimeout(() => stopVoice(rec), VOICE_MAX_SECS * 1000);
      updateVoiceViews();
    } catch (err) {
      releaseVoice(rec);
      if (voiceRec === rec) voiceRec = null;
      voiceMessage.set(mk, err && (err.name === "NotAllowedError" || err.name === "SecurityError")
        ? "Microphone blocked. Allow microphone access in your browser."
        : "Could not open the microphone.");
      updateVoiceViews();
    }
  }

  function releaseVoice(rec) {
    clearInterval(rec.timer);
    clearTimeout(rec.limit);
    if (rec.stream) rec.stream.getTracks().forEach((t) => t.stop());
  }

  function stopVoice(rec = voiceRec) {
    if (!rec || !rec.recorder) return;
    if (rec.recorder.state !== "inactive") {
      try { rec.recorder.stop(); } catch {}
    }
  }

  async function finishVoice(rec) {
    releaseVoice(rec);
    if (voiceRec === rec) voiceRec = null;
    const secs = Math.min(VOICE_MAX_SECS, (Date.now() - rec.start) / 1000);
    const mk = `${rec.cId}|${rec.sku}`;
    try {
      const type = (rec.recorder.mimeType || (rec.chunks[0] && rec.chunks[0].type) || "audio/webm");
      const blob = new Blob(rec.chunks, { type });
      if (!blob.size) throw new Error("Empty recording");
      const b64 = await blobToBase64(blob);
      const chunks = [];
      for (let i = 0; i < b64.length; i += VOICE_CHUNK) chunks.push(b64.slice(i, i + VOICE_CHUNK));
      if (chunks.length > 20) throw new Error("Recording is too large. Record a shorter note.");
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const key = `VOICE|${rec.cId}|${rec.sku}|${id}`;
      const ms = Date.now();
      // Native codecs differ between phones. Keep the recording playable on both
      // Chrome and Safari when the browser can decode it, by storing compact ADPCM.
      let storeMime = type.split(";")[0];
      let finalChunks = chunks;
      const converted = await universalVoice(blob);
      if (converted && converted.length <= 20 * VOICE_CHUNK) {
        storeMime = "audio/x-adpcm-8000";
        finalChunks = [];
        for (let i = 0; i < converted.length; i += VOICE_CHUNK) finalChunks.push(converted.slice(i, i + VOICE_CHUNK));
      }
      // Prefer the smaller original when converting would make a very large note.
      if (storeMime === "audio/x-adpcm-8000" && finalChunks.join("").length > b64.length * 4 && b64.length < VOICE_CHUNK) {
        // Keep universal audio anyway: it is still only a few sheet rows.
      }
      const meta = { id, sku: rec.sku, cId: rec.cId, mime: storeMime, secs: Math.round(secs * 10) / 10, n: finalChunks.length, by: rec.by, ms };
      const entry = { who: "VN1:" + JSON.stringify(meta), at: slNow(), ms };
      const note = parseVoice(key, entry);
      const draft = { kind: "add", key, cId: rec.cId, sku: rec.sku, note, entry, chunks: finalChunks, status: "saving" };
      voiceDrafts.set(key, draft);
      voiceLocal.set(key, { entry: null, busy: true, time: Date.now() });
      const playMime = storeMime;
      const playBlob = playMime === "audio/x-adpcm-8000" ? adpcmToWav(finalChunks.join("")) : blob;
      voiceAudio.set(key, URL.createObjectURL(playBlob));
      updateVoiceViews();
      await saveVoiceDraft(draft);
    } catch (err) {
      voiceMessage.set(mk, err && err.message ? err.message : "Could not save the recording.");
      updateVoiceViews();
    }
  }

  function voiceItems(d, active) {
    const v = d.note;
    const items = [];
    for (let i = 0; i < v.n; i++) {
      items.push({
        key: voiceChunkKey(d.cId, d.sku, v.id, i),
        container: voiceStore(v.id), pallet: "VOICE DATA", sku: d.sku, dims: "", carton: i,
        ticked: active, who: active ? "d:" + d.chunks[i] : ""
      });
    }
    items.push({
      key: d.key, container: d.cId, pallet: "VOICE", sku: d.sku, dims: "", carton: 0,
      ticked: active, who: active ? d.entry.who : ""
    });
    return items;
  }

  async function saveVoiceDraft(d) {
    d.status = "saving";
    voiceDrafts.set(d.key, d);
    voiceLocal.set(d.key, { entry: d.kind === "add" && ticks[d.key] ? ticks[d.key] : null, busy: true, time: Date.now() });
    if (d.kind === "delete") delete ticks[d.key];
    updateVoiceViews();
    try {
      const active = d.kind === "add";
      const items = voiceItems(d, active);
      await voicePost(items);
      if (active) {
        const meta = await voiceGet(d.cId);
        const audio = await voiceGet(voiceStore(d.note.id));
        if (!meta[d.key] || meta[d.key].who !== d.entry.who) throw new Error("Voice note was not confirmed");
        for (let i = 0; i < d.note.n; i++) {
          const ch = audio[voiceChunkKey(d.cId, d.sku, d.note.id, i)];
          if (!ch || ch.who !== "d:" + d.chunks[i]) throw new Error("Voice recording was not fully saved");
        }
        ticks[d.key] = meta[d.key];
        voiceLocal.set(d.key, { entry: meta[d.key], busy: false, time: Date.now(), confirmedAt: Date.now() });
        voiceMessage.set(`${d.cId}|${d.sku}`, "Voice saved ✓");
      } else {
        const meta = await voiceGet(d.cId);
        if (meta[d.key]) throw new Error("Deletion was not confirmed");
        delete ticks[d.key];
        voiceLocal.set(d.key, { entry: null, busy: false, time: Date.now(), confirmedAt: Date.now() });
        const url = voiceAudio.get(d.key);
        if (url) URL.revokeObjectURL(url);
        voiceAudio.delete(d.key);
        voiceMessage.delete(`${d.cId}|${d.sku}`);
      }
      voiceDrafts.delete(d.key);
      saveLocalTicks();
    } catch (err) {
      d.status = "error";
    }
    refreshVoiceUi();
  }

  function refreshVoiceUi() {
    voiceRev++;
    if (view === "products") {
      if (prodFilter === "voice") render();
      else updateVoiceViews();
    }
  }

  function stopVoicePlayback() {
    if (voicePlayer) {
      try { voicePlayer.pause(); } catch {}
    }
    voicePlaying = "";
    voiceLoading = "";
  }

  async function playVoice(key) {
    if (voicePlaying === key) {
      stopVoicePlayback();
      updateVoiceViews();
      return;
    }
    stopVoicePlayback();
    const draft = voiceDrafts.get(key);
    const note = (draft && draft.note) || parseVoice(key, ticks[key]);
    if (!note) return;
    if (!voicePlayer) voicePlayer = new Audio();
    const player = voicePlayer;
    voiceMessage.delete(`${note.cId}|${note.sku}`);
    try {
      let url = voiceAudio.get(key);
      if (!url) {
        // Unlock playback during the tap for mobile Safari.
        try {
          player.src = playUnlock;
          const pr = player.play();
          if (pr && pr.catch) pr.catch(() => {});
        } catch {}
        voiceLoading = key;
        updateVoiceViews();
        const data = await voiceGet(voiceStore(note.id));
        let b64 = "";
        for (let i = 0; i < note.n; i++) {
          const ch = data[voiceChunkKey(note.cId, note.sku, note.id, i)];
          if (!ch || !String(ch.who).startsWith("d:")) throw new Error("Voice recording is incomplete");
          b64 += String(ch.who).slice(2);
        }
        const blob = note.mime === "audio/x-adpcm-8000"
          ? adpcmToWav(b64)
          : new Blob([base64Bytes(b64)], { type: note.mime });
        url = URL.createObjectURL(blob);
        voiceAudio.set(key, url);
        if (voiceLoading !== key) return;
      }
      voiceLoading = "";
      player.onended = () => {
        if (voicePlaying === key) {
          voicePlaying = "";
          updateVoiceViews();
        }
      };
      player.src = url;
      voicePlaying = key;
      updateVoiceViews();
      await player.play();
    } catch (err) {
      voiceLoading = "";
      voicePlaying = "";
      voiceMessage.set(`${note.cId}|${note.sku}`, err && err.name === "NotAllowedError"
        ? "Tap Play again to listen."
        : "Could not play this voice note. Try again.");
      updateVoiceViews();
    }
  }

  async function onVoiceClick(e) {
    const btn = e.target.closest("button[data-voice]");
    if (!btn) return;
    const card = btn.closest(".pcard");
    if (!card) return;
    const sku = card.dataset.sku;
    const act = btn.dataset.voice;
    const key = btn.dataset.id;
    if (act !== "delete") voiceDeleteAsk = "";
    if (act === "record") await startVoice(sku);
    else if (act === "stop") stopVoice();
    else if (act === "play") await playVoice(key);
    else if (act === "retry") {
      const d = voiceDrafts.get(key);
      if (d) await saveVoiceDraft(d);
    } else if (act === "discard") {
      const d = voiceDrafts.get(key);
      if (d) {
        try {
          await voicePost(voiceItems(d, false));
          voiceDrafts.delete(key);
          delete ticks[key];
          voiceLocal.set(key, { entry: null, busy: false, time: Date.now(), confirmedAt: Date.now() });
          const url = voiceAudio.get(key);
          if (url) URL.revokeObjectURL(url);
          voiceAudio.delete(key);
        } catch {
          voiceMessage.set(`${d.cId}|${d.sku}`, "Could not discard the recording. Try again.");
        }
        refreshVoiceUi();
      }
    } else if (act === "delete") {
      if (voiceDeleteAsk !== key) {
        voiceDeleteAsk = key;
        updateVoiceViews();
        setTimeout(() => {
          if (voiceDeleteAsk === key) {
            voiceDeleteAsk = "";
            updateVoiceViews();
          }
        }, 4000);
        return;
      }
      voiceDeleteAsk = "";
      const note = parseVoice(key, ticks[key]);
      if (!note) return;
      if (voicePlaying === key) stopVoicePlayback();
      const d = { kind: "delete", key, cId: note.cId, sku: note.sku, note, status: "saving" };
      await saveVoiceDraft(d);
    }
    updateVoiceViews();
  }

  // ---------- Universal audio: 8 kHz IMA ADPCM, played back as PCM WAV ----------
  const IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];
  const IMA_STEP = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
    50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253,
    279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166,
    1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428,
    4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289,
    16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767
  ];

  function imaDecodeNibble(state, n) {
    const step = IMA_STEP[state.index];
    let diff = step >> 3;
    if (n & 1) diff += step >> 2;
    if (n & 2) diff += step >> 1;
    if (n & 4) diff += step;
    state.pred += (n & 8) ? -diff : diff;
    state.pred = Math.max(-32768, Math.min(32767, state.pred));
    state.index = Math.max(0, Math.min(88, state.index + IMA_INDEX[n]));
    return state.pred;
  }

  function bytesBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return btoa(s);
  }

  function base64Bytes(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  async function universalVoice(blob) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    let ctx = null;
    try {
      const buf = await blob.arrayBuffer();
      ctx = new AC();
      const decoded = await new Promise((resolve, reject) => {
        const p = ctx.decodeAudioData(buf, resolve, reject);
        if (p && p.catch) p.catch(reject);
      });
      const src = decoded.getChannelData(0);
      const ratio = decoded.sampleRate / 8000;
      const len = Math.min(Math.floor(src.length / ratio), 8000 * VOICE_MAX_SECS);
      if (!len) return null;
      const state = { pred: 0, index: 0 };
      const out = new Uint8Array(Math.ceil(len / 2));
      for (let i = 0; i < len; i++) {
        const a = Math.floor(i * ratio), b = Math.min(src.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        for (let j = a; j < b; j++) sum += src[j];
        const sample = Math.max(-1, Math.min(1, b > a ? sum / (b - a) : src[a] || 0)) * 32767;
        let diff = sample - state.pred;
        let n = 0;
        if (diff < 0) { n = 8; diff = -diff; }
        let step = IMA_STEP[state.index];
        if (diff >= step) { n |= 4; diff -= step; step >>= 1; }
        else step >>= 1;
        if (diff >= step) { n |= 2; diff -= step; }
        step >>= 1;
        if (diff >= step) n |= 1;
        imaDecodeNibble(state, n);
        out[i >> 1] |= (i & 1) ? (n << 4) : n;
      }
      return bytesBase64(out);
    } catch {
      return null;
    } finally {
      if (ctx) { try { await ctx.close(); } catch {} }
    }
  }

  function adpcmToWav(b64) {
    const data = base64Bytes(b64);
    const len = data.length * 2;
    const buf = new ArrayBuffer(44 + len * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + len * 2, true); str(8, "WAVE");
    str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, len * 2, true);
    const state = { pred: 0, index: 0 };
    for (let i = 0; i < len; i++) {
      const n = (i & 1) ? (data[i >> 1] >> 4) : (data[i >> 1] & 15);
      v.setInt16(44 + i * 2, imaDecodeNibble(state, n), true);
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  // Get voice counts for the other containers without downloading audio.
  async function refreshOtherVoiceCounts() {
    if (!syncUrl || !DATA || voiceCountBusy || document.hidden) return;
    voiceCountBusy = true;
    try {
      for (const c of DATA.containers) {
        if (c.id === cid) continue;
        const started = Date.now();
        const data = await voiceGet(c.id);
        const prefix = `VOICE|${c.id}|`;
        for (const k of Object.keys(ticks)) {
          if (k.startsWith(prefix) && !voiceProtected(k, started)) delete ticks[k];
        }
        for (const [k, v] of Object.entries(data)) {
          if (k.startsWith(prefix) && !voiceProtected(k, started)) ticks[k] = v;
        }
        voiceOtherCounts.set(c.id, containerVoices(c.id).length);
        updateVoiceViews();
      }
    } catch {} finally {
      voiceCountBusy = false;
    }
  }

  function voiceBusy() {
    return !!voiceRec || [...voiceDrafts.values()].length > 0;
  }


  // ---------- Products view: per-product allocation (Unit 3 -> F2F3 shelf -> F2F3 pallet) ----------
  // Saved in the same Ticks sheet through the existing script, as one row per product:
  //   Key "ALLOC|<container>|<sku>", Ticked TRUE, Who "A1~<unit3 boxes>~<shelf target>~<name>".
  // Resetting to the plan writes an active RESET~<name> row with a server timestamp.
  // Older resets wrote Ticked FALSE; both mean the original plan.
  let prodFilter = "all"; // all | u3 | bal

  function allocKey(cId, sku) { return `ALLOC|${cId}|${sku}`; }
  function isAllocKey(k) { return k.startsWith("ALLOC|"); }

  const resetConfirm = new Set();
  function isResetRow(v) {
    return !!v && !v.off && String(v.who || "").startsWith("RESET~");
  }
  function resetControls(c, p, changed) {
    const k = allocKey(c.id, p.s);
    if (!changed) {
      resetConfirm.delete(k);
      return "";
    }
    if (resetConfirm.has(k)) {
      return `<div class="reset-confirm" role="group" aria-label="Confirm reset to plan">
        <span>Reset to plan?</span>
        <button type="button" class="reset-btn reset-yes" data-act="reset-yes">Yes</button>
        <button type="button" class="reset-btn" data-act="reset-no">No</button>
      </div>`;
    }
    return `<button type="button" class="reset-btn" data-act="reset">Reset to plan</button>`;
  }

  function parseAlloc(v) {
    if (!v) return null;
    const parts = String(v.who || "").split("~");
    if (!["A1", "A2", "A3"].includes(parts[0]) || parts.length < 4) return null;
    const u = parseInt(parts[1], 10);
    const auto = parts[0] !== "A1" && parts[2] === "auto";
    const plan = (parts[0] === "A2" || parts[0] === "A3") && parts[2] === "plan";
    const s = auto || plan ? null : parseInt(parts[2], 10);
    if (isNaN(u) || (!auto && !plan && isNaN(s))) return null;
    let pallets = null;
    let by = parts.slice(3).join("~");
    if (parts[0] === "A3") {
      if (parts.length < 5) return null;
      try {
        const rows = JSON.parse(decodeURIComponent(parts[3]));
        if (!Array.isArray(rows)) return null;
        pallets = rows.map((r) => ({ id: String(r[0] || ""), n: Math.max(0, Number(r[1]) || 0) }));
      } catch { return null; }
      by = parts.slice(4).join("~");
    }
    return { u, s, auto, plan, pallets, legacy: parts[0] === "A1", by, at: tickTime(v), ms: Number(v.ms) || 0 };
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
    if (!saved || saved.plan) {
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
    const pal = bal - shelf;
    const pallets = saved && saved.pallets ? displayCustomPallets(p, saved.pallets, pal) : palletSplit(p, pal);
    return { u, target, bal, shelf, pal, pallets, saved, explicit, full: u >= p.tot };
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

  function displayCustomPallets(p, rows, n) {
    if (!rows || !rows.length) return palletSplit(p, n);
    if (n <= 0) return [];
    return rows.map((r) => {
      const id = String(r.id || "");
      const known = p.pals.find((x) => x[0] === id);
      return { id, kind: known ? known[1] : "", n: Number(r.n) || 0 };
    });
  }

  function rebalancePallets(rows, n) {
    if (!rows || !rows.length || n <= 0) return rows;
    const out = rows.map((r) => ({ id: r.id, n: Number(r.n) || 0 }));
    if (out.length === 1) { out[0].n = n; return out; }
    let diff = n - out.reduce((s, r) => s + r.n, 0);
    if (diff > 0) out[out.length - 1].n += diff;
    for (let i = out.length - 1; i >= 0 && diff < 0; i--) {
      const take = Math.min(out[i].n, -diff);
      out[i].n -= take;
      diff += take;
    }
    return out;
  }

  function currentTarget(a) {
    if (!a.saved || a.saved.plan) return "plan";
    return a.explicit ? a.shelf : null;
  }

  const expandedPallets = new Set();

  function palletEditor(c, p, a) {
    const split = a.pallets;
    if (a.pal <= 0) return '<div class="prow-none">Nothing left for pallet</div>';
    const expanded = expandedPallets.has(c.id + "|" + p.s);
    const rows = split.map((x, i) => {
      const full = x.kind ? (PAL_KIND[x.kind] || x.kind) : "";
      const short = x.kind === "uk" ? "UK" : x.kind === "euro" ? "EU" : full;
      const type = x.kind ? `<span class="pill-type pill-${esc(x.kind)}" title="${esc(full)}">${esc(short)}</span>` : "";
      let palSug = "";
      if (Number(x.n) > 0 && palletSuggestText(c.id, String(x.id).trim(), x.kind)) {
        const sug = DATA.palletSuggest[c.id][String(x.id).trim()];
        if (sug && sug.loc) {
          palSug = `<div class="pallet-suggest pal-hint" title="Suggestion only, not set in LEDSone">📍 Suggest: ${esc(sug.loc)}</div>`;
        }
      }
      const hidden = i >= 2 && !expanded;
      return `<div class="pal-edit-row${hidden ? " pal-collapsed" : ""}">
        <label class="pal-id-label">
          <input type="text" class="step-in pal-id-input" data-pal="id" data-index="${i}"
            value="${esc(x.id)}" maxlength="40" placeholder="Pallet no."
            autocapitalize="characters" autocomplete="off" spellcheck="false" list="palletChoices"
            aria-label="Pallet no. ${i + 1}">
        </label>
        <span class="pal-type-cell">${type}</span>
        <label class="pal-count-label">
          ${split.length === 1
            ? `<span class="pal-count-fixed">${a.pal}</span>`
            : `<input type="number" inputmode="numeric" pattern="[0-9]*" class="step-in pal-count-input"
                 data-pal="n" data-index="${i}" value="${x.n}" min="0" max="${a.pal}" aria-label="Boxes on pallet ${i + 1}">`}
        </label>
        ${split.length > 1 ? `<button type="button" class="pal-remove" data-act="pal-remove" data-index="${i}" aria-label="Remove pallet ${i + 1}">×</button>` : "<span></span>"}
        ${palSug}
      </div>`;
    }).join("");
    let toggle = "";
    if (split.length > 2) {
      const rest = split.slice(2);
      const boxes = rest.reduce((n, x) => n + Number(x.n || 0), 0);
      const label = expanded
        ? "Show fewer pallets ▴"
        : `+ ${rest.length} more ${rest.length === 1 ? "pallet" : "pallets"} (total ${boxes} ${boxes === 1 ? "box" : "boxes"})`;
      toggle = `<button type="button" class="pal-toggle" data-act="pal-toggle" aria-expanded="${expanded ? "true" : "false"}">${label}</button>`;
    }
    const header = `<div class="pal-edit-header" aria-hidden="true"><span>Pallet no.</span><span></span><span class="pal-head-boxes">Boxes</span><span></span></div>`;
    return header + rows + toggle + palletEditNote(p, a) +
      `<button type="button" class="pal-add" data-act="pal-add" ${a.pal < 2 ? "disabled" : ""}>+ Add pallet</button>`;
  }

  function palletEditNote(p, a) {
    const sum = a.pallets.reduce((s, x) => s + x.n, 0);
    let warning = "";
    if (sum !== a.pal) {
      warning = sum < a.pal
        ? `<div class="pal-warning">${a.pal - sum} boxes not assigned to a pallet</div>`
        : `<div class="pal-warning">${sum - a.pal} more boxes entered than go to pallets</div>`;
    }
    return `<div class="pal-edit-note">${warning}<span class="ploc">${palletLocText(p)}</span></div>`;
  }

  function editablePallets(a) {
    return a.pallets.map((x) => ({ id: x.id, n: x.n }));
  }

  function savePallets(p, rows) {
    const a = productAlloc(cid, p);
    setAlloc(p, a.u, currentTarget(a), false, cid, rows);
  }

  function onPalletInput(e) {
    const inp = e.target.closest("input[data-pal]");
    if (!inp || !inp.isConnected) return;
    const card = inp.closest(".pcard");
    const p = (getContainer().products || []).find((x) => x.s === card.dataset.sku);
    if (!p) return;
    const a = productAlloc(cid, p);
    const rows = editablePallets(a);
    const i = Number(inp.dataset.index);
    if (!rows[i]) return;

    if (inp.dataset.pal === "id") {
      if (rows[i].id !== inp.value) {
        rows[i].id = inp.value;
        savePallets(p, rows);
      }
      return;
    }

    const raw = String(inp.value).trim();
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n)) {
      if (e.type === "change") inp.value = String(rows[i].n);
      return;
    }
    const count = clampInt(n, 0, a.pal);
    if (count !== rows[i].n) {
      rows[i].n = count;
      // Keep the total correct by adjusting the other pallets.
      let diff = a.pal - rows.reduce((s, r) => s + r.n, 0);
      const others = [];
      for (let j = 1; j < rows.length; j++) others.push((i + j) % rows.length);
      if (diff > 0 && others.length) rows[others[0]].n += diff;
      for (const j of others) {
        if (diff >= 0) break;
        const take = Math.min(rows[j].n, -diff);
        rows[j].n -= take;
        diff += take;
      }
      savePallets(p, rows);
    }
    if (e.type === "change" && inp.isConnected) inp.value = String(count);
  }

  function skuWithImage(sku, extra = "") {
    const img = DATA.imgs[sku] || "";
    const thumb = img
      ? `<button type="button" class="sku-thumb-btn" data-zoom-sku="${esc(sku)}" aria-label="Zoom image of ${esc(sku)}"><img src="${img}" alt="${esc(sku)}" width="52" height="52" loading="lazy"></button>`
      : `<span class="sku-thumb-btn sku-thumb-empty">No image</span>`;
    return `<div class="sku-with-img">${thumb}<div class="sku-with-img-text"><b>${esc(sku)}</b>${extra}</div></div>`;
  }

  function assignedPalletSection(c) {
    const groups = new Map();
    const q = view === "f2" ? query.trim().toLowerCase() : "";
    for (const p of c.products || []) {
      const a = productAlloc(c.id, p);
      if (!a.saved || !a.saved.pallets || a.pal <= 0) continue;
      for (const x of a.pallets) {
        if (x.n <= 0) continue;
        const id = x.id.trim();
        if (view === "f2") {
          if (palFilter !== "ALL") {
            const original = p.pals.some((v) => v[0] === palFilter);
            if (id !== palFilter && !original) continue;
          }
          if (f2Type !== "all") {
            const known = c.pallets.find((v) => v.id === id);
            const original = p.pals.some((v) => v[1] === f2Type);
            if (!(known && known.kind === f2Type) && !original) continue;
          }
          if (q && ![p.s, p.n, id, ...p.loc, p.bulk || ""].some((v) => String(v).toLowerCase().includes(q))) continue;
        }
        const key = id || "";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ p, x, a });
      }
    }
    if (!groups.size) return null;
    const sec = document.createElement("section");
    sec.className = "pallet assigned-pallets";
    sec.innerHTML = `<div class="pallet-head"><div><div class="pallet-title">Pallet numbers entered in Products</div></div></div>
      <div class="assigned-grid">${[...groups].map(([id, rows]) => `
        <div class="assigned-group">
          <div class="assigned-title">Pallet no. <b>${esc(id || "—")}</b> · ${rows.reduce((s, r) => s + r.x.n, 0)} ${rows.reduce((s, r) => s + r.x.n, 0) === 1 ? "box" : "boxes"}</div>
          ${rows.map(({ p, x, a }) => `<div class="assigned-item">
            ${skuWithImage(p.s, ` · ${x.n} box${x.n === 1 ? "" : "es"}
            <div class="ploc">${palletLocText(p)}</div>
            <div class="set-by">Set by <b>${esc(a.saved.by)}</b> · ${esc(a.saved.at)}</div>`)}
          </div>`).join("")}
        </div>`).join("")}</div>`;
    return sec;
  }

  function assignedProduct(c, sku) {
    return (c.products || []).find((p) => p.s === sku);
  }

  function assignedLineText(c, sku) {
    const p = assignedProduct(c, sku);
    if (!p) return "";
    const a = productAlloc(c.id, p);
    if (!a.saved || !a.saved.pallets || a.pal <= 0) return "";
    return a.pallets.filter((x) => x.n > 0)
      .map((x) => `${esc(x.id.trim() || "—")} (${x.n})`).join(", ");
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

  function suggestionLocKey(loc) {
    return String(loc || "").split("-").map((part, i) => i === 0 ? part : part.replace(/\d+/g, (m) => String(Number(m)))).join("-");
  }

  function suggestionDistance(cand, neigh) {
    const parseLoc = (loc) => {
      const m = /^(F[23])-A(\d+)(?:-B(\d+))?(?:-L(\d+))?(?:-(\d+))?$/.exec(loc || "");
      if (!m) return null;
      return { fl: m[1], a: Number(m[2]), b: m[3] ? Number(m[3]) : null, l: m[4] ? Number(m[4]) : null, n: m[5] ? Number(m[5]) : null };
    };
    const a = parseLoc(cand), b = parseLoc(neigh);
    if (!a || !b) return [50, "elsewhere"];
    if (a.fl !== b.fl) return [30, "other floor"];
    if (a.a !== b.a) return [18 + Math.abs(a.a - b.a), "same floor, other aisle"];
    if (a.b !== b.b) return [8 + Math.abs((a.b || 0) - (b.b || 0)), "same aisle, other bay"];
    if (a.l !== b.l) {
      const diff = Math.abs((a.l || 0) - (b.l || 0));
      return [3 + diff, diff <= 1 ? "same bay, adjacent level" : "same bay, other level"];
    }
    const gap = a.n !== null && b.n !== null ? Math.abs(a.n - b.n) : 1;
    return gap <= 1 ? [0, "same bay and level, next bin"] : [1, "same bay and level"];
  }

  let shelfCache = { key: null, data: null, map: new Map() };
  function liveShelfSuggestions() {
    const active = [];
    const seen = new Set();
    const order = { c14: 0, c15: 1, c13: 2 };
    const containers = [...DATA.containers].sort((x, y) => (order[x.id] ?? 9) - (order[y.id] ?? 9));
    for (const c of containers) {
      for (const p of c.products || []) {
        if (p.loc.length || seen.has(p.s)) continue;
        const a = productAlloc(c.id, p);
        if (!a.full && (a.shelf > 0 || a.pal > 0)) {
          seen.add(p.s);
          active.push(p.s);
        }
      }
    }
    const key = active.join("|");
    if (shelfCache.data === DATA && shelfCache.key === key) return shelfCache.map;

    const map = new Map();
    const used = new Set();
    const pending = [];
    const primary = DATA.shelfSuggest || {};
    for (const sku of active) {
      const sug = primary[sku];
      if (sug && !used.has(suggestionLocKey(sug.bin))) {
        map.set(sku, sug);
        used.add(suggestionLocKey(sug.bin));
      } else pending.push(sku);
    }
    for (const sku of pending) {
      const anchors = (DATA.shelfAnchors && DATA.shelfAnchors[sku]) || [];
      let best = null;
      for (const [bin, kind, assigned] of DATA.shelfPool || []) {
        const k = suggestionLocKey(bin);
        if (used.has(k) || anchors.some((n) => suggestionLocKey(n[1]) === k)) continue;
        let near = null, d = 40, where = "no same-type location found";
        for (const n of anchors) {
          const [dd, ww] = suggestionDistance(bin, n[1]);
          if (!near || dd < d) {
            near = n; d = dd; where = ww;
          }
        }
        const score = d + ({ hole: 0, beside: 1.5, zero: 3 }[kind] || 0);
        if (!best || score < best.score || (score === best.score && bin < best.bin)) {
          best = { score, bin, kind, assigned, near, d, where };
        }
      }
      if (best) {
        used.add(suggestionLocKey(best.bin));
        map.set(sku, {
          bin: best.bin, kind: best.kind, assigned: best.assigned,
          near: best.near ? best.near[0] : "", nearLoc: best.near ? best.near[1] : "",
          why: best.near ? best.near[2] : "", where: best.where
        });
      }
    }
    shelfCache = { key, data: DATA, map };
    return map;
  }

  function shelfSuggestHtml(p, a) {
    if (view !== "products" || !a || a.full || (a.shelf <= 0 && a.pal <= 0) || p.loc.length) return "";
    const sug = liveShelfSuggestions().get(p.s);
    if (!sug) {
      return DATA.shelfPool
        ? `<div class="shelf-suggest">Suggested shelf: none. No unused empty shelf bin is left. Suggestion only, not set in LEDSone.</div>`
        : "";
    }
    const near = sug.near
      ? ` · near ${esc(sug.near)} at ${esc(sug.nearLoc)}`
      : "";
    let empty = "empty";
    if (sug.kind === "zero") empty = `empty, still assigned to ${esc(sug.assigned)}`;
    return `<div class="shelf-suggest">
      <div><b>Suggested shelf: ${esc(sug.bin)}</b> (${empty})${near}</div>
      <div class="suggest-reason">${esc(sug.where || "")}${sug.why ? " · " + esc(sug.why) : ""}. Suggestion only, not set in LEDSone. As of ${esc(DATA.suggestAsOf || "")}.</div>
    </div>`;
  }

  function plannedPalletHasBoxes(c, pal) {
    if (!c || !pal || pal.kind === "u3" || pal.boxes <= 0) return false;
    for (const p of c.products || []) {
      const a = productAlloc(c.id, p);
      if (a.full || a.bal <= 0) continue;
      if (pal.kind === "refill") {
        if (a.shelf > 0 && pal.lines.some((ln) => ln.s === p.s && ln.c > 0)) return true;
      } else if (a.pal > 0 && a.pallets.some((x) => String(x.id).trim() === pal.id && x.n > 0)) {
        return true;
      }
    }
    return false;
  }

  function palletSuggestText(cid, palId, kind) {
    if (kind === "u3" || view === "u3") return "";
    const c = DATA.containers.find((x) => x.id === cid);
    const pal = c && c.pallets.find((x) => x.id === palId);
    if (!plannedPalletHasBoxes(c, pal)) return "";
    const sug = DATA.palletSuggest && DATA.palletSuggest[cid] && DATA.palletSuggest[cid][palId];
    if (!sug) return "";
    if (sug.loc) {
      const hand = sug.hand ? ", Mano hand position" : "";
      const near = sug.near ? ` · near shelf ${esc(sug.near)}` : "";
      return `Suggested pallet location: ${esc(sug.loc)} (empty${hand})${near}. Euro position, clearance ${Math.round(sug.clear)} cm. Suggestion only, not set in LEDSone.`;
    }
    if (sug.status === "no position: UK size") {
      return `Suggested pallet location: none. This ${esc(sug.size)} cm pallet does not fit the twin's Euro pallet positions (120 × 80 cm). Suggestion only, not set in LEDSone.`;
    }
    return `Suggested pallet location: none. Not enough empty Euro pallet positions that fit this height. Suggestion only, not set in LEDSone.`;
  }

  function palletSuggestHtml(cid, palId, kind) {
    const text = palletSuggestText(cid, palId, kind);
    return text ? `<div class="pallet-suggest">${text}</div>` : "";
  }

  function shelfStockHtml(p) {
    if (!Array.isArray(p.stock)) return "";
    const num = (n) => Number(n).toLocaleString("en-GB");
    const rows = p.stock.map((x) => {
      const loc = `<span><b>${esc(x.loc || "No shelf location")}</b></span>`;
      if (x.q === null || x.q === undefined) {
        return `<div class="shelf-stock-row"><div class="stock-line">${loc}<span class="stock-unknown">Stock now: not available in LEDSone</span></div></div>`;
      }
      const q = Number(x.q);
      let extra = "";
      if (x.cap !== null && x.cap !== undefined && Number(x.cap) > 0) {
        const free = Math.max(0, Number(x.cap) - Math.max(0, q));
        extra = `<div>Capacity: ${num(x.cap)} pcs · Free: <b>${num(free)} pcs</b></div>`;
      }
      return `<div class="shelf-stock-row"><div class="stock-line">${loc}<span class="${q < 0 ? "stock-negative" : ""}">Stock now: <b>${num(q)} pcs</b>${q < 0 ? " ⚠ negative" : ""}</span></div>${extra}</div>`;
    }).join("");
    const units = p.units && p.units.length ? p.units.map(num).join(" / ") + " pcs per box" : "";
    return `<div class="shelf-stock">
      ${rows || '<div><b>No shelf location</b> · <span class="stock-unknown">Stock now: not available in LEDSone</span></div>'}
      <div class="stock-line">${units ? `<span><b>${esc(units)}</b></span>` : ""}<span class="stock-asof">as of ${esc(DATA.stockAsOf || "")}</span></div>
    </div>`;
  }

  function u3ConfirmHtml(p, a) {
    if (!a.saved) {
      if (p.u3 > 0) {
        return `<div class="u3-confirm u3-unconfirmed">
          <span><b>Plan: ${p.u3}</b> · Not in Unit 3 van yet</span>
          <button type="button" class="u3-confirm-btn" data-act="confirm-u3">✓ Confirm Unit 3 (${p.u3})</button>
        </div>`;
      }
      return `<div class="u3-confirm">Plan: 0 · Not in Unit 3 van</div>`;
    }
    if (a.u > 0) return `<div class="u3-confirm u3-confirmed">✓ Confirmed: ${a.u} ${a.u === 1 ? "box" : "boxes"} to Unit 3 van</div>`;
    return `<div class="u3-confirm">Not in Unit 3 van (saved: 0)</div>`;
  }

  function productCard(c, p) {
    const a = productAlloc(c.id, p);
    const img = DATA.imgs[p.s] || "";
    const card = document.createElement("article");
    card.className = "pcard" + (a.full ? " full" : "");
    card.dataset.sku = p.s;

    const u3Pending = !a.saved && p.u3 > 0;
    const chips = [u3Pending
      ? `<span class="chip chip-u3 chip-ghost">Unit 3 · Plan: ${p.u3}</span>`
      : `<span class="chip chip-u3">Unit 3 · ${a.u}</span>`];
    if (!a.full) {
      if (a.shelf > 0) chips.push(`<span class="chip chip-sh">Refill · ${a.shelf}</span>`);
      if (a.pal > 0) chips.push(`<span class="chip chip-pl">Pallet · ${a.pal}</span>`);
    }

    let flow = "";
    if (a.full) {
      flow = u3Pending
        ? `<div class="full-ok u3-plan-only">Plan: full to Unit 3 — not confirmed yet</div>`
        : `<div class="full-ok">Full to Unit 3 ✓ OK</div>`;
    } else {
      const shelfLoc = p.loc.length ? `<b>${esc(p.loc.join(" / "))}</b>` : `<b>No shelf location</b>`;
      const palHtml = palletEditor(c, p, a);
      flow = `
        <div class="prow prow-sh">
          <div class="prow-head"><span class="chip chip-sh">2 · Refill (F2F3 shelf)</span>${Array.isArray(p.stock) && (p.stock.length || !p.loc.length) ? "" : `<span class="ploc">Shelf: ${shelfLoc}</span>`}</div>
          ${shelfStockHtml(p)}
          ${shelfSuggestHtml(p, a)}
          ${stepper("sh", a.shelf, "Boxes to refill")}
        </div>
        <div class="prow prow-pl">
          <div class="prow-head"><span class="chip chip-pl">3 · F2F3 pallet · ${a.pal}</span></div>
          ${palHtml}
        </div>`;
    }

    const resetRow = ticks[allocKey(c.id, p.s)];
    const by = a.saved
      ? `<div class="set-by">Set by <b>${esc(a.saved.by)}</b> · ${esc(a.saved.at)}</div>`
      : isResetRow(resetRow)
        ? `<div class="set-by plan">Plan default · Reset by <b>${esc(String(resetRow.who).slice(6))}</b> · ${esc(tickTime(resetRow))}</div>`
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
      <div class="voice-holder">${voiceCardHtml(c.id, p.s)}</div>
      <div class="chips">${chips.join("")}</div>
      <div class="prow prow-u3${u3Pending ? " u3-pending" : ""}">
        <div class="prow-head"><span class="chip chip-u3">1 · Unit 3 van</span>${p.u3p.length ? `<span class="ploc">${esc(p.u3p.join(", "))}</span>` : ""}</div>
        <div class="u3-confirm-row">${u3ConfirmHtml(p, a)}</div>
        <div class="stepper-row">
          ${stepper("u3", a.u, "Boxes to Unit 3")}
          <button type="button" class="all-btn" data-act="all">All</button>
        </div>
      </div>
      ${flow}
      <div class="pcard-foot">${by}<span class="save-holder">${allocStatusHtml(allocKey(c.id, p.s))}</span>${resetControls(c, p, changed)}</div>`;

    const imgEl = card.querySelector("img.pthumb");
    if (imgEl) imgEl.addEventListener("click", () => { $("zoomImg").src = img; $("zoomModal").classList.remove("hidden"); });
    return card;
  }

  function renderProducts(c, root) {
    let choices = $("palletChoices");
    if (!choices) {
      choices = document.createElement("datalist");
      choices.id = "palletChoices";
      document.body.appendChild(choices);
    }
    if (choices.dataset.cid !== c.id) {
      choices.innerHTML = c.pallets.filter((p) => p.kind !== "u3").map((p) => `<option value="${esc(p.id)}"></option>`).join("");
      choices.dataset.cid = c.id;
    }
    const prods = c.products || [];
    const q = query.trim().toLowerCase();
    const list = prods.filter((p) => {
      const a = productAlloc(c.id, p);
      // Keep a card in place while the user is changing it.
      const holding = allocProtected(allocKey(c.id, p.s));
      if (!holding && prodFilter === "u3" && a.u <= 0) return false;
      if (!holding && prodFilter === "bal" && a.bal <= 0) return false;
      if (prodFilter === "voice") {
        const hasDraft = [...voiceDrafts.values()].some((d) => d.cId === c.id && d.sku === p.s);
        const recHere = voiceRec && voiceRec.cId === c.id && voiceRec.sku === p.s;
        if (!productVoices(c.id, p.s).length && !hasDraft && !recHere) return false;
      }
      if (!q) return true;
      return p.s.toLowerCase().includes(q) || p.n.toLowerCase().includes(q) ||
        p.loc.some((l) => l.toLowerCase().includes(q)) || (p.bulk || "").toLowerCase().includes(q) ||
        p.pals.some((x) => x[0].toLowerCase().includes(q)) ||
        a.pallets.some((x) => x.id.toLowerCase().includes(q)) || p.u3p.some((x) => x.toLowerCase().includes(q));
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
      if (!parseAlloc(ticks[k])) resetConfirm.delete(k);
      const pa = productAlloc(c.id, p);
      const suggestionSig = [shelfSuggestHtml(p, pa), ...pa.pallets.map((x) => Number(x.n) > 0 ? palletSuggestHtml(c.id, String(x.id).trim(), x.kind) : "")];
      const sig = JSON.stringify([c.id, ticks[k] ? ticks[k].who : "", ticks[k] ? ticks[k].ms : 0, resetConfirm.has(k), suggestionSig]);
      let card = existing.get(p.s);
      if (!card || card.dataset.sig !== sig) {
        // Ignore timestamp-only changes from server confirmation when the value is the same.
        const valueSig = JSON.stringify([c.id, ticks[k] ? ticks[k].who : "", resetConfirm.has(k)]);
        if (card && card.dataset.valueSig === valueSig && document.activeElement && card.contains(document.activeElement) && document.activeElement.classList.contains("step-in")) {
          card.dataset.sig = sig;
        } else {
          const fresh = productCard(c, p);
          fresh.dataset.sig = sig;
          fresh.dataset.valueSig = valueSig;
          const restoredPlan = !parseAlloc(ticks[k]);
          if (card && !restoredPlan && document.activeElement && card.contains(document.activeElement) && document.activeElement.classList.contains("step-in")) {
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
    updateVoiceViews();
  }

  // Update a card without removing the input the user is typing in.
  function patchFocusedCard(card, fresh) {
    const active = document.activeElement;
    const sel = active.hasAttribute("data-pal") ? ".prow-pl" : active.dataset.in === "u3" ? ".prow-u3" : ".prow-sh";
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
    if (active.hasAttribute("data-in") && active.dataset.in === "u3") {
      const oldConfirm = keep.querySelector(".u3-confirm-row");
      const newConfirm = target.querySelector(".u3-confirm-row");
      if (oldConfirm && newConfirm) oldConfirm.replaceWith(newConfirm);
      keep.className = target.className;
    }
    if (active.hasAttribute("data-in")) {
      const oldShelf = keep.querySelector(".shelf-suggest");
      const newShelf = target.querySelector(".shelf-suggest");
      if (oldShelf && newShelf) oldShelf.replaceWith(newShelf);
      else if (oldShelf) oldShelf.remove();
      else if (newShelf) {
        const remaining = keep.querySelector(".stepper, .stepper-row");
        const anchor = keep.querySelector(":scope > .stepper");
        if (anchor) keep.insertBefore(newShelf, anchor);
        else keep.appendChild(newShelf);
      }
    }
    if (active.hasAttribute("data-pal")) {
      const oldRows = [...keep.querySelectorAll(".pal-edit-row")];
      const newRows = [...target.querySelectorAll(".pal-edit-row")];
      oldRows.forEach((row, i) => {
        if (!newRows[i]) return;
        const oldSug = row.querySelector(".pallet-suggest");
        const newSug = newRows[i].querySelector(".pallet-suggest");
        if (oldSug && newSug) oldSug.replaceWith(newSug);
        else if (oldSug) oldSug.remove();
        else if (newSug) row.appendChild(newSug);
      });
    }
    if (active.hasAttribute("data-pal")) {
      const oldInputs = [...keep.querySelectorAll("[data-pal]")];
      const newInputs = [...target.querySelectorAll("[data-pal]")];
      oldInputs.forEach((inp, i) => {
        if (inp !== active && newInputs[i]) inp.value = newInputs[i].value;
      });
      const oldNote = keep.querySelector(".pal-edit-note");
      const newNote = target.querySelector(".pal-edit-note");
      if (oldNote && newNote) oldNote.replaceWith(newNote);
      const oldToggle = keep.querySelector(".pal-toggle");
      const newToggle = target.querySelector(".pal-toggle");
      if (oldToggle && newToggle) oldToggle.replaceWith(newToggle);
      [...keep.querySelectorAll(".pal-type-cell")].forEach((cell, i) => {
        const next = target.querySelectorAll(".pal-type-cell")[i];
        if (next && cell.innerHTML !== next.innerHTML) cell.innerHTML = next.innerHTML;
      });
    }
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
      <div class="tot-note">${(c.products || []).length} products · ${full} full to Unit 3 · boxes · Unit 3 confirmed: ${(c.products || []).reduce((n, p) => n + confirmedU3(c, p), 0)}</div>
      <div class="voice-summary">${voiceSummaryHtml(c)}</div>`;
    bindVoiceCount();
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
    if (parseAlloc(ticks[k]) || isResetRow(ticks[k])) return `<span class="save-status save-ok">Saved ✓</span>`;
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

  function setAlloc(p, u, target, reset, cId = cid, pallets = undefined) {
    if (!ensureWho()) { render(); return; }
    const k = allocKey(cId, p.s);
    u = clampInt(u, 0, p.tot);
    const encoded = target === null ? "auto" : target === "plan" ? "plan" : String(clampInt(target, 0, p.tot - u));
    const prev = parseAlloc(ticks[k]);
    let custom = pallets !== undefined ? pallets : (prev && prev.pallets ? prev.pallets : null);
    if (pallets === undefined && custom) {
      const bal = p.tot - u;
      const refill = encoded === "auto" ? bal : Math.min(bal, encoded === "plan" ? p.sh : Number(encoded));
      custom = rebalancePallets(custom, bal - refill);
    }
    const now = Date.now();
    const payload = custom
      ? encodeURIComponent(JSON.stringify(custom.map((r) => [r.id, r.n]))).replace(/~/g, "%7E")
      : "";
    const entry = reset
      ? { who: `RESET~${who}`, at: slNow(), ms: now }
      : { who: custom ? `A3~${u}~${encoded}~${payload}~${who}` : `A2~${u}~${encoded}~${who}`, at: slNow(), ms: now };
    ticks[k] = entry;
    allocLocal.set(k, {
      entry, sku: p.s, cId, rev: ++allocRev, editedAt: now,
      status: "saving", due: reset ? now : now + 700, confirmedAt: 0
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
      const written = await allocFetch(syncUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ items: batch.map(({ k, s, entry }) => ({
          key: k, container: s.cId, pallet: "PRODUCT", sku: s.sku, dims: "", carton: 0,
          ticked: !entry.off, who: entry.who
        })) })
      });
      // The deployed server confirms only after it has written every row to the sheet.
      // Older server responses still require a read-back before showing Saved.
      const confirmed = Number(written.count) === batch.length && Number(written.ms) > 0;
      const sep = syncUrl.includes("?") ? "&" : "?";
      const remote = {};
      if (confirmed) {
        for (const b of batch) {
          if (!b.entry.off) remote[b.k] = { who: b.entry.who, at: written.at || "", ms: Number(written.ms) };
        }
      } else {
        for (const container of new Set(batch.map((b) => b.s.cId))) {
          const check = await allocFetch(`${syncUrl}${sep}container=${encodeURIComponent(container)}&_=${Date.now()}`, { cache: "no-store" });
          Object.assign(remote, check.ticks || {});
        }
      }
      let failed = false;
      for (const b of batch) {
        const s = allocLocal.get(b.k);
        if (s !== b.s || s.rev !== b.rev) continue; // a newer edit is waiting
        if (allocMatches(b.entry, remote[b.k])) {
          s.status = "saved";
          s.confirmedAt = Date.now();
          s.serverMs = Number((remote[b.k] && remote[b.k].ms) || written.ms) || 0;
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
    if (act === "confirm-u3") {
      if (!a.saved && p.u3 > 0) setAlloc(p, p.u3, "plan", false, c.id);
    }
    else if (act === "u3+") changeUnit(p, a.u + 1);
    else if (act === "u3-") changeUnit(p, a.u - 1);
    else if (act === "all") {
      if (!a.saved && p.tot > 0 && a.u === p.tot) setAlloc(p, p.tot, "plan", false, c.id);
      else changeUnit(p, p.tot);
    }
    else if (act === "sh+") changeRefill(p, a.shelf + 1);
    else if (act === "sh-") changeRefill(p, a.shelf - 1);
    else if (act === "reset" || act === "reset-no" || act === "reset-yes") {
      const k = allocKey(c.id, p.s);
      const active = document.activeElement;
      if (active && card.contains(active) && active.matches("input")) active.blur();
      if (act === "reset") {
        if (parseAlloc(ticks[k])) resetConfirm.add(k);
        render();
      } else if (act === "reset-no") {
        resetConfirm.delete(k);
        render();
      } else if (resetConfirm.has(k)) {
        resetConfirm.delete(k);
        setAlloc(p, p.u3, null, true);
      }
    }
    else if (act === "pal-toggle") {
      const key = c.id + "|" + p.s;
      const open = !expandedPallets.has(key);
      if (open) expandedPallets.add(key);
      else expandedPallets.delete(key);
      const fresh = productCard(c, p);
      const rows = [...card.querySelectorAll(".pal-edit-row")];
      const freshRows = [...fresh.querySelectorAll(".pal-edit-row")];
      rows.forEach((row, i) => {
        if (freshRows[i]) row.classList.toggle("pal-collapsed", freshRows[i].classList.contains("pal-collapsed"));
      });
      const freshToggle = fresh.querySelector(".pal-toggle");
      if (freshToggle) btn.replaceWith(freshToggle);
      return;
    }
    else if (act === "pal-add") {
      const rows = editablePallets(a);
      if (!rows.length || rows.length >= 20) return;
      if (rows.length >= 2) expandedPallets.add(c.id + "|" + p.s);
      const sum = rows.reduce((t, r) => t + r.n, 0);
      let n = Math.max(0, a.pal - sum);
      if (!n) {
        let largest = 0;
        rows.forEach((r, i) => { if (r.n > rows[largest].n) largest = i; });
        if (rows[largest].n >= 2) {
          n = Math.floor(rows[largest].n / 2);
          rows[largest].n -= n;
        }
      }
      rows.push({ id: "", n });
      savePallets(p, rows);
      const updated = [...document.querySelectorAll(".pcard")].find((el) => el.dataset.sku === p.s);
      const fields = updated ? updated.querySelectorAll('[data-pal="id"]') : [];
      if (fields.length) fields[fields.length - 1].focus();
    }
    else if (act === "pal-remove") {
      const rows = editablePallets(a);
      const i = Number(btn.dataset.index);
      if (rows.length <= 1 || !rows[i]) return;
      const [removed] = rows.splice(i, 1);
      rows[Math.max(0, i - 1)].n += removed.n;
      savePallets(p, rows);
    }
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
    } else {
      if (bar.nextElementSibling !== controls) bar.parentNode.insertBefore(controls, bar.nextElementSibling);
    }
    controls.classList.remove("stuck");
    controls.style.removeProperty("top");
  }

  function updateFilterToggle() {
    const open = !$("filterPanel").classList.contains("hidden");
    const active = [];
    if (view === "products" && prodFilter !== "all") {
      active.push({ u3: "Has Unit 3", bal: "Has balance", voice: "Has voice note" }[prodFilter] || "Filter");
    }
    if (view === "f2" && f2Type !== "all") {
      active.push({ refill: "Shelf refill", euro: "Euro refill", uk: "UK pallet" }[f2Type] || "Filter");
    }
    if (view !== "final" && query.trim()) active.push('"' + query.trim() + '"');
    if (view !== "products" && view !== "final" && palFilter !== "ALL") active.push(palFilter);
    $("filterToggle").textContent = "🔍 Filter / Search" + (active.length ? " · " + active.join(" · ") : "") + (open ? "  ▴" : "  ▾");
    $("filterToggle").setAttribute("aria-expanded", open ? "true" : "false");
    $("filterToggle").classList.toggle("has-filter", active.length > 0);
  }

  function renderSummary(c) {
    const u3 = unit3Pallets(c);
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
    document.querySelector(".controls").classList.toggle("hidden", view === "final");

    for (const btn of $("viewSeg").querySelectorAll("button")) {
      btn.classList.toggle("active", btn.dataset.v === view);
    }
    for (const btn of $("f2Seg").querySelectorAll("button")) {
      btn.classList.toggle("active", btn.dataset.t === f2Type);
    }

    const pool = view === "u3"
      ? unit3Pallets(c)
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
    const whoBtn = $("whoBtn");
    whoBtn.innerHTML = who
      ? `<span class="who-name">${esc(who)}</span><span class="who-switch"> · Switch name</span><span class="who-switch-short"> ⇄</span>`
      : `<span class="who-name">Choose your name</span>`;
    whoBtn.title = who ? `${who} · Switch name` : "Choose your name";
    whoBtn.setAttribute("aria-label", who ? `${who} · Switch name` : "Choose your name");
    if (view === "products") renderProductSummary(c);
    else renderSummary(c);
    renderControls(c);
    placeControls();
    updateFilterToggle();

    const root = $("content");
    if (view === "products") {
      renderProducts(c, root);
      return;
    }
    const openFinal = new Set([...root.querySelectorAll("details.fin-pal[open]")].map((d) => d.dataset.finalKey));
    root.innerHTML = "";

    if (view === "final") {
      renderFinal(c, root);
      for (const d of root.querySelectorAll("details.fin-pal")) {
        if (openFinal.has(d.dataset.finalKey)) d.open = true;
      }
      return;
    }
    if (view === "f2") {
      const assigned = assignedPalletSection(c);
      if (assigned) root.appendChild(assigned);
    }

    const pool = view === "u3"
      ? unit3Pallets(c)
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

    if (view === "u3" && !pool.length) {
      root.innerHTML = `<div class="stat-card u3-empty">${U3_EMPTY}</div>`;
      return;
    }
    if (!shown.length) {
      if (!root.querySelector(".assigned-pallets")) root.innerHTML = `<div class="stat-card">No matching items for "${esc(query)}".</div>`;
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
          ${palletSuggestHtml(c.id, pal.id, pal.kind)}
          <div class="pallet-meta">
            <b>${done} / ${pal.boxes}</b> cartons ticked · ${pal.pcs.toLocaleString()} pcs ·
            ${pal.adjusted
              ? `Weight about ${pal.kg.toFixed(1)} kg · Confirmed boxes from Products`
              : `Final height <b>${pal.h.toFixed(2)} m</b> incl. pallet · ${pal.kg.toFixed(1)} kg · ${esc(pal.size)} mm · Layers: ${esc(pal.lays)} cm`}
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
            ${view === "f2" && assignedLineText(c, ln.s) ? `<div class="assigned-inline">Entered pallet no.: <b>${assignedLineText(c, ln.s)}</b></div>` : ""}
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
    const finalPallets = visiblePallets(c);
    const hasU3 = finalPallets.some((p) => p.kind === "u3");
    const box = document.createElement("div");
    box.className = "pallet final-summary";
    box.innerHTML = `
      <div class="pallet-head">
        <div class="pallet-title">Final Summary — ${esc(c.label)}</div>
        <div class="pallet-meta">${finalPallets.length} pallets total</div>${hasU3 ? "" : `<div class="pallet-meta u3-empty">Unit 3 van: ${U3_EMPTY}</div>`}
      </div>
      <div class="tbl-wrap">
        <table class="final-table">
          <thead>
            <tr>
              <th>Pallet</th><th>Type</th><th>Supplier(s)</th>
              <th class="num">Boxes</th><th class="num">Pieces</th>
              <th class="num">Final Height</th><th class="num">Weight</th><th class="num">Ticked</th>
            </tr>
          </thead>
          <tbody>
            ${finalPallets.map((p) => {
              const d = palletTickedCount(p);
              return `<tr>
                <td class="final-first" data-label="Pallet"><b>${esc(p.id)}</b></td>
                <td data-label="Type"><span class="pill-type pill-${p.kind}">${KIND_LABEL[p.kind]}</span></td>
                <td class="final-wide" data-label="Supplier">${esc(p.sup)}</td>
                <td class="num" data-label="Boxes">${p.boxes}</td>
                <td class="num" data-label="Pieces">${p.pcs.toLocaleString()}</td>
                <td class="num" data-label="Height">${palletHeight(p)}</td>
                <td class="num" data-label="Weight">${p.kg.toFixed(1)} kg</td>
                <td class="num" data-label="Ticked" style="font-weight:700;color:${d === p.boxes ? "var(--green)" : "inherit"}">${d} / ${p.boxes}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
    const assigned = assignedPalletSection(c);
    if (assigned) root.appendChild(assigned);
    root.appendChild(box);

    for (const p of finalPallets) {
      const d = palletTickedCount(p);
      const det = document.createElement("details");
      det.className = "fin-pal";
      det.dataset.finalKey = c.id + "|" + p.id;
      det.innerHTML = `
        <summary>${esc(p.id)} — ${KIND_LABEL[p.kind]} (${d}/${p.boxes} ticked · ${p.h === null ? "height —" : p.h.toFixed(2) + " m"} · ${esc(p.sup)})</summary>
        ${palletSuggestHtml(c.id, p.id, p.kind)}
        <div class="tbl-wrap">
          <table class="final-table">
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
                  <td class="final-first"><div class="fin-sku">${skuWithImage(ln.s, `<div class="fin-desc">${esc(ln.n || "")}</div>`)}</div></td>
                  <td class="num" data-label="Ctn">${ln.c}</td>
                  <td class="num" data-label="Pcs">${ln.q.toLocaleString()}</td>
                  <td data-label="Box (cm)">${esc(ln.d)}</td>
                  <td data-label="Layers">${esc(ln.l)}</td>
                  <td class="final-loc" data-label="Location">${esc(ln.loc || "—")}${assignedLineText(c, ln.s) ? `<div class="assigned-inline">Entered pallet no.: <b>${assignedLineText(c, ln.s)}</b></div>` : ""}</td>
                  <td class="num" data-label="Ticked" style="font-weight:700;color:${k === ln.c ? "var(--green)" : "inherit"}">${k} / ${ln.c}</td>
                  <td data-label="Who">${esc([...whos].join(", ") || "—")}</td>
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

    setTimeout(refreshOtherVoiceCounts, 1500);
    setInterval(refreshOtherVoiceCounts, 60000);
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(pollRemote, CFG.POLL_MS || 15000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pollRemote(); });

    // Show the picker before drawing the pallets so it is always presented.
    if (!who) openNameModal();
    render();
  }

  async function loadData() {
    try {
      const res = await fetch("./data.json?v=20270101-1000", { cache: "no-cache" });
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
  const PAGE_VERSION = "20270101-1000";
  let checkingVersion = false;
  async function checkVersion() {
    if (checkingVersion) return;
    checkingVersion = true;
    try {
      const res = await fetch("./version.json?_=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const info = await res.json();
      const unsaved = [...allocLocal.values()].some((s) => s.status !== "saved");
      if (info.version && info.version !== PAGE_VERSION && !unsaved && !editingProduct() && !voiceBusy()) {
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
    voiceOtherCounts.set(cid, containerVoices(cid).length);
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

  $("filterToggle").addEventListener("click", () => {
    $("filterPanel").classList.toggle("hidden");
    updateFilterToggle();
  });

  $("prodSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    prodFilter = b.dataset.p;
    render();
  });
  $("content").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-zoom-sku]");
    if (!btn) return;
    const sku = btn.dataset.zoomSku;
    const img = DATA && DATA.imgs[sku];
    if (!img) return;
    $("zoomImg").src = img;
    $("zoomImg").alt = sku;
    $("zoomModal").classList.remove("hidden");
  });
  $("content").addEventListener("click", onProductAction);
  $("content").addEventListener("click", onVoiceClick);
  window.addEventListener("beforeunload", (e) => {
    if (voiceBusy() || [...allocLocal.values()].some((s) => s.status !== "saved")) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  $("content").addEventListener("input", onProductInput);
  $("content").addEventListener("input", onPalletInput);
  $("content").addEventListener("change", (e) => {
    const inp = e.target.closest('input[data-pal="n"]');
    if (inp) onPalletInput(e);
  });
  $("content").addEventListener("change", onProductInput);
  $("content").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input[data-in], input[data-pal]")) e.target.blur();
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
