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
    payload = { ok: true, rotaEdit: ROTA_EDIT_VERSION, finalWeeks: ROTA_EDIT_FINAL_WEEKS, offLeave: OFF_LEAVE_VERSION, addTask: ADD_TASK_VERSION, deleteTask: DELETE_TASK_VERSION, addStaff: ADD_STAFF_VERSION, staffList: STAFF_LIST_VERSION, containers: CONTAINERS_VERSION, editHistory: EDIT_HISTORY_VERSION };
  } else if (params.action === "containers") {
    try { payload = containersPayload(); } catch (err) { payload = { ok: false, error: "Containers not available." }; }
  } else if (params.action === "editHistory") {
    try { payload = editHistoryPayload(params); } catch (err) { payload = { ok: false, error: "Edit history not available." }; }
  } else if (params.action === "staffList") {
    try { payload = staffListPayload(); } catch (err) { payload = { ok: false, error: "Staff list not available." }; }
  } else if (params.action === "offLeave") {
    try { payload = offLeavePayload(); } catch (err) { payload = { ok: false, error: String((err && err.message) || err) }; }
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
    if (body.action === "offLeaveSave") return saveOffLeave(body);
    if (body.action === "addTask") return addTaskRow(body);
    if (body.action === "deleteTask") return deleteTaskRow(body);
    if (body.action === "addStaff") return addStaff(body);
    if (body.action === "containerSave") return containerSave(body);
    if (body.action === "containerDelete") return containerDelete(body);
    if (body.action === "containerApplyPending") return containerApplyPending(body);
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
  return String(text || "").replace(/\u200B/g, "").toLowerCase().replace(/\s+/g, " ").trim();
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
  [/^minus\/doubt stock count/, ["minus/doubt stock count"]],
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
      if (key === "stocks" && /^stocks\s*(\/|\s)\s*admin/.test(body)) continue;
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


// ---- Staff offs & leave -----------------------------------------------------
// Tab "Staff offs & leave" in the task sheet is the single source of truth for weekly day offs and leave.
// Layout: a "WEEKLY OFF" block (Name, Weekly off, From, Note, Updated by, Updated (UK)) and a
// "LEAVE" block (Name, From, To, Note, Updated by, Updated (UK)). Weekly off rows are history:
// the row with the latest From on or before a date gives that person's weekly off on that date.
// GET  ?action=offLeave&callback=cb   -> {ok:true, weekly:[...], leave:[...]}
// POST {action:"offLeaveSave", admin, auth, op:"weeklyOff", name, days:["Tue"], from:"yyyy-MM-dd"}
// POST {action:"offLeaveSave", admin, auth, op:"leaveSave", name, from, to, note, original:{name, from, to}|null}
// POST {action:"offLeaveSave", admin, auth, op:"leaveDelete", original:{name, from, to}}
// Saves are admin-only (same check as rotaEdit). After saving, the PER PERSON block of every existing
// week tab that has not ended is brought in line (OFF / LEAVE / blank, Day off column). Tasks are never
// moved; clashes (tasks on a new off or leave day) are returned and logged in "Rota edits".
var OFF_LEAVE_VERSION = 1;
var OFF_LEAVE_TAB = "Staff offs & leave";
var OL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
var OL_SHORT = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
var OL_GREY = "#d9d9d9";

function olIso(value) {
  if (Object.prototype.toString.call(value) === "[object Date]") {
    return Utilities.formatDate(value, SpreadsheetApp.openById(ROTA_SHEET_ID).getSpreadsheetTimeZone(), "yyyy-MM-dd");
  }
  var text = String(value == null ? "" : value).trim().replace(/^'/, "");
  if (!text) return "";
  var m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = text.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/);
  if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
  return "";
}

function olValidIso(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text || ""))) return false;
  var d = new Date(text + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

function olAddDays(iso, n) {
  var d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function olDayKey(iso) {
  return OL_DAYS[(new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7];
}

function olDayKeys(text) {
  var out = [];
  if (Array.isArray(text)) text = text.join(",");
  String(text || "").split(/\s*,\s*|\s*\/\s*|\s+and\s+|\s+/i).forEach(function (part) {
    var k = part.trim().slice(0, 3).toLowerCase();
    if (OL_DAYS.indexOf(k) >= 0 && k !== "sat" && out.indexOf(k) < 0) out.push(k);
  });
  return OL_DAYS.filter(function (k) { return out.indexOf(k) >= 0; });
}

function olDaysText(keys) {
  return (keys || []).map(function (k) { return OL_SHORT[k] || k; }).join(", ");
}

function olSheet(book, create) {
  var sheet = book.getSheetByName(OFF_LEAVE_TAB);
  if (!sheet && create) {
    sheet = book.insertSheet(OFF_LEAVE_TAB);
    sheet.getRange(1, 1, 5, 6).setValues([
      ["Staff offs & leave", "", "", "", "", ""],
      ["Single source of truth for weekly day offs and leave. Edit from the rota page (admins only). Saturday is off for everyone.", "", "", "", "", ""],
      ["", "", "", "", "", ""],
      ["WEEKLY OFF", "", "", "", "", ""],
      ["Name", "Weekly off", "From", "Note", "Updated by", "Updated (UK)"],
    ]);
  }
  return sheet;
}

function olToken(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Reads the tab into {weekly:[{row,name,days,from,note}], leave:[{row,name,from,to,note}], leaveHeaderRow, lastRow}
function olRead(sheet) {
  var data = { weekly: [], leave: [], weeklyHeaderRow: 0, leaveHeaderRow: 0, leaveTitleRow: 0, lastRow: 0 };
  if (!sheet) return data;
  var last = sheet.getLastRow();
  data.lastRow = last;
  if (last < 1) return data;
  var values = sheet.getRange(1, 1, last, 6).getValues();
  var block = "";
  for (var r = 0; r < values.length; r++) {
    var a = olToken(values[r][0]);
    if (a === "weekly off") { block = "weekly"; continue; }
    if (a === "leave") { block = "leave"; data.leaveTitleRow = r + 1; continue; }
    if (a === "name") {
      if (block === "weekly") data.weeklyHeaderRow = r + 1;
      if (block === "leave") data.leaveHeaderRow = r + 1;
      continue;
    }
    if (!a) continue;
    var name = rotaName(values[r][0]);
    if (block === "weekly") {
      data.weekly.push({ row: r + 1, name: name, days: olDayKeys(values[r][1]), from: olIso(values[r][2]), note: String(values[r][3] || "").trim() });
    } else if (block === "leave") {
      data.leave.push({ row: r + 1, name: name, from: olIso(values[r][1]), to: olIso(values[r][2]) || olIso(values[r][1]), note: String(values[r][3] || "").trim() });
    }
  }
  return data;
}

function olWeeklyOn(data, name, iso) {
  var key = String(name || "").toLowerCase();
  var best = null;
  data.weekly.forEach(function (row) {
    if (row.name.toLowerCase() !== key) return;
    if (row.from && iso && row.from > iso) return;
    if (!best) { best = row; return; }
    if ((row.from || "") > (best.from || "") || ((row.from || "") === (best.from || "") && row.row > best.row)) best = row;
  });
  return best ? best.days : null;
}

function olLeaveOn(data, name, iso) {
  var key = String(name || "").toLowerCase();
  for (var i = 0; i < data.leave.length; i++) {
    var l = data.leave[i];
    if (l.name.toLowerCase() === key && l.from && iso >= l.from && iso <= (l.to || l.from)) return l;
  }
  return null;
}

function offLeavePayload() {
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var data = olRead(olSheet(book, false));
  return {
    ok: true,
    offLeave: OFF_LEAVE_VERSION,
    weekly: data.weekly.map(function (w) { return { name: w.name, days: w.days, from: w.from, note: w.note }; }),
    leave: data.leave.map(function (l) { return { name: l.name, from: l.from, to: l.to, note: l.note }; }),
  };
}

function olWeekRange(tabName) {
  var m = String(tabName || "").match(/^Week (\d{2})\.(\d{2})\.(\d{4}) - (\d{2})\.(\d{2})\.(\d{4})(?: \(DRAFT\))?$/);
  if (!m) return null;
  return { start: m[3] + "-" + m[2] + "-" + m[1], end: m[6] + "-" + m[5] + "-" + m[4] };
}

function olShortDate(iso) {
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var p = iso.split("-");
  return Number(p[2]) + " " + months[Number(p[1]) - 1];
}

function olLeaveLabel(l) {
  var a = olShortDate(l.from), b = olShortDate(l.to || l.from);
  if (l.from === (l.to || l.from)) return "Leave " + a;
  var sameMonth = l.from.slice(0, 7) === l.to.slice(0, 7);
  return "Leave " + (sameMonth ? String(Number(l.from.slice(8))) : a) + " – " + b;
}

// Grid tasks each person has on each day, used to find clashes.
function olGridTasks(values) {
  var found = {}; // name|day -> [{site, task}]
  var section = "";
  var header = null;
  for (var r = 0; r < values.length; r++) {
    var kind = rotaSection(values[r][0]);
    if (kind) { section = kind; header = null; continue; }
    if (section !== "u3" && section !== "f2") continue;
    if (/^task\s*\/\s*role$/i.test(String(values[r][0]).trim())) {
      header = {};
      for (var c = 1; c < values[r].length; c++) { var k = rotaDayKey(values[r][c]); if (k) header[k] = c; }
      continue;
    }
    if (!header) continue;
    var task = String(values[r][0] || "").trim().replace(/\s+/g, " ");
    if (!task) continue;
    for (var day in header) {
      var text = String(values[r][header[day]] || "").trim();
      if (!text || /^(off|leave|holiday.*)$/i.test(text)) continue;
      rotaSplitNames(text).forEach(function (n) {
        var key = n.toLowerCase() + "|" + day;
        (found[key] = found[key] || []).push({ site: section === "u3" ? "Unit 3" : "F2&F3", task: task });
      });
    }
  }
  return found;
}

function olLineSiteTask(line) {
  var m = String(line || "").trim().match(/^(U3\/F2F3|F2F3\/U3|U3|F2F3|Unit 3|F2&F3)\s+(.+)$/i);
  if (!m) return { site: "", task: String(line || "").trim() };
  var pre = m[1].toLowerCase().replace(/\s+/g, "");
  var site = (pre === "u3/f2f3" || pre === "f2f3/u3") ? "Unit 3 / F2&F3" : (pre === "u3" || pre === "unit3") ? "Unit 3" : "F2&F3";
  return { site: site, task: m[2].trim() };
}

// Bring one week tab's PER PERSON block in line with the off/leave data.
// onlyNames: limit to these people (lower case) or null for everyone. notBefore: skip days before this iso.
function olSyncWeek(book, sheet, data, todayIso, onlyNames, notBefore, dryRun) {
  var range = olWeekRange(sheet.getName());
  if (!range || range.end < todayIso) return null;
  var values = sheet.getDataRange().getDisplayValues();
  var pStart = -1;
  for (var p = 0; p < values.length; p++) if (rotaSection(values[p][0]) === "person") { pStart = p; break; }
  if (pStart < 0) return null;
  var ph = -1;
  for (var q = pStart + 1; q < values.length; q++) if (/^name$/i.test(String(values[q][0]).trim())) { ph = q; break; }
  if (ph < 0) return null;
  var dayCols = {};
  var offCol = -1;
  for (var c = 1; c < values[ph].length; c++) {
    var k = rotaDayKey(values[ph][c]);
    if (k) dayCols[k] = c;
    if (/day\s*off/i.test(String(values[ph][c]))) offCol = c;
  }
  // Holiday days: every non-empty grid cell that day says holiday.
  var holidayDay = {};
  (function () {
    var section = "";
    var header = null;
    var seen = {};
    var nonHoliday = {};
    for (var r = 0; r < pStart; r++) {
      var kind = rotaSection(values[r][0]);
      if (kind) { section = kind; header = null; continue; }
      if (section !== "u3" && section !== "f2") continue;
      if (/^task\s*\/\s*role$/i.test(String(values[r][0]).trim())) {
        header = {};
        for (var cc = 1; cc < values[r].length; cc++) { var kk = rotaDayKey(values[r][cc]); if (kk) header[kk] = cc; }
        continue;
      }
      if (!header) continue;
      for (var d in header) {
        var t = String(values[r][header[d]] || "").trim();
        if (!t) continue;
        seen[d] = true;
        if (!/^holiday/i.test(t)) nonHoliday[d] = true;
      }
    }
    for (var dd in seen) holidayDay[dd] = !nonHoliday[dd];
  })();
  var grid = olGridTasks(values);
  var changes = [];
  var clashes = [];
  for (var pr = ph + 1; pr < values.length; pr++) {
    var name = rotaName(values[pr][0]);
    if (!name) continue;
    if (onlyNames && onlyNames.indexOf(name.toLowerCase()) < 0) continue;
    var weekOffKeys = [];
    var weekLeaves = [];
    for (var di = 0; di < OL_DAYS.length; di++) {
      var day = OL_DAYS[di];
      if (day === "sat" || dayCols[day] == null) continue;
      var iso = olAddDays(range.start, di);
      var col = dayCols[day];
      var cell = String(values[pr][col] || "").trim();
      var isHoliday = /^holiday/i.test(cell) || holidayDay[day];
      var leave = olLeaveOn(data, name, iso);
      var offs = olWeeklyOn(data, name, iso);
      var isOff = Boolean(offs && offs.indexOf(day) >= 0);
      if (isOff) weekOffKeys.push(day);
      if (leave && !weekLeaves.some(function (l) { return l.from === leave.from && l.to === leave.to; })) weekLeaves.push(leave);
      if (isHoliday) continue;
      if (notBefore && iso < notBefore) continue;
      var want = leave ? "LEAVE" : isOff ? "OFF" : "";
      var lines = rotaLines(cell);
      var isOffCell = /^off$/i.test(cell);
      var isLeaveCell = /^leave$/i.test(cell);
      var blank = !cell;
      if (lines.length) {
        if (want) {
          var tasks = lines.map(olLineSiteTask);
          clashes.push({ week: sheet.getName(), tab: sheet.getName(), date: iso, day: OL_SHORT[day] + " " + olShortDate(iso), person: name, reason: want === "LEAVE" ? "Leave" : "Day off", site: "", task: tasks.map(function (t) { return (t.site ? t.site + " " : "") + t.task; }).join("; ") });
        }
        continue;
      }
      var gridTasks = grid[name.toLowerCase() + "|" + day] || [];
      if (gridTasks.length) {
        if (want && !isOffCell && !isLeaveCell) {
          clashes.push({ week: sheet.getName(), tab: sheet.getName(), date: iso, day: OL_SHORT[day] + " " + olShortDate(iso), person: name, reason: want === "LEAVE" ? "Leave" : "Day off", site: "", task: gridTasks.map(function (t) { return t.site + " " + t.task; }).join("; ") });
        }
        continue;
      }
      if (!(blank || isOffCell || isLeaveCell)) continue;
      if (cell === want) {
        if (want === "OFF" && !dryRun) sheet.getRange(pr + 1, col + 1).setBackground(OL_GREY);
        continue;
      }
      changes.push({ person: name, day: OL_SHORT[day], before: cell, after: want });
      if (!dryRun) {
        var target = sheet.getRange(pr + 1, col + 1);
        target.setValue(want);
        target.setBackground(want === "OFF" ? OL_GREY : null);
      }
    }
    if (offCol >= 0) {
      var oldOff = String(values[pr][offCol] || "");
      var keep = oldOff.split(/\n+/).map(function (l) { return l.trim(); }).filter(function (l) { return /holiday/i.test(l); });
      var newLines = ["Sat"].concat(weekOffKeys.map(function (k) { return OL_SHORT[k]; })).concat(keep).concat(weekLeaves.map(olLeaveLabel));
      var newOff = newLines.join("\n");
      if (newOff !== oldOff.trim()) {
        changes.push({ person: name, day: "Day off", before: oldOff, after: newOff });
        if (!dryRun) sheet.getRange(pr + 1, offCol + 1).setValue(newOff);
      }
    }
  }
  return { tab: sheet.getName(), changes: changes, clashes: clashes };
}

function olSyncWeeks(book, data, onlyNames, notBefore, dryRun) {
  var todayIso = Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd");
  var out = { weeks: [], clashes: [] };
  book.getSheets().forEach(function (sheet) {
    if (!olWeekRange(sheet.getName())) return;
    var res = olSyncWeek(book, sheet, data, todayIso, onlyNames, notBefore, dryRun);
    if (!res) return;
    out.weeks.push({ tab: res.tab, changes: res.changes });
    out.clashes = out.clashes.concat(res.clashes);
  });
  return out;
}

function olLog(book, admin, what, before, after, sync) {
  try {
    var log = book.getSheetByName(ROTA_EDIT_LOG);
    if (!log) {
      log = book.insertSheet(ROTA_EDIT_LOG);
      log.appendRow(["Timestamp (UK)", "Admin", "Week tab", "Site", "Task", "Day", "Before", "After", "PER PERSON changes"]);
      log.getRange(1, 1, 1, 9).setFontWeight("bold");
    }
    var pp = sync.weeks.filter(function (w) { return w.changes.length; }).map(function (w) {
      return w.tab + ": " + w.changes.map(function (c) { return c.person + " " + c.day + " " + JSON.stringify(c.before) + " -> " + JSON.stringify(c.after); }).join(" | ");
    }).join(" || ");
    if (sync.clashes.length) pp += (pp ? " || " : "") + "Clashes: " + sync.clashes.map(function (c) { return c.person + " " + c.day + " " + c.task; }).join("; ");
    log.appendRow([Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd HH:mm"), admin, OFF_LEAVE_TAB, "Staff off & leave", what, "", before, after, pp]);
  } catch (err) { /* log is optional */ }
}

function olStamp() {
  return Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd HH:mm");
}

function olFindLeave(data, original) {
  if (!original) return null;
  var name = rotaName(original.name).toLowerCase();
  for (var i = 0; i < data.leave.length; i++) {
    var l = data.leave[i];
    if (l.name.toLowerCase() === name && l.from === olIso(original.from) && (l.to || l.from) === (olIso(original.to) || olIso(original.from))) return l;
  }
  return null;
}

function saveOffLeave(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can change offs and leave." });
  var op = String(body.op || "");
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var sheet = olSheet(book, true);
  var data = olRead(sheet);
  var dryRun = Boolean(body.dryRun);
  var name = rotaName(body.name);
  if (!name && op !== "leaveDelete") return json({ ok: false, error: "Choose a person." });
  var stamp = olStamp();
  var what = "", before = "", after = "", onlyNames = null, notBefore = "";

  if (op === "weeklyOff") {
    var from = String(body.from || "").trim();
    if (!olValidIso(from)) return json({ ok: false, error: "Choose a valid from date." });
    var days = olDayKeys(body.days || []);
    var prev = olWeeklyOn(data, name, from) || [];
    before = name + ": " + (olDaysText(prev) || "no weekly off");
    after = name + ": " + (olDaysText(days) || "no weekly off") + " from " + from;
    what = "Weekly off";
    if (!dryRun) {
      var same = data.weekly.filter(function (w) { return w.name.toLowerCase() === name.toLowerCase() && w.from === from; })[0];
      if (same) {
        sheet.getRange(same.row, 2, 1, 5).setValues([[olDaysText(days), "'" + from, same.note, admin, "'" + stamp]]);
      } else {
        var at = data.leaveTitleRow ? data.leaveTitleRow - 1 : sheet.getLastRow();
        // Insert before the blank line that separates the blocks, so the LEAVE block stays below.
        if (data.leaveTitleRow) {
          sheet.insertRowBefore(data.leaveTitleRow);
          at = data.leaveTitleRow;
        } else {
          at = sheet.getLastRow() + 1;
        }
        sheet.getRange(at, 1, 1, 6).setValues([[name, olDaysText(days), "'" + from, "", admin, "'" + stamp]]);
      }
    }
    onlyNames = [name.toLowerCase()];
    notBefore = from;
  } else if (op === "leaveSave" || op === "leaveDelete") {
    var original = body.original || null;
    var existing = original ? olFindLeave(data, original) : null;
    if (original && !existing) return json({ ok: false, conflict: true, error: "This leave was changed by someone else. Refresh and try again." });
    if (op === "leaveDelete") {
      if (!existing) return json({ ok: false, error: "Leave not found." });
      name = existing.name;
      what = "Leave deleted";
      before = existing.name + ": " + existing.from + " to " + existing.to + (existing.note ? " (" + existing.note + ")" : "");
      after = "";
      if (!dryRun) sheet.deleteRow(existing.row);
    } else {
      var lf = String(body.from || "").trim();
      var lt = String(body.to || "").trim() || lf;
      if (!olValidIso(lf) || !olValidIso(lt)) return json({ ok: false, error: "Choose valid leave dates." });
      if (lt < lf) return json({ ok: false, error: "The leave end date is before the start date." });
      var note = String(body.note || "").trim().slice(0, 200);
      what = existing ? "Leave changed" : "Leave added";
      before = existing ? existing.name + ": " + existing.from + " to " + existing.to + (existing.note ? " (" + existing.note + ")" : "") : "";
      after = name + ": " + lf + " to " + lt + (note ? " (" + note + ")" : "");
      if (!dryRun) {
        if (existing) {
          sheet.getRange(existing.row, 1, 1, 6).setValues([[name, "'" + lf, "'" + lt, note, admin, "'" + stamp]]);
        } else {
          var row = Math.max(sheet.getLastRow() + 1, (data.leaveHeaderRow || 0) + 1);
          if (!data.leaveHeaderRow) {
            sheet.getRange(row + 1, 1, 2, 6).setValues([["LEAVE", "", "", "", "", ""], ["Name", "From", "To", "Note", "Updated by", "Updated (UK)"]]);
            row = row + 3;
          }
          sheet.getRange(row, 1, 1, 6).setValues([[name, "'" + lf, "'" + lt, note, admin, "'" + stamp]]);
        }
      }
    }
    onlyNames = [name.toLowerCase()];
    if (existing) onlyNames.indexOf(existing.name.toLowerCase()) < 0 && onlyNames.push(existing.name.toLowerCase());
  } else {
    return json({ ok: false, error: "Unknown change." });
  }

  SpreadsheetApp.flush();
  var fresh = olRead(olSheet(book, false));
  var sync = olSyncWeeks(book, fresh, onlyNames, notBefore, dryRun);
  if (!dryRun) olLog(book, admin, what, before, after, sync);
  SpreadsheetApp.flush();
  var payload = offLeavePayload();
  payload.saved = !dryRun;
  payload.dryRun = dryRun;
  payload.change = { what: what, before: before, after: after };
  payload.weeks = sync.weeks;
  payload.clashes = sync.clashes;
  return json(payload);
}

// ---- Add / delete a task row (admin only) -----------------------------------
// POST {action:"addTask", admin, auth, tab, site:"u3"|"f2", task, scope:"week"|"later",
//       days:{mon:[names], tue:[...], wed:[...], thu:[...], fri:[...], sun:[...]}, dryRun}
//   Adds a new task row at the end of that site's task rows in the chosen week tab, or in that tab
//   and every later existing week tab that has not ended (scope "later"). Names go into the day
//   cells and "U3 <task>" / "F2F3 <task>" lines are added to those people's PER PERSON cells.
//   The stored task name ends with a zero-width space so the page knows the row was added here
//   (and shows it even when every day cell is empty). The page hides that character.
// POST {action:"deleteTask", admin, auth, tab, site, task, dryRun}
//   Removes any task row (added or existing) from that week tab's site grid only, and removes its
//   "U3 ..." / "F2F3 ..." PER PERSON lines. Other weeks are not changed.
//   Pick/pack rows (Computer 1, Computer 2, Packing) are refused because the timelines use them.
// Both log to "Rota edits". Saturday and holiday columns are never written.
var ADD_TASK_VERSION = 1;
var DELETE_TASK_VERSION = 1;
var PICK_PACK_ROWS = /^(computer\s*1|computer\s*2|packing)$/;
var ADDED_TASK_MARK = "\u200B";

function atStrip(text) {
  return String(text || "").replace(/\u200B/g, "").trim();
}

function atKey(text) {
  return rotaNorm(atStrip(text));
}

function atIsMarked(text) {
  return String(text || "").indexOf(ADDED_TASK_MARK) >= 0;
}

// Finds the site grid: header row, day columns, first and last task rows (0-based), end of section.
function atSiteGrid(values, siteId) {
  var section = "";
  var info = null;
  for (var r = 0; r < values.length; r++) {
    var kind = rotaSection(values[r][0]);
    if (kind) {
      if (info && info.sectionEnd == null) info.sectionEnd = r;
      section = kind;
      continue;
    }
    if (section !== siteId) continue;
    if (!info && /^task\s*\/\s*role$/i.test(String(values[r][0]).trim())) {
      info = { headerRow: r, dayCols: {}, firstTask: r + 1, lastTask: r, sectionEnd: null };
      for (var c = 1; c < values[r].length; c++) {
        var k = rotaDayKey(values[r][c]);
        if (k) info.dayCols[k] = c;
      }
      continue;
    }
    if (info && String(values[r][0] || "").trim()) info.lastTask = r;
  }
  if (info && info.sectionEnd == null) info.sectionEnd = values.length;
  return info;
}

function atHolidayDays(values, grid) {
  var out = {};
  var seen = {};
  var non = {};
  for (var r = grid.firstTask; r < grid.sectionEnd; r++) {
    for (var d in grid.dayCols) {
      var t = String(values[r][grid.dayCols[d]] || "").trim();
      if (!t) continue;
      seen[d] = true;
      if (!/^holiday/i.test(t)) non[d] = true;
    }
  }
  // Also look at the other site's grid for whole-day holidays.
  for (var rr = 0; rr < values.length; rr++) {
    for (var dd in grid.dayCols) {
      var tt = String(values[rr][grid.dayCols[dd]] || "").trim();
      if (/^holiday/i.test(tt)) seen[dd] = seen[dd] || false;
    }
  }
  for (var key in seen) out[key] = !non[key] && Boolean(seen[key]);
  out.sat = true;
  return out;
}

function atPersonBlock(values) {
  var pStart = -1;
  for (var p = 0; p < values.length; p++) if (rotaSection(values[p][0]) === "person") { pStart = p; break; }
  if (pStart < 0) return null;
  var ph = -1;
  for (var q = pStart + 1; q < values.length; q++) if (/^name$/i.test(String(values[q][0]).trim())) { ph = q; break; }
  if (ph < 0) return null;
  var dayCols = {};
  for (var c = 1; c < values[ph].length; c++) { var k = rotaDayKey(values[ph][c]); if (k) dayCols[k] = c; }
  var rows = {};
  for (var pr = ph + 1; pr < values.length; pr++) {
    var pn = rotaName(values[pr][0]);
    if (pn && rows[pn.toLowerCase()] == null) rows[pn.toLowerCase()] = pr;
  }
  return { dayCols: dayCols, rows: rows };
}

function atLineMatches(line, siteId, task) {
  var text = rotaNorm(atStrip(line));
  var m = text.match(/^(u3\/f2f3|f2f3\/u3|u3|f2f3|unit 3|f2&f3)\s+(.+)$/);
  var body = m ? m[2] : text;
  if (m) {
    var pre = m[1].replace(/\s+/g, "");
    var shared = pre === "u3/f2f3" || pre === "f2f3/u3";
    var lineSite = (pre === "u3" || pre === "unit3") ? "u3" : "f2";
    if (!shared && lineSite !== siteId) return false;
  }
  return body === atKey(task) || rotaLineMatchesTask(line, siteId, atStrip(task));
}

function atTargetTabs(book, tab, scope) {
  var range = olWeekRange(tab);
  if (!range) return [];
  if (scope !== "later") return [tab];
  var todayIso = Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd");
  var list = [];
  book.getSheets().forEach(function (s) {
    var r = olWeekRange(s.getName());
    if (!r) return;
    if (r.start >= range.start && r.end >= todayIso) list.push({ name: s.getName(), start: r.start });
  });
  list.sort(function (a, b) { return a.start < b.start ? -1 : 1; });
  return list.map(function (x) { return x.name; });
}

function atCleanTask(task) {
  return atStrip(task).replace(/\s+/g, " ");
}

function atValidTask(task) {
  if (!task || task.length > 80) return "Enter a task name (up to 80 characters).";
  if (/^(off|leave|holiday.*|task\s*\/\s*role|unit 3|f2&f3|f2f3|per person)$/i.test(task)) return "That task name cannot be used.";
  if (/^[=+\-@]/.test(task)) return "The task name cannot start with =, +, - or @.";
  return "";
}

function addTaskRow(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can add tasks." });
  var tab = String(body.tab || "").trim();
  if (!olWeekRange(tab)) return json({ ok: false, error: "Only weekly rota tabs can be edited." });
  var siteId = String(body.site || "");
  if (siteId !== "u3" && siteId !== "f2") return json({ ok: false, error: "Unknown site." });
  var task = atCleanTask(body.task);
  var bad = atValidTask(task);
  if (bad) return json({ ok: false, error: bad });
  var scope = body.scope === "later" ? "later" : "week";
  var dryRun = Boolean(body.dryRun);
  var wanted = {};
  var daysIn = body.days || {};
  ["mon", "tue", "wed", "thu", "fri", "sun"].forEach(function (d) {
    var list = [];
    (Array.isArray(daysIn[d]) ? daysIn[d] : []).forEach(function (n) {
      var c = rotaName(n);
      if (c && list.indexOf(c) < 0) list.push(c);
    });
    wanted[d] = list;
  });
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  if (!book.getSheetByName(tab)) return json({ ok: false, error: "Week tab not found." });
  var tabs = atTargetTabs(book, tab, scope);
  var results = [];
  var code = siteId === "u3" ? "U3" : "F2F3";
  for (var ti = 0; ti < tabs.length; ti++) {
    var sheet = book.getSheetByName(tabs[ti]);
    var values = sheet.getDataRange().getDisplayValues();
    var grid = atSiteGrid(values, siteId);
    var res = { tab: tabs[ti], added: false, note: "", cells: {}, perPerson: [] };
    if (!grid) { res.note = "Site grid not found."; results.push(res); continue; }
    var exists = false;
    for (var r = grid.firstTask; r < grid.sectionEnd; r++) if (atKey(values[r][0]) === atKey(task)) exists = true;
    if (exists) { res.note = "This task is already in the " + (siteId === "u3" ? "Unit 3" : "F2&F3") + " grid."; results.push(res); continue; }
    var holidays = atHolidayDays(values, grid);
    var people = atPersonBlock(values);
    var newRow = grid.lastTask + 1; // 0-based index where the new row goes
    var rowValues = [];
    var width = Math.max(sheet.getLastColumn(), 7);
    for (var w = 0; w < width; w++) rowValues.push("");
    rowValues[0] = task + ADDED_TASK_MARK;
    var ppChanges = [];
    ["mon", "tue", "wed", "thu", "fri", "sun"].forEach(function (d) {
      var col = grid.dayCols[d];
      if (col == null || holidays[d]) return;
      var names = wanted[d];
      if (!names.length) return;
      rowValues[col] = names.length === 2 ? names.join(" and ") : names.join(", ");
      res.cells[d] = rowValues[col];
      if (!people || people.dayCols[d] == null) return;
      var pCol = people.dayCols[d];
      names.forEach(function (person) {
        var prow = people.rows[person.toLowerCase()];
        if (prow == null) { res.note += (res.note ? " " : "") + person + " is not in PER PERSON."; return; }
        var raw = String(values[prow][pCol] || "").trim();
        if (/^holiday/i.test(raw)) return;
        var lines = rotaLines(raw);
        if (lines.some(function (l) { return atLineMatches(l, siteId, task); })) return;
        lines.push(code + " " + task);
        var value = lines.join("\n");
        ppChanges.push({ row: prow, col: pCol, person: person, day: d, before: raw, after: value });
        values[prow][pCol] = value;
      });
    });
    res.perPerson = ppChanges.map(function (u) { return { person: u.person, day: u.day, before: u.before, after: u.after }; });
    res.row = newRow + 1;
    if (!dryRun) {
      // Write PER PERSON before inserting the row, because the insert moves the PER PERSON rows down.
      ppChanges.forEach(function (u) { sheet.getRange(u.row + 1, u.col + 1).setValue(u.after); });
      sheet.insertRowAfter(grid.lastTask + 1);
      var src = sheet.getRange(grid.lastTask + 1, 1, 1, width);
      var dst = sheet.getRange(newRow + 1, 1, 1, width);
      src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      dst.setValues([rowValues]);
    }
    res.added = true;
    results.push(res);
  }
  if (!dryRun && results.some(function (x) { return x.added; })) {
    atLog(book, admin, tabs[0], siteId, "Add task: " + task, scope === "later" ? "this week and later weeks" : "this week", "", task,
      results.map(function (x) { return x.tab + ": " + (x.added ? "row " + x.row + " " + JSON.stringify(x.cells) : "not added (" + x.note + ")") + (x.perPerson.length ? " | " + x.perPerson.map(function (u) { return u.person + " " + u.day + " " + JSON.stringify(u.before) + " -> " + JSON.stringify(u.after); }).join(" | ") : ""); }).join(" || "));
  }
  SpreadsheetApp.flush();
  return json({ ok: true, dryRun: dryRun, task: task, results: results });
}

function deleteTaskRow(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can delete tasks." });
  var tab = String(body.tab || "").trim();
  if (!olWeekRange(tab)) return json({ ok: false, error: "Only weekly rota tabs can be edited." });
  var siteId = String(body.site || "");
  if (siteId !== "u3" && siteId !== "f2") return json({ ok: false, error: "Unknown site." });
  var task = atCleanTask(body.task);
  if (!task) return json({ ok: false, error: "Unknown task." });
  var scope = "week"; // Delete always applies to the chosen week only.
  var dryRun = Boolean(body.dryRun);
  if (PICK_PACK_ROWS.test(atKey(task))) return json({ ok: false, error: "Computer 1, Computer 2 and Packing cannot be deleted, because the pick/pack timelines use them." });
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  if (!book.getSheetByName(tab)) return json({ ok: false, error: "Week tab not found." });
  var tabs = [tab];
  var results = [];
  for (var ti = 0; ti < tabs.length; ti++) {
    var sheet = book.getSheetByName(tabs[ti]);
    var values = sheet.getDataRange().getDisplayValues();
    var grid = atSiteGrid(values, siteId);
    var res = { tab: tabs[ti], deleted: false, note: "", perPerson: [] };
    if (!grid) { res.note = "Site grid not found."; results.push(res); continue; }
    var row = -1;
    for (var r = grid.firstTask; r < grid.sectionEnd; r++) if (atKey(values[r][0]) === atKey(task)) { row = r; break; }
    if (row < 0) { res.note = "Task row not found."; results.push(res); continue; }
    var people = atPersonBlock(values);
    var ppChanges = [];
    var olData = null;
    try { olData = olRead(olSheet(book, false)); } catch (err) { olData = null; }
    var weekRange = olWeekRange(tabs[ti]);
    if (people) {
      for (var d in people.dayCols) {
        var pCol = people.dayCols[d];
        // Also check every person, in case the grid cell and PER PERSON differ.
        Object.keys(people.rows).forEach(function (key) {
          var prow = people.rows[key];
          var raw = String(values[prow][pCol] || "");
          var lines = raw.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
          var kept = lines.filter(function (l) { return !atLineMatches(l, siteId, task); });
          if (kept.length !== lines.length && !ppChanges.some(function (u) { return u.row === prow && u.col === pCol; })) {
            var after = kept.join("\n");
            // If the cell only held this task because the person was OFF or on leave, put OFF / LEAVE back.
            if (!after && olData && weekRange) {
              var who = rotaName(values[prow][0]);
              var iso = olAddDays(weekRange.start, OL_DAYS.indexOf(d));
              var offs = olWeeklyOn(olData, who, iso);
              if (olLeaveOn(olData, who, iso)) after = "LEAVE";
              else if (offs && offs.indexOf(d) >= 0) after = "OFF";
            }
            ppChanges.push({ row: prow, col: pCol, person: rotaName(values[prow][0]), day: d, before: raw, after: after });
          }
        });
      }
    }
    res.perPerson = ppChanges.map(function (u) { return { person: u.person, day: u.day, before: u.before, after: u.after }; });
    res.row = row + 1;
    if (!dryRun) {
      ppChanges.forEach(function (u) { sheet.getRange(u.row + 1, u.col + 1).setValue(u.after); });
      sheet.deleteRow(row + 1);
    }
    res.deleted = true;
    results.push(res);
  }
  if (!dryRun && results.some(function (x) { return x.deleted; })) {
    atLog(book, admin, tab, siteId, "Delete task: " + task, "this week only", task, "",
      results.map(function (x) { return x.tab + ": " + (x.deleted ? "row " + x.row + " deleted" : "not deleted (" + x.note + ")") + (x.perPerson.length ? " | " + x.perPerson.map(function (u) { return u.person + " " + u.day + " " + JSON.stringify(u.before) + " -> " + JSON.stringify(u.after); }).join(" | ") : ""); }).join(" || "));
  }
  SpreadsheetApp.flush();
  return json({ ok: true, dryRun: dryRun, task: task, results: results });
}

function atLog(book, admin, tab, siteId, what, day, before, after, details) {
  try {
    var log = book.getSheetByName(ROTA_EDIT_LOG);
    if (!log) {
      log = book.insertSheet(ROTA_EDIT_LOG);
      log.appendRow(["Timestamp (UK)", "Admin", "Week tab", "Site", "Task", "Day", "Before", "After", "PER PERSON changes"]);
      log.getRange(1, 1, 1, 9).setFontWeight("bold");
    }
    log.appendRow([Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd HH:mm"), admin, tab, siteId === "u3" ? "Unit 3" : "F2&F3", what, day, before, after, details]);
  } catch (err) { /* log is optional */ }
}

// ---- Staff logins and admin "Add staff" -------------------------------------
// GET  ?action=staffList&callback=cb -> {ok:true, staffList:1, staff:[{name, role, salt, hash}]}
//   Salted SHA-256 hashes only (same scheme as the page's login.js). Plain passwords are never returned.
// POST {action:"addStaff", admin, auth, name, site:"u3"|"f2"|"both", offDays:["Sun"], start:"yyyy-MM-dd",
//       pin, pinConfirm, dryRun}
//   Admin only. New people are always role Staff. Appends Name, Role, Password to the private PIN sheet
//   "LEDSone staff rota PINs", stores a random salt and the salted hash in that sheet (columns E, F),
//   adds the weekly off (from = start date) to "Staff offs & leave", and appends a PER PERSON row in
//   every week tab that has not ended (OFF on weekly off days, grey; blank otherwise). Logs to "Rota edits".
var STAFF_LIST_VERSION = 1;
var ADD_STAFF_VERSION = 1;
var PIN_SHEET_ID = "1VUYSyw3Rioar9uKBG712mVg724oe8g8UxByiCEO-DT8";
var PIN_TAB = "PINs";

function pinSheet() {
  return SpreadsheetApp.openById(PIN_SHEET_ID).getSheetByName(PIN_TAB);
}

function pinRows() {
  var sheet = pinSheet();
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(1, 1, last, 6).getDisplayValues();
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var name = String(values[r][0] || "").trim();
    if (!name) continue;
    out.push({ row: r + 1, name: name, role: String(values[r][1] || "").trim(), pin: String(values[r][2] || "").trim(), salt: String(values[r][4] || "").trim().replace(/^'/, ""), hash: String(values[r][5] || "").trim() });
  }
  return out;
}

function randomSalt() {
  return Utilities.getUuid().replace(/-/g, "").slice(0, 16);
}

function staffListPayload() {
  var rows = pinRows();
  var sheet = pinSheet();
  var staff = [];
  rows.forEach(function (p) {
    var salt = p.salt;
    var hash = p.hash;
    if (p.pin && (!salt || hash !== sha256Hex(salt + ":" + p.pin))) {
      salt = salt || randomSalt();
      hash = sha256Hex(salt + ":" + p.pin);
      // Cache salt + hash in the private sheet so later reads stay stable.
      if (!sheet.getRange(1, 5).getValue()) sheet.getRange(1, 5, 1, 2).setValues([["Salt", "Hash"]]);
      sheet.getRange(p.row, 5, 1, 2).setNumberFormat("@").setValues([[salt, hash]]);
    }
    if (!salt || !hash) return;
    staff.push({ name: p.name, role: /^admin$/i.test(p.role) ? "admin" : "staff", salt: salt, hash: hash });
  });
  return { ok: true, staffList: STAFF_LIST_VERSION, staff: staff };
}

function asSiteText(site) {
  if (site === "u3") return "U3";
  if (site === "f2") return "F2F3";
  return "U3, F2F3";
}

function asLastPersonRow(sheet, values, ph) {
  var last = ph;
  for (var r = ph + 1; r < values.length; r++) {
    if (String(values[r][0] || "").trim()) last = r;
  }
  return last; // 0-based
}

function asAddPersonRow(sheet, name, siteText, offKeys, startIso) {
  var values = sheet.getDataRange().getDisplayValues();
  var pStart = -1;
  for (var p = 0; p < values.length; p++) if (rotaSection(values[p][0]) === "person") { pStart = p; break; }
  if (pStart < 0) return { note: "no PER PERSON block" };
  var ph = -1;
  for (var q = pStart + 1; q < values.length; q++) if (/^name$/i.test(String(values[q][0]).trim())) { ph = q; break; }
  if (ph < 0) return { note: "no PER PERSON header" };
  for (var e = ph + 1; e < values.length; e++) if (rotaName(values[e][0]).toLowerCase() === name.toLowerCase()) return { note: "already listed", row: e + 1 };
  var dayCols = {};
  var offCol = -1;
  var width = values[ph].length;
  for (var c = 1; c < width; c++) {
    var k = rotaDayKey(values[ph][c]);
    if (k) dayCols[k] = c;
    if (/day\s*off/i.test(String(values[ph][c]))) offCol = c;
  }
  var range = olWeekRange(sheet.getName());
  // Holiday note used by the other people in this tab.
  var holidayNote = "";
  for (var h = ph + 1; h < values.length && !holidayNote; h++) {
    if (offCol < 0) break;
    String(values[h][offCol] || "").split(/\n+/).forEach(function (l) { if (!holidayNote && /holiday/i.test(l)) holidayNote = l.trim(); });
  }
  var lastIdx = asLastPersonRow(sheet, values, ph);
  var newRow = lastIdx + 2; // 1-based row after the last person
  if (newRow <= sheet.getMaxRows()) sheet.insertRowAfter(lastIdx + 1);
  sheet.getRange(lastIdx + 1, 1, 1, width).copyFormatToRange(sheet, 1, width, newRow, newRow);
  var rowVals = [];
  for (var w = 0; w < width; w++) rowVals.push("");
  rowVals[0] = name;
  rowVals[1] = siteText;
  var grey = [];
  var offInWeek = [];
  OL_DAYS.forEach(function (day, di) {
    if (dayCols[day] == null) return;
    var iso = olAddDays(range.start, di);
    if (iso < startIso) return;
    if (day === "sat" || offKeys.indexOf(day) >= 0) {
      rowVals[dayCols[day]] = "OFF";
      grey.push(dayCols[day] + 1);
      if (day !== "sat") offInWeek.push(day);
    }
  });
  if (offCol >= 0) rowVals[offCol] = ["Sat"].concat(offKeys.map(function (k) { return OL_SHORT[k]; })).concat(holidayNote ? [holidayNote] : []).join("\n");
  sheet.getRange(newRow, 1, 1, width).setValues([rowVals]);
  for (var c2 = 1; c2 <= width; c2++) {
    if (c2 >= 3 && (offCol < 0 || c2 !== offCol + 1)) sheet.getRange(newRow, c2).setBackground(grey.indexOf(c2) >= 0 ? OL_GREY : "#ffffff");
  }
  return { row: newRow };
}

function addStaff(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can add staff." });
  var name = String(body.name || "").replace(/\s+/g, " ").trim();
  if (!/^[A-Za-z][A-Za-z .'-]{1,39}$/.test(name)) return json({ ok: false, error: "Enter the staff name (letters only)." });
  name = name.charAt(0).toUpperCase() + name.slice(1);
  var site = String(body.site || "");
  if (["u3", "f2", "both"].indexOf(site) < 0) return json({ ok: false, error: "Choose the site." });
  var start = String(body.start || "").trim();
  if (!olValidIso(start)) return json({ ok: false, error: "Choose a valid start date." });
  var offKeys = olDayKeys(body.offDays || []);
  var pin = String(body.pin || "").trim();
  var pin2 = String(body.pinConfirm || "").trim();
  if (!/^\d{4}$/.test(pin)) return json({ ok: false, error: "The password must be 4 digits." });
  if (pin !== pin2) return json({ ok: false, error: "The two passwords do not match." });
  var dryRun = Boolean(body.dryRun);
  var pins = pinRows();
  for (var i = 0; i < pins.length; i++) if (pins[i].name.toLowerCase() === name.toLowerCase()) return json({ ok: false, error: name + " is already in the staff list." });
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var ol = olSheet(book, true);
  var data = olRead(ol);
  if (data.weekly.some(function (w) { return w.name.toLowerCase() === name.toLowerCase(); })) return json({ ok: false, error: name + " is already in Staff offs & leave." });
  var tabs = [];
  book.getSheets().forEach(function (s) {
    var range = olWeekRange(s.getName());
    if (range && range.end >= Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd")) tabs.push(s.getName());
  });
  if (dryRun) return json({ ok: true, dryRun: true, name: name, tabs: tabs });
  var psheet = pinSheet();
  var salt = randomSalt();
  var hash = sha256Hex(salt + ":" + pin);
  var pinRow = psheet.getLastRow() + 1;
  psheet.getRange(pinRow, 3).setNumberFormat("@");
  psheet.getRange(pinRow, 5, 1, 2).setNumberFormat("@");
  psheet.getRange(pinRow, 1, 1, 6).setValues([[name, "Staff", pin, "", salt, hash]]);
  pin = ""; pin2 = "";
  var stamp = olStamp();
  var at = data.leaveTitleRow ? data.leaveTitleRow : ol.getLastRow() + 1;
  if (data.leaveTitleRow) ol.insertRowBefore(data.leaveTitleRow);
  ol.getRange(at, 1, 1, 6).setValues([[name, olDaysText(offKeys), "'" + start, "New staff, site " + asSiteText(site), admin, "'" + stamp]]);
  var results = [];
  tabs.forEach(function (t) {
    var res = asAddPersonRow(book.getSheetByName(t), name, asSiteText(site), offKeys, start);
    results.push(t + ": " + (res.row ? "PER PERSON row " + res.row + " added" : res.note));
  });
  try {
    var log = book.getSheetByName(ROTA_EDIT_LOG);
    log.appendRow([stamp, admin, "Staff", "Add staff", name, "", "", name + ": Staff, site " + asSiteText(site) + ", weekly off " + (olDaysText(offKeys) || "none") + ", from " + start, results.join(" || ")]);
  } catch (err) { /* log optional */ }
  SpreadsheetApp.flush();
  return json({ ok: true, name: name, tabs: results });
}

// ---- Containers (admin) ------------------------------------------------------
// Tab "Containers" in the rota sheet. One row per incoming container:
// ID, Container ref/name, Supplier/notes, Arrival date, Arrival time (UK), Crew start time (UK),
// Status (Expected/Arrived/Cancelled), Added by, Updated, Applied tab, Applied day, Planning set,
// Unloading set, Flags. Columns J-N record what the feature wrote, so only its own delivery cells
// are cleared later.
// GET  ?action=containers&callback=cb -> {ok:true, containers:1, rows:[...]}
// POST {action:"containerSave", admin, auth, id|null, ref, notes, date, time, crewStart, status, dryRun}
// POST {action:"containerDelete", admin, auth, id, dryRun}   (marks Cancelled and clears its delivery cells)
// POST {action:"containerApplyPending", admin, auth, dryRun} (apply containers whose week tab now exists)
// When a container is added or moved into a week that has a tab, that day's existing F2&F3
// "Delivery planning" and "Delivery unloading" rows are filled (Roger plans; Roger, Vasu, Tharsan,
// Nanthu and Ram unload), skipping anyone off, on leave or on holiday, and anyone who would go over
// 3 tasks. PER PERSON and the week banner note are kept in line. Conflicts are returned and stored.
var CONTAINERS_VERSION = 1;
var CONTAINERS_TAB = "Containers";
var CT_HEADERS = ["ID", "Container ref/name", "Supplier/notes", "Arrival date", "Arrival time (UK)", "Crew start time (UK)", "Status", "Added by", "Updated", "Applied tab", "Applied day", "Planning set", "Unloading set", "Flags"];
var CT_CREW = ["Roger", "Vasu", "Tharsan", "Nanthu", "Ram"];
var CT_PLANNERS = ["Roger", "Nanthu"];
var CT_DAY_NAMES = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

function ctSheet(book, create) {
  var sheet = book.getSheetByName(CONTAINERS_TAB);
  if (!sheet && create) {
    sheet = book.insertSheet(CONTAINERS_TAB);
    sheet.getRange(1, 1, 1, CT_HEADERS.length).setValues([CT_HEADERS]).setFontWeight("bold");
  }
  return sheet;
}

function ctTime(value) {
  if (Object.prototype.toString.call(value) === "[object Date]") return Utilities.formatDate(value, "Europe/London", "HH:mm");
  var text = String(value == null ? "" : value).trim();
  var m = text.match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) return text;
  return ("0" + m[1]).slice(-2) + ":" + m[2];
}

function ctRead(sheet) {
  var out = [];
  if (!sheet) return out;
  var last = sheet.getLastRow();
  if (last < 2) return out;
  var values = sheet.getRange(1, 1, last, CT_HEADERS.length).getValues();
  for (var r = 1; r < values.length; r++) {
    var id = String(values[r][0] || "").trim();
    var date = olIso(values[r][3]);
    if (!id && !date) continue;
    out.push({
      row: r + 1, id: id, ref: String(values[r][1] || "").trim(), notes: String(values[r][2] || "").trim(),
      date: date, time: ctTime(values[r][4]), crewStart: ctTime(values[r][5]),
      status: String(values[r][6] || "Expected").trim() || "Expected",
      addedBy: String(values[r][7] || "").trim(), updated: String(values[r][8] || "").trim(),
      appliedTab: String(values[r][9] || "").trim(), appliedDay: String(values[r][10] || "").trim(),
      planningSet: String(values[r][11] || "").trim(), unloadingSet: String(values[r][12] || "").trim(),
      flags: String(values[r][13] || "").trim(),
    });
  }
  return out;
}

function ctPublic(c) {
  return { id: c.id, ref: c.ref, notes: c.notes, date: c.date, time: c.time, crewStart: c.crewStart, status: c.status,
    addedBy: c.addedBy, updated: c.updated, appliedTab: c.appliedTab, appliedDay: c.appliedDay, flags: c.flags };
}

function containersPayload() {
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  return { ok: true, containers: CONTAINERS_VERSION, rows: ctRead(ctSheet(book, false)).map(ctPublic) };
}

function ctNextId(list) {
  var max = 0;
  list.forEach(function (c) { var m = String(c.id).match(/^C(\d+)$/); if (m) max = Math.max(max, Number(m[1])); });
  return "C" + (max + 1);
}

function ctFindTab(book, iso) {
  var found = null;
  book.getSheets().forEach(function (s) {
    var range = olWeekRange(s.getName());
    if (range && iso >= range.start && iso <= range.end) found = s;
  });
  return found;
}

function ctJoinNames(names) {
  if (names.length <= 1) return names.join("");
  if (names.length === 2) return names[0] + " and " + names[1];
  return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}

function ctNormCell(text) {
  return rotaSplitNames(text).map(function (n) { return n.toLowerCase(); }).sort().join(",");
}

// Layout of one week tab: delivery rows, day columns, holidays, PER PERSON rows.
function ctWeekInfo(sheet) {
  var values = sheet.getDataRange().getDisplayValues();
  var info = { values: values, plan: null, unload: null, dayCols: {}, pRows: {}, pCols: {}, pStart: -1, holiday: {} };
  var section = "";
  var header = null;
  for (var r = 0; r < values.length; r++) {
    var kind = rotaSection(values[r][0]);
    if (kind) { section = kind; header = null; if (kind === "person") info.pStart = r; continue; }
    if (section === "f2" && /^task\s*\/\s*role$/i.test(String(values[r][0]).trim())) {
      header = {};
      for (var c = 1; c < values[r].length; c++) { var k = rotaDayKey(values[r][c]); if (k) header[k] = c; }
      info.dayCols = header;
      continue;
    }
    if (section === "f2" && header) {
      var t = rotaNorm(values[r][0]);
      if (/^delivery planning/.test(t) && !info.plan) info.plan = r;
      if (/^delivery unloading/.test(t) && !info.unload) info.unload = r;
    }
  }
  if (info.pStart >= 0) {
    var ph = -1;
    for (var q = info.pStart + 1; q < values.length; q++) if (/^name$/i.test(String(values[q][0]).trim())) { ph = q; break; }
    if (ph >= 0) {
      for (var pc = 1; pc < values[ph].length; pc++) { var pk = rotaDayKey(values[ph][pc]); if (pk) info.pCols[pk] = pc; }
      for (var pr = ph + 1; pr < values.length; pr++) { var pn = rotaName(values[pr][0]); if (pn) info.pRows[pn.toLowerCase()] = pr; }
    }
  }
  // Holiday day: every non-empty grid cell that day says holiday.
  var seen = {}, nonHoliday = {};
  section = ""; header = null;
  for (var r2 = 0; r2 < values.length; r2++) {
    var kind2 = rotaSection(values[r2][0]);
    if (kind2) { section = kind2; header = null; continue; }
    if (section !== "u3" && section !== "f2") continue;
    if (/^task\s*\/\s*role$/i.test(String(values[r2][0]).trim())) {
      header = {};
      for (var c2 = 1; c2 < values[r2].length; c2++) { var k2 = rotaDayKey(values[r2][c2]); if (k2) header[k2] = c2; }
      continue;
    }
    if (!header) continue;
    for (var d in header) {
      var cell = String(values[r2][header[d]] || "").trim();
      if (!cell) continue;
      seen[d] = true;
      if (!/^holiday/i.test(cell)) nonHoliday[d] = true;
    }
  }
  for (var dd in seen) info.holiday[dd] = !nonHoliday[dd];
  return info;
}

function ctUnavailable(info, ol, name, iso, dayKey) {
  if (dayKey === "sat") return "Saturday off";
  if (info.holiday[dayKey]) return "holiday";
  if (olLeaveOn(ol, name, iso)) return "on leave";
  var offs = olWeeklyOn(ol, name, iso);
  if (offs && offs.indexOf(dayKey) >= 0) return "weekly off";
  var pr = info.pRows[name.toLowerCase()];
  var col = info.pCols[dayKey];
  if (pr != null && col != null) {
    var cell = String(info.values[pr][col] || "").trim();
    if (/^(off|leave|holiday.*)$/i.test(cell)) return /leave/i.test(cell) ? "on leave" : /holiday/i.test(cell) ? "holiday" : "OFF";
  }
  return "";
}

// Tasks a person has that day, from PER PERSON plus grid cells, not counting the delivery lines
// being replaced. Suresh's fixed morning count is not counted (same rule as the page).
function ctTaskCount(info, name, dayKey, ignoreDelivery) {
  var lines = [];
  var pr = info.pRows[name.toLowerCase()];
  var col = info.pCols[dayKey];
  if (pr != null && col != null) lines = rotaLines(info.values[pr][col]);
  var count = 0;
  lines.forEach(function (l) {
    if (/minus\/doubt stock count/i.test(l)) return;
    if (ignoreDelivery && /delivery (planning|unloading)/i.test(l)) return;
    count++;
  });
  var grid = olGridTasks(info.values)[name.toLowerCase() + "|" + dayKey] || [];
  grid.forEach(function (g) {
    if (/minus\/doubt stock count/i.test(g.task)) return;
    if (ignoreDelivery && /delivery (planning|unloading)/i.test(g.task)) return;
    var already = lines.some(function (l) { return rotaLineMatchesTask(l, g.site === "Unit 3" ? "u3" : "f2", g.task); });
    if (!already) count++;
  });
  return { count: count, lines: lines, grid: grid };
}

function ctSetPersonLine(sheet, info, name, dayKey, task, add, changes) {
  var pr = info.pRows[name.toLowerCase()];
  var col = info.pCols[dayKey];
  if (pr == null || col == null) return;
  var before = String(info.values[pr][col] || "");
  var lines = rotaLines(before);
  var has = lines.some(function (l) { return rotaLineMatchesTask(l, "f2", task); });
  var after;
  if (add) {
    if (has) return;
    if (/^(off|leave|holiday.*)$/i.test(before.trim())) return;
    lines.push(rotaDefaultLine("f2", task));
    after = lines.join("\n");
  } else {
    if (!has) return;
    after = lines.filter(function (l) { return !rotaLineMatchesTask(l, "f2", task); }).join("\n");
  }
  info.values[pr][col] = after;
  changes.push({ person: name, day: CT_DAY_NAMES[dayKey], task: task, before: before, after: after });
  sheet.getRange(pr + 1, col + 1).setValue(after);
}

// Clear the delivery cells this container wrote on its applied day (only if unchanged since).
function ctClearApplied(book, c, changes, flags) {
  if (!c.appliedTab || !c.appliedDay) return;
  var sheet = book.getSheetByName(c.appliedTab);
  if (!sheet) return;
  var info = ctWeekInfo(sheet);
  var col = info.dayCols[c.appliedDay];
  if (col == null) return;
  [["plan", "Delivery planning", c.planningSet], ["unload", "Delivery unloading", c.unloadingSet]].forEach(function (x) {
    var row = info[x[0]];
    var written = x[2];
    if (row == null || !written) return;
    var current = String(info.values[row][col] || "").trim();
    if (ctNormCell(current) !== ctNormCell(written)) {
      if (current) flags.push(c.appliedTab + ": " + x[1] + " " + CT_DAY_NAMES[c.appliedDay] + " was changed by hand since (now \"" + current + "\"), so it was left as it is.");
      return;
    }
    rotaSplitNames(written).forEach(function (n) { ctSetPersonLine(sheet, info, n, c.appliedDay, x[1], false, changes); });
    changes.push({ tab: c.appliedTab, cell: x[1] + " " + CT_DAY_NAMES[c.appliedDay], before: current, after: "" });
    info.values[row][col] = "";
    sheet.getRange(row + 1, col + 1).setValue("");
  });
  ctUpdateBanner(book, sheet);
}

function ctApply(book, c, ol, changes, flags) {
  var result = { appliedTab: "", appliedDay: "", planningSet: "", unloadingSet: "" };
  if (/^cancelled$/i.test(c.status)) return result;
  var sheet = ctFindTab(book, c.date);
  if (!sheet) { flags.push("No week tab yet for " + ctDayLabel(c.date) + ". The container stays in the Containers tab until that week is drafted."); return result; }
  var todayIso = Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd");
  var range = olWeekRange(sheet.getName());
  if (range.end < todayIso) { flags.push("Week " + sheet.getName() + " has ended; its tasks were not changed."); return result; }
  var dayKey = olDayKey(c.date);
  var info = ctWeekInfo(sheet);
  if (!info.plan && !info.unload) { flags.push(sheet.getName() + " has no Delivery planning or Delivery unloading row at F2&F3. No task row was added."); return result; }
  if (!info.plan) flags.push(sheet.getName() + " has no Delivery planning row at F2&F3.");
  if (!info.unload) flags.push(sheet.getName() + " has no Delivery unloading row at F2&F3.");
  var col = info.dayCols[dayKey];
  if (dayKey === "sat") { flags.push(ctDayLabel(c.date) + " is a Saturday (off for everyone). No delivery tasks were added."); return result; }
  if (col == null) { flags.push(sheet.getName() + " has no column for " + ctDayLabel(c.date) + "."); return result; }
  if (info.holiday[dayKey]) { flags.push(ctDayLabel(c.date) + " is " + (dayKey === "sat" ? "a Saturday" : "a holiday") + " (LEDSone off). No delivery tasks were added."); return result; }
  var label = ctDayLabel(c.date);

  // Planning
  var planners = [];
  if (info.plan) {
    var cur = String(info.values[info.plan][col] || "").trim();
    if (cur && !/^holiday/i.test(cur)) {
      planners = rotaSplitNames(cur);
      flags.push(label + ": Delivery planning already has " + cur + "; left as it is.");
    } else {
      for (var i = 0; i < CT_PLANNERS.length && !planners.length; i++) {
        var p = CT_PLANNERS[i];
        var why = ctUnavailable(info, ol, p, c.date, dayKey);
        if (why) { flags.push(label + ": " + p + " not planned (" + why + ")."); continue; }
        var tc = ctTaskCount(info, p, dayKey, true);
        if (tc.count + 1 > 3) { flags.push(label + ": " + p + " not planned (would have " + (tc.count + 1) + " tasks)."); continue; }
        planners = [p];
      }
      if (!planners.length) flags.push("⚠ " + label + ": nobody available for Delivery planning.");
    }
  }
  // Unloading crew
  var crew = [];
  var unloadCur = info.unload ? String(info.values[info.unload][col] || "").trim() : "";
  var keepUnload = Boolean(unloadCur && !/^holiday/i.test(unloadCur));
  if (keepUnload) {
    crew = rotaSplitNames(unloadCur);
    flags.push(label + ": Delivery unloading already has " + unloadCur + "; left as it is.");
  } else if (info.unload) {
    CT_CREW.forEach(function (n) {
      var why = ctUnavailable(info, ol, n, c.date, dayKey);
      if (why) { if (n !== "Ram") flags.push(label + ": " + n + " not unloading (" + why + ")."); return; }
      var tc = ctTaskCount(info, n, dayKey, true);
      var extra = planners.indexOf(n) >= 0 ? 1 : 0;
      if (tc.count + extra + 1 > 3) { flags.push(label + ": " + n + " not unloading (would have " + (tc.count + extra + 1) + " tasks)."); return; }
      crew.push(n);
    });
    if (!crew.length) flags.push("⚠ " + label + ": nobody available for Delivery unloading.");
  }
  // Overlap flags: crew who also pack or have other F2&F3 work that day.
  var seenFlag = {};
  crew.concat(planners).forEach(function (n) {
    if (seenFlag[n]) return;
    seenFlag[n] = true;
    var tc = ctTaskCount(info, n, dayKey, true);
    var packing = tc.grid.some(function (g) { return g.site === "F2&F3" && /^packing$/i.test(g.task.trim()); }) || tc.lines.some(function (l) { return /^f2f3\s+packing$/i.test(l.trim()); });
    if (packing) flags.push("⚠ " + n + " is on Packing on " + label + " and also on container " + (crew.indexOf(n) >= 0 ? "unloading" : "planning") + ".");
  });

  if (info.plan && planners.length && !(String(info.values[info.plan][col] || "").trim() && !/^holiday/i.test(String(info.values[info.plan][col] || "").trim()))) {
    var before = String(info.values[info.plan][col] || "").trim();
    var text = ctJoinNames(planners);
    sheet.getRange(info.plan + 1, col + 1).setValue(text);
    info.values[info.plan][col] = text;
    changes.push({ tab: sheet.getName(), cell: "Delivery planning " + CT_DAY_NAMES[dayKey], before: before, after: text });
    planners.forEach(function (n) { ctSetPersonLine(sheet, info, n, dayKey, "Delivery planning", true, changes); });
    result.planningSet = text;
  } else if (info.plan && planners.length) {
    result.planningSet = "";
  }
  if (info.unload && crew.length && !keepUnload) {
    var beforeU = String(info.values[info.unload][col] || "").trim();
    var textU = ctJoinNames(crew);
    sheet.getRange(info.unload + 1, col + 1).setValue(textU);
    info.values[info.unload][col] = textU;
    changes.push({ tab: sheet.getName(), cell: "Delivery unloading " + CT_DAY_NAMES[dayKey], before: beforeU, after: textU });
    crew.forEach(function (n) { ctSetPersonLine(sheet, info, n, dayKey, "Delivery unloading", true, changes); });
    result.unloadingSet = textU;
  }
  result.appliedTab = sheet.getName();
  result.appliedDay = dayKey;
  ctUpdateBanner(book, sheet);
  return result;
}

function ctDayLabel(iso) {
  return CT_DAY_NAMES[olDayKey(iso)] + " " + olShortDate(iso);
}

function ctBannerText(c) {
  var s = "Container delivery " + ctDayLabel(c.date);
  var bits = [];
  if (c.time) {
    var end = ctAddMinutes(c.time, 180);
    bits.push("unloading " + c.time + "–" + end + " UK (F2&F3)");
  }
  if (c.crewStart) bits.push("delivery crew start work at F2&F3 at " + c.crewStart + " UK");
  return bits.length ? s + ": " + bits.join("; ") + "." : s + ".";
}

function ctAddMinutes(hhmm, mins) {
  var m = String(hhmm).match(/^(\d{2}):(\d{2})$/);
  if (!m) return "";
  var t = Number(m[1]) * 60 + Number(m[2]) + mins;
  return ("0" + Math.floor(t / 60)).slice(-2) + ":" + ("0" + (t % 60)).slice(-2);
}

// Replace the container sentences in row 1 column B, keeping the other notes.
function ctUpdateBanner(book, sheet) {
  var range = olWeekRange(sheet.getName());
  if (!range) return;
  var list = ctRead(ctSheet(book, false)).filter(function (c) {
    return !/^cancelled$/i.test(c.status) && c.date >= range.start && c.date <= range.end;
  }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  var note = String(sheet.getRange(1, 2).getDisplayValue() || "");
  var parts = note.split(/(?<=\.)\s+/).filter(function (p) { return p.trim() && !/^container delivery\b/i.test(p.trim()) && !/^no container\b/i.test(p.trim()); });
  var text;
  if (!list.length) text = ["No container this week."].concat(parts).join(" ");
  else if (list.length === 1) text = [ctBannerText(list[0])].concat(parts).join(" ");
  else {
    var days = list.map(function (c) { return ctDayLabel(c.date); });
    var joined = days.length === 2 ? days.join(" & ") : days.join(", ");
    var same = list.every(function (c) { return c.time === list[0].time && c.crewStart === list[0].crewStart; });
    var head = "Container delivery " + joined;
    if (same && list[0].time) {
      head += ": unloading " + list[0].time + "–" + ctAddMinutes(list[0].time, 180) + " UK (F2&F3)";
      if (list[0].crewStart) head += "; delivery crew start work at F2&F3 at " + list[0].crewStart + " UK";
    }
    text = [head + "."].concat(parts).join(" ");
  }
  if (text !== note) sheet.getRange(1, 2).setValue(text);
}

function ctWriteRow(sheet, row, c) {
  sheet.getRange(row, 1, 1, CT_HEADERS.length).setNumberFormat("@");
  sheet.getRange(row, 1, 1, CT_HEADERS.length).setValues([[c.id, c.ref, c.notes, c.date, c.time, c.crewStart, c.status, c.addedBy, c.updated, c.appliedTab, c.appliedDay, c.planningSet, c.unloadingSet, c.flags]]);
}

function ctDescribe(c) {
  return (c.ref || c.id) + ": " + ctDayLabel(c.date) + (c.time ? " " + c.time : "") + (c.crewStart ? ", crew start " + c.crewStart : "") + ", " + c.status + (c.notes ? " (" + c.notes + ")" : "");
}

function ctLog(book, admin, what, before, after, changes, flags) {
  try {
    var log = book.getSheetByName(ROTA_EDIT_LOG);
    var pp = changes.filter(function (x) { return x.person; }).map(function (x) { return x.person + " " + x.day + " " + x.task + " " + JSON.stringify(x.before) + " -> " + JSON.stringify(x.after); }).join(" | ");
    var cells = changes.filter(function (x) { return x.cell; }).map(function (x) { return x.tab + " " + x.cell + " " + JSON.stringify(x.before) + " -> " + JSON.stringify(x.after); }).join(" | ");
    var detail = [cells, pp].filter(Boolean).join(" || ");
    if (flags.length) detail += (detail ? " || " : "") + "Flags: " + flags.join("; ");
    log.appendRow([Utilities.formatDate(new Date(), "Europe/London", "yyyy-MM-dd HH:mm"), admin, CONTAINERS_TAB, "Containers", what, "", before, after, detail]);
  } catch (err) { /* log optional */ }
}

function ctValidTime(t) {
  return t === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

function containerSave(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can change containers." });
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var sheet = ctSheet(book, true);
  var list = ctRead(sheet);
  var id = String(body.id || "").trim();
  var existing = null;
  if (id) {
    existing = list.filter(function (c) { return c.id === id; })[0] || null;
    if (!existing) return json({ ok: false, error: "Container not found." });
  }
  var date = olIso(body.date);
  if (!olValidIso(date)) return json({ ok: false, error: "Choose a valid arrival date." });
  var time = ctTime(body.time);
  var crew = ctTime(body.crewStart);
  if (!ctValidTime(time) || !ctValidTime(crew)) return json({ ok: false, error: "Use times like 11:00." });
  var status = String(body.status || "Expected").trim();
  if (["Expected", "Arrived", "Cancelled"].indexOf(status) < 0) status = "Expected";
  var ref = String(body.ref || "").trim().slice(0, 80) || ("Container " + ctDayLabel(date));
  var notes = String(body.notes || "").trim().slice(0, 200);
  var dryRun = Boolean(body.dryRun);
  var dup = list.filter(function (c) { return c.date === date && c.id !== id && !/^cancelled$/i.test(c.status); })[0];
  if (dup) return json({ ok: false, error: "There is already a container on " + ctDayLabel(date) + " (" + dup.ref + ")." });
  var ol = olRead(olSheet(book, false));
  var changes = [];
  var flags = [];
  var c = { id: existing ? existing.id : ctNextId(list), ref: ref, notes: notes, date: date, time: time, crewStart: crew, status: status,
    addedBy: existing ? existing.addedBy : admin, updated: olStamp(), appliedTab: "", appliedDay: "", planningSet: "", unloadingSet: "", flags: "" };
  if (dryRun) return json({ ok: true, dryRun: true, container: ctPublic(c) });
  if (existing && existing.appliedTab) ctClearApplied(book, existing, changes, flags);
  var res = ctApply(book, c, ol, changes, flags);
  c.appliedTab = res.appliedTab; c.appliedDay = res.appliedDay; c.planningSet = res.planningSet; c.unloadingSet = res.unloadingSet;
  c.flags = flags.join("\n");
  var row = existing ? existing.row : Math.max(sheet.getLastRow() + 1, 2);
  ctWriteRow(sheet, row, c);
  SpreadsheetApp.flush();
  // Banner again after the row is written (ctApply ran before the new row existed).
  if (c.appliedTab && book.getSheetByName(c.appliedTab)) ctUpdateBanner(book, book.getSheetByName(c.appliedTab));
  if (existing && existing.appliedTab && existing.appliedTab !== c.appliedTab && book.getSheetByName(existing.appliedTab)) ctUpdateBanner(book, book.getSheetByName(existing.appliedTab));
  ctLog(book, admin, existing ? "Container changed" : "Container added", existing ? ctDescribe(existing) : "", ctDescribe(c), changes, flags);
  SpreadsheetApp.flush();
  return json({ ok: true, container: ctPublic(c), changes: changes, flags: flags, rows: ctRead(sheet).map(ctPublic) });
}

function containerDelete(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can change containers." });
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var sheet = ctSheet(book, false);
  var list = ctRead(sheet);
  var id = String(body.id || "").trim();
  var existing = list.filter(function (c) { return c.id === id; })[0];
  if (!existing) return json({ ok: false, error: "Container not found." });
  if (body.dryRun) return json({ ok: true, dryRun: true });
  var changes = [];
  var flags = [];
  if (existing.appliedTab) ctClearApplied(book, existing, changes, flags);
  var c = {};
  for (var k in existing) c[k] = existing[k];
  c.status = "Cancelled";
  c.updated = olStamp();
  c.appliedTab = ""; c.appliedDay = ""; c.planningSet = ""; c.unloadingSet = "";
  c.flags = flags.join("\n");
  ctWriteRow(sheet, existing.row, c);
  SpreadsheetApp.flush();
  if (existing.appliedTab && book.getSheetByName(existing.appliedTab)) ctUpdateBanner(book, book.getSheetByName(existing.appliedTab));
  ctLog(book, admin, "Container cancelled", ctDescribe(existing), ctDescribe(c), changes, flags);
  SpreadsheetApp.flush();
  return json({ ok: true, container: ctPublic(c), changes: changes, flags: flags, rows: ctRead(sheet).map(ctPublic) });
}

// Apply containers that were saved before their week tab existed.
function containerApplyPending(body) {
  var admin = String(body.admin || "").trim();
  if (!rotaAdminOk(admin, body.auth)) return json({ ok: false, error: "Only admins can change containers." });
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var sheet = ctSheet(book, false);
  var ol = olRead(olSheet(book, false));
  var done = [];
  ctRead(sheet).forEach(function (c) {
    if (/^cancelled$/i.test(c.status) || c.appliedTab) return;
    if (!ctFindTab(book, c.date)) return;
    if (body.dryRun) { done.push(c.id); return; }
    var changes = [];
    var flags = [];
    var res = ctApply(book, c, ol, changes, flags);
    c.appliedTab = res.appliedTab; c.appliedDay = res.appliedDay; c.planningSet = res.planningSet; c.unloadingSet = res.unloadingSet;
    c.flags = flags.join("\n");
    c.updated = olStamp();
    ctWriteRow(sheet, c.row, c);
    SpreadsheetApp.flush();
    if (c.appliedTab && book.getSheetByName(c.appliedTab)) ctUpdateBanner(book, book.getSheetByName(c.appliedTab));
    ctLog(book, admin, "Container applied to new week", "", ctDescribe(c), changes, flags);
    done.push(c.id);
  });
  return json({ ok: true, applied: done, rows: ctRead(sheet).map(ctPublic) });
}

// ---- Edit history (admin) ----------------------------------------------------
// GET ?action=editHistory&admin=..&auth=..&callback=cb -> {ok:true, editHistory:1, rows:[...]} newest first.
// auth is the same derived token the save actions use (not the password). PINs, hashes and passwords
// are stripped from every field.
var EDIT_HISTORY_VERSION = 1;

function ehClean(text) {
  var s = String(text == null ? "" : text);
  s = s.replace(/\b(pin|password|passcode|hash|salt)\b\s*[:=]\s*\S+/gi, "$1: [hidden]");
  s = s.replace(/\b[0-9a-f]{16,}\b/gi, "[hidden]");
  return s;
}

function ehType(tab, site, task) {
  var t = String(task || "");
  if (/^Add task/i.test(t)) return "Add task";
  if (/^Delete task/i.test(t)) return "Delete task";
  if (tab === CONTAINERS_TAB) return "Containers";
  if (tab === "Staff offs & leave") return /leave/i.test(t) ? "Leave" : "Weekly off";
  if (tab === "Staff" || /^Add staff/i.test(site)) return "Add staff";
  if (/helper/i.test(t)) return "Rota change";
  return "Name edit";
}

function editHistoryPayload(params) {
  var admin = String(params.admin || "").trim();
  if (!rotaAdminOk(admin, params.auth)) return { ok: false, error: "Only admins can see the edit history." };
  var book = SpreadsheetApp.openById(ROTA_SHEET_ID);
  var log = book.getSheetByName(ROTA_EDIT_LOG);
  var rows = [];
  if (log && log.getLastRow() > 1) {
    var values = log.getRange(2, 1, log.getLastRow() - 1, 9).getValues();
    var tz = book.getSpreadsheetTimeZone();
    values.forEach(function (v, i) {
      var when = v[0];
      var stamp = Object.prototype.toString.call(when) === "[object Date]" ? Utilities.formatDate(when, tz, "yyyy-MM-dd HH:mm") : String(when || "").trim();
      if (!v[1] && !v[2] && !v[4]) return;
      rows.push({
        row: i + 2, when: stamp, who: ehClean(v[1]), week: ehClean(v[2]), site: ehClean(v[3]), task: ehClean(v[4]), day: ehClean(v[5]),
        before: ehClean(v[6]), after: ehClean(v[7]), details: ehClean(v[8]), type: ehType(String(v[2] || "").trim(), String(v[3] || ""), String(v[4] || "")),
      });
    });
  }
  rows.reverse();
  return { ok: true, editHistory: EDIT_HISTORY_VERSION, rows: rows };
}
