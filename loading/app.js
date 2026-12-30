(() => {
  const CFG = window.LOADING_CONFIG || {};
  const LS_PWD = "ukload_pwd_v1";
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
  let view = "u3"; // u3 | f2 | final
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

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function decryptPayload(enc, password) {
    const salt = b64ToBytes(enc.salt);
    const iv = b64ToBytes(enc.iv);
    const ct = b64ToBytes(enc.ct);
    const keyMat = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]
    );
    const aesKey = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: enc.iter || 100000, hash: "SHA-256" },
      keyMat, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
    );
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, ct);
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function cartonKey(cId, pId, ln, num) {
    return `${cId}|${pId}|${ln.s}|${ln.d}|${num}`;
  }

  function loadLocalState() {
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
    try {
      const sep = syncUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${syncUrl}${sep}container=${encodeURIComponent(cid)}&_=${Date.now()}`, {
        method: "GET", cache: "no-store"
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || !data.ok) throw new Error(data && data.error || "Bad response");
      // Replace ticks for current container with authoritative remote state
      const prefix = cid + "|";
      for (const k of Object.keys(ticks)) {
        if (k.startsWith(prefix)) delete ticks[k];
      }
      for (const [k, v] of Object.entries(data.ticks || {})) {
        ticks[k] = v;
      }
      saveLocalTicks();
      lastSyncStr = slNow().slice(-5);
      setSyncBadge("live", `Live ✓ ${lastSyncStr}`);
      render();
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
    renderSummary(c);
    renderControls(c);

    const root = $("content");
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
            btn.title = `${info.who} · ${info.at}`;
            logParts.push(`#${n} ${info.who} (${info.at})`);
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
    loadLocalState();
    cid = DATA.containers[0].id;

    const sel = $("containerSel");
    sel.innerHTML = DATA.containers.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
    sel.value = cid;

    $("sheetLinkModal").href = CFG.SHEET_URL || "#";
    $("sheetLinkBanner").href = CFG.SHEET_URL || "#";

    $("lockScreen").classList.add("hidden");
    $("app").classList.remove("hidden");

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

  async function tryUnlock(password, save) {
    const errEl = $("lockErr");
    errEl.classList.add("hidden");
    $("unlockBtn").disabled = true;
    $("unlockBtn").textContent = "Unlocking...";
    try {
      const res = await fetch("./data.enc.json?v=20261230-0953", { cache: "no-cache" });
      if (!res.ok) throw new Error("Could not load encrypted data");
      const enc = await res.json();
      const payload = await decryptPayload(enc, password);
      if (save) lsSet(LS_PWD, password);
      else lsDel(LS_PWD);
      try {
        startApp(payload);
      } catch (startErr) {
        console.error(startErr);
        errEl.textContent = "The page could not finish loading. Please reload.";
        errEl.classList.remove("hidden");
      }
    } catch (e) {
      errEl.textContent = "Wrong password. Please enter the same password used for the F2F3 Digital Twin page and try again.";
      errEl.classList.remove("hidden");
      lsDel(LS_PWD);
    } finally {
      $("unlockBtn").disabled = false;
      $("unlockBtn").textContent = "Unlock";
    }
  }

  // Wire events
  $("unlockBtn").addEventListener("click", () => {
    const p = $("pwdInput").value;
    if (!p) {
      $("lockErr").textContent = "Please enter the password.";
      $("lockErr").classList.remove("hidden");
      return;
    }
    tryUnlock(p, $("rememberPwd").checked);
  });
  $("pwdInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("unlockBtn").click();
  });
  $("lockBtn").addEventListener("click", () => {
    lsDel(LS_PWD);
    location.reload();
  });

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
    if (e.persisted && DATA && !lsGet(LS_WHO, "")) {
      who = "";
      openNameModal();
      render();
    }
  });

  // Auto-unlock if remembered
  const savedPwd = lsGet(LS_PWD, "");
  if (savedPwd) {
    $("pwdInput").value = savedPwd;
    tryUnlock(savedPwd, true);
  }
})();
