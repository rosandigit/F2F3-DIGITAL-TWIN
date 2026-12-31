// Packlist Price Desk — Shared Staff Decisions Sync (Google Apps Script)
// Bound to Google Sheet: "Packlist Price Desk decisions"
// https://docs.google.com/spreadsheets/d/1dnta3ajqQyJF-wZF4mOh52U0S2imZqdvy36j2pq2D6M/edit
//
// Setup (one-time, ~1 minute):
// 1. Open the sheet -> Extensions -> Apps Script.
// 2. Replace the default Code.gs contents with this file and Save.
// 3. Click Deploy -> New deployment -> Type: Web app:
//      Description: Packlist Price Desk Sync
//      Execute as: Me
//      Who has access: Anyone
// 4. Authorize when prompted, then copy the Web app URL (ends in /exec).
// 5. Paste that URL into the "Connect Sheet Sync" button on the Price Desk page
//    (or pass it to build.py --sync-url "<URL>" so every staff member gets it automatically).

var SHEET_NAME = "Decisions";
var HEADER = [
  "Timestamp",
  "Order no",
  "Line id",
  "SKU(s)",
  "Recommendation",
  "Rule text",
  "Numbers",
  "Answer",
  "Reason",
  "Note",
  "Kind",
  "Record",
  "Staff"
];

function getSheet() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]).setFontWeight("bold");
    sh.setFrozenRows(1);
  } else {
    // Ensure column M header ("Staff") exists without altering existing A:L headers
    var m1 = String(sh.getRange(1, 13).getValue() || "").trim();
    if (!m1) sh.getRange(1, 13).setValue("Staff").setFontWeight("bold");
  }
  return sh;
}

function slTimestamp(d) {
  return Utilities.formatDate(d || new Date(), "Asia/Colombo", "yyyy-MM-dd HH:mm") + " SL";
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var sh = getSheet();
    var last = sh.getLastRow();
    var out = [];
    if (last > 1) {
      var cols = Math.max(13, sh.getLastColumn());
      var rows = sh.getRange(2, 1, last - 1, cols).getDisplayValues();
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var kind = String(r[10] || "").trim();
        var rec = String(r[11] || "").trim();
        if (kind.toUpperCase() === "TEST" || rec.toUpperCase() === "TEST") continue;
        if (!r[1] && !r[2]) continue;
        out.push({
          timestamp: String(r[0] || ""),
          orderNo: String(r[1] || ""),
          lineId: String(r[2] || ""),
          skus: String(r[3] || ""),
          recommendation: String(r[4] || ""),
          rule: String(r[5] || ""),
          numbers: String(r[6] || ""),
          answer: String(r[7] || ""),
          reason: String(r[8] || ""),
          note: String(r[9] || ""),
          kind: kind || "decision",
          record: rec,
          staff: String(r[12] || "")
        });
      }
    }
    return jsonOut({ ok: true, decisions: out, serverMs: Date.now() });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var body = JSON.parse(raw);
    var items = Array.isArray(body.items) ? body.items : [body];
    var sh = getSheet();
    var ts = slTimestamp(new Date());
    var toAppend = [];
    var saved = [];

    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var stamp = String(it.timestamp || ts);
      var row = [
        stamp,
        String(it.orderNo || ""),
        String(it.lineId || ""),
        String(it.skus || ""),
        String(it.recommendation || ""),
        String(it.rule || ""),
        String(it.numbers || ""),
        String(it.answer || ""),
        String(it.reason || ""),
        String(it.note || ""),
        String(it.kind || "decision"),
        String(it.record || ""),
        String(it.staff || "")
      ];
      toAppend.push(row);
      saved.push({
        timestamp: row[0],
        orderNo: row[1],
        lineId: row[2],
        skus: row[3],
        recommendation: row[4],
        rule: row[5],
        numbers: row[6],
        answer: row[7],
        reason: row[8],
        note: row[9],
        kind: row[10],
        record: row[11],
        staff: row[12]
      });
    }

    if (toAppend.length > 0) {
      sh.getRange(sh.getLastRow() + 1, 1, toAppend.length, HEADER.length).setValues(toAppend);
    }
    return jsonOut({ ok: true, count: toAppend.length, saved: saved, serverMs: Date.now() });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
