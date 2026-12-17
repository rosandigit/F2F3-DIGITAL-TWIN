// Week view: "Download PDF" for the Unit 3 / F2&F3 week task table.
// jsPDF + jspdf-autotable are loaded from jsDelivr the first time the button is used.

const JSPDF_URL = "https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js";
const AUTOTABLE_URL = "https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

let libsPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-pdf-lib="' + src + '"]');
    if (existing && existing.dataset.loaded === "1") { resolve(); return; }
    const script = existing || document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.pdfLib = src;
    script.onload = () => { script.dataset.loaded = "1"; resolve(); };
    script.onerror = () => { script.remove(); reject(new Error("Could not load " + src)); };
    if (!existing) document.head.appendChild(script);
  });
}

export function loadPdfLibs() {
  if (!libsPromise) {
    libsPromise = loadScript(JSPDF_URL)
      .then(() => loadScript(AUTOTABLE_URL))
      .then(() => {
        const JsPDF = window.jspdf && window.jspdf.jsPDF;
        if (!JsPDF || typeof JsPDF.API.autoTable !== "function") throw new Error("PDF library not ready");
        return JsPDF;
      })
      .catch((error) => { libsPromise = null; throw error; });
  }
  return libsPromise;
}

function fileRange(range) {
  if (!range) return "";
  const s = range.start;
  const e = range.end;
  const left = s.getUTCDate() + MONTHS[s.getUTCMonth()] + s.getUTCFullYear();
  if (s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()) {
    return s.getUTCDate() + "-" + e.getUTCDate() + MONTHS[e.getUTCMonth()] + e.getUTCFullYear();
  }
  return left + "-" + e.getUTCDate() + MONTHS[e.getUTCMonth()] + e.getUTCFullYear();
}

export function pdfFileName(site, range, tabName) {
  const siteBit = site.id === "u3" ? "Unit3" : site.id === "f2" ? "F2F3" : String(site.label || "Site").replace(/[^A-Za-z0-9]/g, "");
  const rangeBit = fileRange(range) || String(tabName || "week").replace(/[^A-Za-z0-9]+/g, "-");
  return "LEDSone-" + siteBit + "-" + rangeBit + ".pdf";
}

// model: { title, draft, notes: [..], siteLabel, head: [{ text, sub, tone }], rows: [[{ text, tone } | { text, tone }...]] }
export function buildWeekPdf(JsPDF, model) {
  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 8;

  let y = margin + 4;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(20, 33, 61);
  const title = model.siteLabel + "  -  " + model.title;
  doc.text(title, margin, y);
  if (model.draft) {
    const tw = doc.getTextWidth(title);
    doc.setFontSize(10);
    const label = "Draft";
    const bw = doc.getTextWidth(label) + 6;
    doc.setFillColor(255, 225, 199);
    doc.roundedRect(margin + tw + 4, y - 4.6, bw, 6, 3, 3, "F");
    doc.setTextColor(138, 61, 0);
    doc.text(label, margin + tw + 7, y - 0.3);
  }
  y += 5;
  if (model.notes && model.notes.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(90, 80, 70);
    for (const note of model.notes) {
      const lines = doc.splitTextToSize(note, pageW - margin * 2);
      doc.text(lines, margin, y);
      y += lines.length * 3.6;
    }
  }
  y += 1;

  const head = [[
    { content: "Task", styles: { halign: "left" } },
    ...model.head.map((h) => ({
      content: h.sub ? h.text + "\n" + h.sub : h.text,
      styles: h.tone === "holiday" ? { fillColor: [255, 243, 204], textColor: [122, 78, 0] }
        : h.tone === "half" ? { fillColor: [255, 248, 228], textColor: [122, 78, 0] } : {},
    })),
  ]];
  const body = model.rows.map((row) => row.map((cell, index) => ({
    content: cell.text,
    styles: {
      ...(index === 0 ? { fontStyle: "bold", halign: "left", textColor: [20, 33, 61] } : {}),
      ...(cell.tone === "holiday" ? { fillColor: [255, 243, 204], textColor: [122, 78, 0] } : {}),
      ...(cell.tone === "leave" || cell.tone === "off" ? { fillColor: [238, 234, 230], textColor: [92, 83, 76], fontStyle: "bold" } : {}),
    },
  })));

  const dayCount = model.head.length || 1;
  const taskW = 52;
  const dayW = (pageW - margin * 2 - taskW) / dayCount;
  const columnStyles = { 0: { cellWidth: taskW } };
  for (let i = 1; i <= dayCount; i++) columnStyles[i] = { cellWidth: dayW };

  doc.autoTable({
    head,
    body,
    startY: y,
    margin: { left: margin, right: margin, top: margin, bottom: margin + 4 },
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: {
      font: "helvetica",
      fontSize: 9,
      cellPadding: 1.6,
      overflow: "linebreak",
      valign: "middle",
      halign: "left",
      lineColor: [214, 206, 194],
      lineWidth: 0.2,
      textColor: [30, 30, 30],
    },
    headStyles: { fillColor: [247, 241, 230], textColor: [20, 33, 61], fontStyle: "bold", valign: "middle" },
    columnStyles,
    didDrawPage: (data) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(120, 110, 100);
      const pages = doc.internal.getNumberOfPages();
      doc.text("LEDSone staff rota", margin, pageH - 4);
      doc.text("Page " + data.pageNumber + " of " + pages, pageW - margin, pageH - 4, { align: "right" });
    },
  });
  return doc;
}

// Save the PDF. iPhone/iPad Safari ignores the download attribute, so open the PDF there for saving/sharing.
export function savePdf(doc, filename) {
  const ua = navigator.userAgent || "";
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (iOS) {
    const blob = doc.output("blob");
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, "_blank");
    if (!opened) window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  doc.save(filename);
}
