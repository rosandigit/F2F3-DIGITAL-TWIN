const TICK_STORE = "ledsone-rota-courier-ticks";

export const COURIERS = [
  { id: "DHL", name: "DHL", collect: "10:00", ready: "9:30", collectMin: 10 * 60, readyMin: 9 * 60 + 30 },
  { id: "UPS", name: "UPS", collect: "12:00", ready: "11:30", collectMin: 12 * 60, readyMin: 11 * 60 + 30 },
  { id: "DPD", name: "DPD", collect: "14:00", ready: "13:30", collectMin: 14 * 60, readyMin: 13 * 60 + 30 },
  { id: "Amazon", name: "Amazon", collect: "15:00", ready: "14:30", collectMin: 15 * 60, readyMin: 14 * 60 + 30 },
  { id: "Royal Mail", name: "Royal Mail", collect: "15:30", ready: "15:00", collectMin: 15 * 60 + 30, readyMin: 15 * 60 },
  { id: "Evri", name: "Evri", collect: "15:45", ready: "15:15", collectMin: 15 * 60 + 45, readyMin: 15 * 60 + 15 },
];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

export function checklistFor(iso) {
  const half = iso === "2026-12-24" || iso === "2026-12-31";
  return { half, rows: COURIERS.filter((courier) => !half || courier.collectMin <= 13 * 60) };
}

export function londonNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type)?.value || "";
  return {
    iso: `${pick("year")}-${pick("month")}-${pick("day")}`,
    minutes: Number(pick("hour")) * 60 + Number(pick("minute")),
    label: `${pick("hour")}:${pick("minute")}`,
  };
}

export function rowTone(courier, iso, now = new Date(), ticked = false) {
  if (ticked) return "done";
  const london = londonNow(now);
  if (london.iso > iso || (london.iso === iso && london.minutes >= courier.readyMin)) return "late";
  if (london.iso === iso && london.minutes >= courier.readyMin - 15) return "soon";
  return "wait";
}

export function tickKey(iso, siteId, courier) {
  return `${iso}|${siteId}|${courier}`;
}

export function readTicks() {
  try {
    const data = JSON.parse(globalThis.localStorage?.getItem(TICK_STORE) || "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

export function writeTicks(ticks) {
  globalThis.localStorage?.setItem(TICK_STORE, JSON.stringify(ticks));
}

export function applyTick(dataset, personName, now = new Date()) {
  const iso = dataset.date || "";
  const siteId = dataset.site || "";
  const courier = dataset.courier || "";
  const key = tickKey(iso, siteId, courier);
  const ticks = readTicks();
  if (ticks[key]) {
    delete ticks[key];
    writeTicks(ticks);
    return { cleared: true, iso, siteId, site: dataset.siteLabel || "", courier, name: personName || "Staff", status: "Cleared" };
  }
  const name = personName || "Staff";
  const at = londonNow(now).label;
  ticks[key] = { name, at, status: "Ready" };
  writeTicks(ticks);
  return { cleared: false, iso, siteId, site: dataset.siteLabel || "", courier, name, at, status: "Ready" };
}

export function checklistHtml({ iso, siteId, siteLabel, now = new Date(), compact = false }) {
  if (!iso || !siteId) return "";
  const { half, rows } = checklistFor(iso);
  const ticks = readTicks();
  const items = rows.map((courier) => {
    const saved = ticks[tickKey(iso, siteId, courier.id)];
    const tone = rowTone(courier, iso, now, Boolean(saved));
    const status = saved
      ? `${esc(saved.name)} · ${esc(saved.at)}`
      : tone === "late" ? "Not ready" : tone === "soon" ? "Due soon" : "";
    return `<li class="courier-row ${tone}">
      <div class="courier-copy">
        <strong>${esc(courier.name)}</strong>
        <span>Collection ${courier.collect}</span>
        <span>Ready by ${courier.ready}</span>
        ${status ? `<em>${status}</em>` : ""}
      </div>
      <button type="button" class="tick-btn ${tone}" data-action="tick" data-date="${esc(iso)}" data-site="${esc(siteId)}" data-site-label="${esc(siteLabel)}" data-courier="${esc(courier.id)}" aria-pressed="${saved ? "true" : "false"}">${saved ? "Finished ✓" : "Ready / finished ✓"}</button>
    </li>`;
  }).join("");
  return `<section class="courier-card${compact ? " compact" : ""}" data-courier-card="${esc(siteId)}">
    <h3>Courier collection</h3>
    <p class="courier-site">${esc(siteLabel)}</p>
    ${half ? `<p class="half-note">Half day – check collection times</p>` : ""}
    <ul>${items}</ul>
  </section>`;
}

export function pullCourierTicks(scriptUrl, iso) {
  const script = String(scriptUrl || "").trim();
  if (!script || !iso || typeof document === "undefined") return Promise.resolve([]);
  return new Promise((resolve) => {
    const callback = `rotaTicks_${Math.random().toString(36).slice(2)}`;
    const el = document.createElement("script");
    const timer = setTimeout(() => finish([]), 8000);
    function finish(rows) {
      clearTimeout(timer);
      el.remove();
      try { delete window[callback]; } catch { window[callback] = undefined; }
      resolve(Array.isArray(rows) ? rows : []);
    }
    window[callback] = (payload) => finish(payload && payload.ticks);
    el.onerror = () => finish([]);
    const join = script.includes("?") ? "&" : "?";
    el.src = `${script}${join}action=ticks&date=${encodeURIComponent(iso)}&callback=${callback}`;
    document.head.append(el);
  });
}

export function mergeServerTicks(iso, rows) {
  const ticks = readTicks();
  let changed = false;
  for (const row of rows || []) {
    if (!row || row.date !== iso || !row.siteId || !row.courier) continue;
    const key = tickKey(iso, row.siteId, row.courier);
    if (row.status === "Cleared") {
      if (ticks[key]) {
        delete ticks[key];
        changed = true;
      }
      continue;
    }
    const next = { name: row.name || "Staff", at: row.tickedAt || row.at || "", status: "Ready" };
    const prev = ticks[key];
    if (!prev || prev.name !== next.name || prev.at !== next.at) {
      ticks[key] = next;
      changed = true;
    }
  }
  if (changed) writeTicks(ticks);
  return changed;
}

export async function postCourierTick(scriptUrl, payload) {
  const script = String(scriptUrl || "").trim();
  if (!script || !payload) return;
  await fetch(script, {
    method: "POST",
    mode: "no-cors",
    cache: "no-store",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ kind: "tick", ...payload }),
  });
}
