// LEDSone Staff Rota — voice issue recording receiver (Google Apps Script web app).
// Deploy as manoranjanidigitweblanka@gmail.com:
//   1. Open "LEDSone staff issue responses" (1cHssyXSbcrjrNeSMPI_roTJNpqK8LfkslAF-XNY2r5U)
//      or script.google.com -> New project.
//   2. Paste this file, save, and run setupFolder() once to approve Drive + Sheets permissions
//      and create/share the recordings folder.
//   3. Deploy -> New deployment -> Web app:
//        Execute as: Me (manoranjanidigitweblanka@gmail.com)
//        Who has access: Anyone
//   4. Copy the /exec URL into staff-rota/config.js as ISSUES_AUDIO_URL.

var RESPONSES_SHEET_ID = "1cHssyXSbcrjrNeSMPI_roTJNpqK8LfkslAF-XNY2r5U";
var RESPONSES_TAB = "Form Responses 1";
var AUDIO_FOLDER_NAME = "LEDSone staff issue recordings";
var SHARE_EDITOR_EMAIL = "akalikadigit@gmail.com";
var ISSUE_ID_COL = 7;   // Column G: Issue id
var RECORDING_COL = 13; // Column M: Recording
var MAX_AUDIO_BYTES = 8 * 1024 * 1024;

function setupFolder() {
  var folder = getOrCreateAudioFolder();
  var sheet = responsesSheet();
  ensureRecordingHeader(sheet);
  Logger.log("Folder URL: " + folder.getUrl() + " | Folder ID: " + folder.getId());
  return { folderId: folder.getId(), folderUrl: folder.getUrl() };
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var payload;
  if (params.action === "backfill") {
    payload = { ok: true, linked: backfillRecordingLinks() };
  } else if (params.action === "taskTicks") {
    payload = { ok: true, ticks: latestTaskTicks(String(params.name || "")) };
  } else if (params.action === "rotaEditSupport") {
    payload = { ok: true, rotaEdit: ROTA_EDIT_VERSION, finalWeeks: ROTA_EDIT_FINAL_WEEKS };
  } else {
    payload = { ok: true, service: "LEDSone staff issue recordings" };
  }
  var callback = String(params.callback || "");
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(callback)) {
    return ContentService
      .createTextOutput(callback + "(" + JSON.stringify(payload) + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return json(payload);
}

// ---- Task ticks ("Done" in My tasks) ----
// Tab "Task ticks" in the responses sheet. One row per tick or untick; the latest row per
// Name + Date + Site + Task is the current state. Rows are never deleted by the script.
var TASK_TICKS_TAB = "Task ticks";
var TASK_TICKS_HEADER = ["Timestamp (Sri Lanka)", "Name", "Date", "Week", "Site", "Task", "Status", "Ticked at (UK)", "Note"];

function taskTicksSheet() {
  var book = SpreadsheetApp.openById(RESPONSES_SHEET_ID);
  var sheet = book.getSheetByName(TASK_TICKS_TAB);
  if (!sheet) {
    sheet = book.insertSheet(TASK_TICKS_TAB);
    sheet.appendRow(TASK_TICKS_HEADER);
    sheet.getRange(1, 1, 1, TASK_TICKS_HEADER.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function saveTaskTick(body) {
  var name = String(body.name || "").trim();
  var date = String(body.date || "").trim();
  var task = String(body.task || "").trim();
  if (!name || !date || !task) throw new Error("Missing tick fields");
  var now = new Date();
  taskTicksSheet().appendRow([
    asText(body.tickedAtLk || Utilities.formatDate(now, "Asia/Colombo", "yyyy-MM-dd HH:mm")),
    name,
    asText(date),
    String(body.week || "").trim(),
    String(body.site || "").trim(),
    task,
    body.done === false || body.done === "false" ? "Unticked" : "Done",
    asText(body.tickedAtUk || Utilities.formatDate(now, "Europe/London", "yyyy-MM-dd HH:mm")),
    String(body.test || "").trim() === "TEST" ? "TEST" : "",
  ]);
  return json({ ok: true });
}

// Store date/time text with a leading apostrophe so Sheets keeps it as plain text.
function asText(value) {
  var text = String(value || "").trim().replace(/^'+/, "");
  return text ? "'" + text : "";
}

function cellText(value, format) {
  if (Object.prototype.toString.call(value) === "[object Date]") {
    // Date cells are midnight in the spreadsheet time zone (Asia/Colombo); formatting in London shows the day before.
    return Utilities.formatDate(value, SpreadsheetApp.openById(RESPONSES_SHEET_ID).getSpreadsheetTimeZone(), format);
  }
  return String(value == null ? "" : value).trim();
}

function latestTaskTicks(name) {
  var sheet = SpreadsheetApp.openById(RESPONSES_SHEET_ID).getSheetByName(TASK_TICKS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, TASK_TICKS_HEADER.length).getValues();
  var latest = {};
  for (var i = 0; i < rows.length; i++) {
    var rowName = String(rows[i][1] || "").trim();
    if (!rowName) continue;
    if (name && rowName !== name) continue;
    var item = {
      name: rowName,
      date: cellText(rows[i][2], "yyyy-MM-dd"),
      week: String(rows[i][3] || "").trim(),
      site: String(rows[i][4] || "").trim(),
      task: String(rows[i][5] || "").trim(),
      status: String(rows[i][6] || "Done").trim() || "Done",
      tickedAtLk: cellText(rows[i][0], "yyyy-MM-dd HH:mm"),
      tickedAtUk: cellText(rows[i][7], "yyyy-MM-dd HH:mm"),
    };
    latest[[item.name, item.date, item.site, item.task].join("|")] = item;
  }
  return Object.keys(latest).map(function (key) { return latest[key]; });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var body = parseBody(e);
    if (body.action === "taskTick") return saveTaskTick(body);
    if (body.action === "rotaEdit") return saveRotaEdit(body);
    var issueId = sanitizeId(body.issueId || body.id || "");
    if (!issueId) throw new Error("Missing issueId");
    if (!body.audioBase64) throw new Error("Missing audioBase64");

    var folder = getOrCreateAudioFolder();
    var ext = sanitizeExt(body.audioExt || extFromMime(body.audioMime));
    var fileName = issueId + "." + ext;
    var file = findFileInFolder(folder, fileName);
    if (!file) {
      var bytes = Utilities.base64Decode(String(body.audioBase64));
      if (!bytes.length) throw new Error("Empty audio");
      if (bytes.length > MAX_AUDIO_BYTES) throw new Error("Recording too large");
      var mime = String(body.audioMime || mimeFromExt(ext)).split(";")[0].trim() || "audio/webm";
      var blob = Utilities.newBlob(bytes, mime, fileName);
      file = folder.createFile(blob);
    }
    var fileUrl = "https://drive.google.com/file/d/" + file.getId() + "/view";
    var row = linkRecordingToSheet(issueId, fileUrl);
    return json({ ok: true, issueId: issueId, fileId: file.getId(), fileUrl: fileUrl, row: row });
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateAudioFolder() {
  var it = DriveApp.getFoldersByName(AUDIO_FOLDER_NAME);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(AUDIO_FOLDER_NAME);
  var editors = folder.getEditors();
  var shared = false;
  for (var i = 0; i < editors.length; i++) {
    if (String(editors[i].getEmail()).toLowerCase() === SHARE_EDITOR_EMAIL.toLowerCase()) {
      shared = true;
      break;
    }
  }
  if (!shared) {
    try { folder.addEditor(SHARE_EDITOR_EMAIL); } catch (err) { /* already has access */ }
  }
  return folder;
}

function findFileInFolder(folder, fileName) {
  var it = folder.getFilesByName(fileName);
  return it.hasNext() ? it.next() : null;
}

function responsesSheet() {
  var book = SpreadsheetApp.openById(RESPONSES_SHEET_ID);
  var sheet = book.getSheetByName(RESPONSES_TAB) || book.getSheets()[0];
  return sheet;
}

function ensureRecordingHeader(sheet) {
  var val = String(sheet.getRange(1, RECORDING_COL).getValue() || "").trim();
  if (!val) sheet.getRange(1, RECORDING_COL).setValue("Recording").setFontWeight("bold");
}

function findIssueRow(sheet, issueId) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var ids = sheet.getRange(2, ISSUE_ID_COL, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || "").trim() === issueId) return i + 2;
  }
  return 0;
}

function linkRecordingToSheet(issueId, fileUrl) {
  var sheet = responsesSheet();
  ensureRecordingHeader(sheet);
  // Wait briefly if the Google Form response row is still landing.
  for (var attempt = 0; attempt < 6; attempt++) {
    var row = findIssueRow(sheet, issueId);
    if (row > 0) {
      sheet.getRange(row, RECORDING_COL).setValue(fileUrl);
      return row;
    }
    if (attempt < 5) Utilities.sleep(1500);
  }
  return 0;
}

function backfillRecordingLinks() {
  var folder = getOrCreateAudioFolder();
  var sheet = responsesSheet();
  ensureRecordingHeader(sheet);
  var linked = 0;
  var it = folder.getFiles();
  while (it.hasNext()) {
    var file = it.next();
    var name = file.getName();
    var dot = name.lastIndexOf(".");
    var issueId = dot > 0 ? name.slice(0, dot) : name;
    var row = findIssueRow(sheet, issueId);
    if (row > 0 && !String(sheet.getRange(row, RECORDING_COL).getValue() || "").trim()) {
      sheet.getRange(row, RECORDING_COL).setValue("https://drive.google.com/file/d/" + file.getId() + "/view");
      linked++;
    }
  }
  return linked;
}

function parseBody(e) {
  if (e && e.parameter && e.parameter.payload) return JSON.parse(e.parameter.payload);
  var raw = e && e.postData && e.postData.contents;
  if (!raw) throw new Error("Empty body");
  return JSON.parse(String(raw).trim());
}

function sanitizeId(id) {
  return String(id || "").trim().replace(/[^A-Za-z0-9._-]/g, "");
}

function sanitizeExt(ext) {
  var clean = String(ext || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean === "mp4" || clean === "m4a" || clean === "aac") return "m4a";
  if (clean === "ogg" || clean === "wav" || clean === "mp3" || clean === "webm") return clean;
  return "webm";
}

function extFromMime(mime) {
  var m = String(mime || "").toLowerCase();
  if (m.indexOf("mp4") >= 0 || m.indexOf("m4a") >= 0 || m.indexOf("aac") >= 0) return "m4a";
  if (m.indexOf("ogg") >= 0) return "ogg";
  if (m.indexOf("wav") >= 0) return "wav";
  return "webm";
}

function mimeFromExt(ext) {
  if (ext === "m4a") return "audio/mp4";
  if (ext === "ogg") return "audio/ogg";
  if (ext === "wav") return "audio/wav";
  return "audio/webm";
}

function json(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}


// ---- Admin edit of Week grid names ----
// POST {action:"rotaEdit", admin, auth, tab, site:"u3"|"f2", task, day:"mon".."sun", names:[...],
//       expected:"<current cell text>", dryRun:true|false}
// GET  ?action=rotaEditSupport&callback=cb  -> {ok:true, rotaEdit:1} once this version is deployed.
// Only admins (Manoranjani, Nanthini, Tharsini) may save. The page asks the admin for their password
// and sends auth = SHA-256 hex of "admin|salt:password"; the script recomputes it from the stored
// salted password hash, so a copied hash alone is not enough.
// Writes the grid cell in the week tab and keeps the PER PERSON block of that tab consistent.
var ROTA_EDIT_VERSION = 1;
var ROTA_EDIT_FINAL_WEEKS = true;
var ROTA_SHEET_ID = "1a9DLFSRaPxNJX4zAzsWJGPXy_GbtC8Nge2qFqLJItsU";
var ROTA_ADMINS = {
  "Manoranjani": { salt: "d770e3e364b789b6", hash: "f68e6c686c6463fb06e59461da9f261aff53ce8ed3fe09b5b842f1d370d8ba04" },
  "Nanthini": { salt: "4f26869290390138", hash: "34281cab3f600ced3dcf68e7fb37c604a3332164d7eccb108824313d1775351d" },
  "Tharsini": { salt: "cc0e0708ff9368cc", hash: "097416769d7b40c2cc37fa6d822f8b7ebb6e1efb61e9da684e8eddd06f45a761" },
};
var ROTA_ALIASES = { chandra: "Chandra", chandira: "Chandra", laxshan: "Laxshan", luxshan: "Laxshan", laxan: "Laxshan" };
var ROTA_EDIT_LOG = "Rota edits";

function sha256Hex(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length < 2 ? "0" + v : v; }).join("");
}

function rotaAdminOk(admin, auth) {
  var name = String(admin || "").trim();
  var rec = ROTA_ADMINS[name];
  if (!rec) return false;
  return sha256Hex(name + "|" + rec.salt + ":" + rec.hash) === String(auth || "").trim().toLowerCase();
}

function rotaName(name) {
  var cleaned = String(name || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return ROTA_ALIASES[cleaned.toLowerCase()] || cleaned;
}

function rotaSplitNames(text) {
  var out = [];
  String(text || "").split(/\s*,\s*|\s*\/\s*|\s+and\s+/i).forEach(function (part) {
    var n = rotaName(part);
    if (!n || /^(off|leave|holiday.*)$/i.test(n)) return;
    if (out.indexOf(n) < 0) out.push(n);
  });
  return out;
}

function rotaNorm(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function rotaSection(value) {
  var t = String(value || "").trim().toLowerCase().replace(/\s+/g, "");
  if (t === "unit3") return "u3";
  if (t === "f2&f3" || t === "f2f3") return "f2";
  if (t === "perperson") return "person";
  return "";
}

function rotaDayKey(header) {
  var m = String(header || "").trim().match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+\d{1,2}\b/i);
  return m ? m[1].slice(0, 3).toLowerCase() : "";
}

// PER PERSON line wording for each grid task.
var ROTA_TASK_LINES = [
  [/computer 1/, ["computer 1"]],
  [/computer 2/, ["computer 2"]],
  [/machine packing/, ["machine packing"]],
  [/^packing$/, ["packing"]],
  [/^others\/fba$/, ["others", "fba"]],
  [/^others$/, ["others"]],
  [/^fba$/, ["fba"]],
  [/vendor picking/, ["vendor picking"]],
  [/vendor helping/, ["vendor helping"]],
  [/^vendor$/, ["vendor"]],
  [/stock transfer/, ["stocks", "stock transfer"]],
  [/cleaning|tea making/, ["cleaning", "kitchen", "tea"]],
  [/unit 4 picking/, ["unit 4 picking"]],
  [/unit 18 to/, ["unit 18", "unit 4 move"]],
  [/location/, ["location"]],
  [/return parcel/, ["return parcel"]],
  [/bin is ready/, ["bin"]],
  [/delivery planning/, ["delivery planning"]],
  [/delivery unloading/, ["delivery unloading"]],
  [/warehouse fitting/, ["warehouse fitting", "fitting"]],
  [/^stocks\/admin$/, ["stocks/admin", "stocks admin"]],
  [/^rota$/, ["rota"]],
  [/maintenance/, ["maintenance"]],
];

function rotaLineMatchesTask(line, siteId, task) {
  var text = rotaNorm(line);
  var m = text.match(/^(u3\/f2f3|f2f3\/u3|u3|f2f3|unit 3|f2&f3)\s+(.+)$/);
  var body = m ? m[2] : text;
  if (m) {
    var pre = m[1].replace(/\s+/g, "");
    var shared = pre === "u3/f2f3" || pre === "f2f3/u3";
    var lineSite = (pre === "u3" || pre === "unit3") ? "u3" : "f2";
    if (!shared && lineSite !== siteId) return false;
  }
  var t = rotaNorm(task);
  var keys = null;
  for (var i = 0; i < ROTA_TASK_LINES.length; i++) {
    if (ROTA_TASK_LINES[i][0].test(t)) { keys = ROTA_TASK_LINES[i][1]; break; }
  }
  if (!keys) keys = [t];
  for (var k = 0; k < keys.length; k++) {
    var key = keys[k];
    if (body === key || body.indexOf(key) >= 0) {
      if (key === "vendor" && /helping|picking/.test(body)) continue;
      if (key === "packing" && /machine/.test(body)) continue;
      if (key === "fba" && /^others/.test(body)) continue;
      return true;
    }
  }
  return false;
}

function rotaDefaultLine(siteId, task) {
  var code = siteId === "u3" ? "U3" : "F2F3";
  return code + " " + String(task || "").trim().replace(/\s+/g, " ");
}

function rotaLines(raw) {
  var text = String(raw || "").trim();
  if (/^(off|leave|holiday.*|)$/i.test(text)) return [];
  return text.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
}

function saveRotaEdit(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can change names." });
  var tab = String(body.tab || "").trim();
  if (!(/^(Week .*\(DRAFT\))$/.test(tab) || /^Week \d{2}\.\d{2}\.\d{4} - \d{2}\.\d{2}\.\d{4}$/.test(tab))) return json({ ok: false, error: "Only weekly rota tabs can be edited." });
  var siteId = String(body.site || "");
  if (siteId !== "u3" && siteId !== "f2") return json({ ok: false, error: "Unknown site." });
  var task = String(body.task || "").trim();
  var dayKey = String(body.day || "").trim().toLowerCase();
  if (!task || !/^(mon|tue|wed|thu|fri|sun)$/.test(dayKey)) return json({ ok: false, error: "Unknown task or day." });
  var names = [];
  (Array.isArray(body.names) ? body.names : []).forEach(function (n) {
    var c = rotaName(n);
    if (c && names.indexOf(c) < 0) names.push(c);
  });
  for (var n = 0; n < names.length; n++) {
    if (!/^[A-Za-z][A-Za-z .'-]{0,40}$/.test(names[n])) return json({ ok: false, error: "Invalid name." });
  }

  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var sheet = book.getSheetByName(tab);
  if (!sheet) return json({ ok: false, error: "Week tab not found." });
  var values = sheet.getDataRange().getDisplayValues();

  var section = "";
  var headerCols = null;
  var target = null;
  var dayHeaderText = "";
  for (var r = 0; r < values.length && !target; r++) {
    var kind = rotaSection(values[r][0]);
    if (kind) { section = kind; headerCols = null; continue; }
    if ((section === "u3" || section === "f2") && /^task\s*\/\s*role$/i.test(String(values[r][0]).trim())) {
      headerCols = {};
      for (var c = 1; c < values[r].length; c++) {
        var k = rotaDayKey(values[r][c]);
        if (k) headerCols[k] = c;
      }
      continue;
    }
    if (section === siteId && headerCols && rotaNorm(values[r][0]) === rotaNorm(task) && headerCols[dayKey] != null) {
      target = { row: r, col: headerCols[dayKey] };
    }
  }
  if (!target) return json({ ok: false, error: "That task row was not found in the sheet." });
  var current = String(values[target.row][target.col] || "").trim();
  if (/holiday/i.test(current)) return json({ ok: false, error: "Holiday cells cannot be edited." });
  if (body.expected != null && String(body.expected).trim() !== current) {
    return json({ ok: false, conflict: true, current: current, error: "This cell was changed by someone else. Refresh and try again." });
  }

  var oldNames = rotaSplitNames(current);
  var useAnd = /\band\b/i.test(current) && !/,/.test(current);
  var newText = names.length === 2 && useAnd ? names.join(" and ") : names.join(", ");

  var personUpdates = [];
  var notes = [];
  var pStart = -1;
  for (var p = 0; p < values.length; p++) if (rotaSection(values[p][0]) === "person") { pStart = p; break; }
  if (pStart >= 0) {
    var ph = -1;
    for (var q = pStart + 1; q < values.length; q++) if (/^name$/i.test(String(values[q][0]).trim())) { ph = q; break; }
    var pCol = -1;
    if (ph >= 0) for (var pc = 1; pc < values[ph].length; pc++) if (rotaDayKey(values[ph][pc]) === dayKey) { pCol = pc; break; }
    if (ph >= 0 && pCol >= 0) {
      var rowsByName = {};
      for (var pr = ph + 1; pr < values.length; pr++) {
        var pn = rotaName(values[pr][0]);
        if (pn) rowsByName[pn.toLowerCase()] = pr;
      }
      var label = "";
      Object.keys(rowsByName).forEach(function (key) {
        rotaLines(values[rowsByName[key]][pCol]).forEach(function (line) {
          if (!label && rotaLineMatchesTask(line, siteId, task)) label = line;
        });
      });
      if (!label) label = rotaDefaultLine(siteId, task);
      var removed = oldNames.filter(function (x) { return names.indexOf(x) < 0; });
      var added = names.filter(function (x) { return oldNames.indexOf(x) < 0; });
      removed.forEach(function (person) {
        var row = rowsByName[person.toLowerCase()];
        if (row == null) return;
        var lines = rotaLines(values[row][pCol]);
        var kept = lines.filter(function (l) { return !rotaLineMatchesTask(l, siteId, task); });
        if (kept.length !== lines.length) personUpdates.push({ row: row, col: pCol, value: kept.join("\n"), person: person });
      });
      added.forEach(function (person) {
        var row = rowsByName[person.toLowerCase()];
        if (row == null) { notes.push(person + " is not in PER PERSON; only the grid cell was saved."); return; }
        var lines = rotaLines(values[row][pCol]);
        if (!lines.some(function (l) { return rotaLineMatchesTask(l, siteId, task); })) lines.push(label);
        personUpdates.push({ row: row, col: pCol, value: lines.join("\n"), person: person });
      });
    }
  }

  var result = {
    ok: true,
    dryRun: Boolean(body.dryRun),
    cell: { row: target.row + 1, col: target.col + 1, before: current, after: newText },
    perPerson: personUpdates.map(function (u) { return { row: u.row + 1, col: u.col + 1, person: u.person, before: String(values[u.row][u.col] || ""), after: u.value }; }),
    notes: notes,
  };
  if (body.dryRun) return json(result);

  sheet.getRange(target.row + 1, target.col + 1).setValue(newText);
  personUpdates.forEach(function (u) { sheet.getRange(u.row + 1, u.col + 1).setValue(u.value); });
  try {
    var log = book.getSheetByName(ROTA_EDIT_LOG);
    if (!log) {
      log = book.insertSheet(ROTA_EDIT_LOG);
      log.appendRow(["Timestamp (UK)", "Admin", "Week tab", "Site", "Task", "Day", "Before", "After", "PER PERSON changes"]);
      log.getRange(1, 1, 1, 9).setFontWeight("bold");
    }
    log.appendRow([
      Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd HH:mm"),
      admin, tab, siteId === "u3" ? "Unit 3" : "F2&F3", task, dayKey, current, newText,
      result.perPerson.map(function (u) { return u.person + ": " + JSON.stringify(u.before) + " -> " + JSON.stringify(u.after); }).join(" | "),
    ]);
  } catch (err) { /* log is optional */ }
  SpreadsheetApp.flush();
  return json(result);
}
