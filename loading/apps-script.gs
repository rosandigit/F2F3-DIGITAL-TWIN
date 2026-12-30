// UK Containers — Unit 3 & F2F3 Pallet Loading (Shared Tick Sync)
// Paste into Extensions -> Apps Script on "UK Containers — Pallet Loading Ticks"
// Then Deploy -> New deployment -> Web app:
//   Execute as: Me
//   Who has access: Anyone
// Copy the Web app URL (ends in /exec) and paste it into loading/config.js (SYNC_URL)
// or into the "Connect shared sync" box on the loading page.

var TICKS_SHEET = "Ticks";
var HEADER = ["Key", "Container", "Pallet", "SKU", "Dims", "Carton", "Ticked", "Who", "Time (SL)", "UpdatedMs"];

function getSheet() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(TICKS_SHEET);
  if (!sh) sh = ss.insertSheet(TICKS_SHEET);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]).setFontWeight("bold");
  }
  return sh;
}

function slTime(d) {
  return Utilities.formatDate(d, "Asia/Colombo", "dd MMM HH:mm");
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var sh = getSheet();
  var last = sh.getLastRow();
  var filterC = (e && e.parameter && e.parameter.container) ? String(e.parameter.container) : "";
  var ticks = {};
  if (last > 1) {
    var rows = sh.getRange(2, 1, last - 1, HEADER.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var key = String(r[0] || "");
      if (!key) continue;
      if (filterC && String(r[1]) !== filterC) continue;
      if (r[6] === true || String(r[6]).toUpperCase() === "TRUE") {
        ticks[key] = {
          who: String(r[7] || ""),
          at: String(r[8] || ""),
          ms: Number(r[9] || 0)
        };
      }
    }
  }
  return jsonOut({ ok: true, ticks: ticks, serverMs: Date.now() });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var body = JSON.parse(raw);
    var items = Array.isArray(body.items) ? body.items : [body];
    var sh = getSheet();
    var last = sh.getLastRow();
    var idxByKey = {};
    if (last > 1) {
      var keys = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < keys.length; i++) {
        var k = String(keys[i][0] || "");
        if (k) idxByKey[k] = i + 2;
      }
    }
    var now = new Date();
    var nowMs = now.getTime();
    var nowStr = slTime(now);
    var toAppend = [];

    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      if (!it || !it.key) continue;
      var key = String(it.key);
      var rowVal = [
        key,
        String(it.container || ""),
        String(it.pallet || ""),
        String(it.sku || ""),
        String(it.dims || ""),
        Number(it.carton || 1),
        Boolean(it.ticked),
        String(it.who || ""),
        nowStr,
        nowMs
      ];
      if (idxByKey[key]) {
        sh.getRange(idxByKey[key], 1, 1, HEADER.length).setValues([rowVal]);
      } else {
        toAppend.push(rowVal);
        idxByKey[key] = last + toAppend.length;
      }
    }
    if (toAppend.length > 0) {
      sh.getRange(last + 1, 1, toAppend.length, HEADER.length).setValues(toAppend);
    }
    return jsonOut({ ok: true, count: items.length, at: nowStr, ms: nowMs });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}
