/* Two-way sync: this Google Sheet <-> the Client list or Task codes tabs in Virtuoso System.
   Paste into Extensions > Apps Script, save, reload the sheet, then use the "App sync" menu.
   The sync key decides which part of the app this sheet talks to. Never write the key into this code.
   Only tabs that already exist in the app (same name) and only rows below the heading row are synced.
   Password columns and cells that look like passwords are never read from or written to either side. Formulas are never written.
   Rows are matched by their first two columns. Deleting a row is NOT copied across; it is listed in SYNC LOG.
   If the same cell differs on both sides, this sheet wins and the app's value is written in SYNC LOG. */
var SUPABASE_URL = 'https://kpxqqntkbepaeosscaba.supabase.co';
var SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtweHFxbnRrYmVwYWVvc3NjYWJhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMDY2OTUsImV4cCI6MjEwODU4MjY5NX0.s_NuDev4ki0YyVJYEcxBLbInPs9TXrBI4WAusMhGHVI'; // public by design

function onOpen() {
  SpreadsheetApp.getUi().createMenu('App sync')
    .addItem('1. Enter sync key', 'enterKey').addItem('2. Preview (changes nothing)', 'preview')
    .addItem('3. Start syncing', 'startSync').addSeparator().addItem('Sync now', 'syncNow').addItem('Stop syncing', 'stopSync').addToUi();
}
function enterKey() {
  var ui = SpreadsheetApp.getUi(), r = ui.prompt('App sync', 'Paste the sync key:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var key = r.getResponseText().trim();
  rpc_('sheet_sync_stamp', { p_key: key });
  PropertiesService.getScriptProperties().setProperty('SYNC_KEY', key);
  ui.alert('The key works. Next: App sync > Preview.');
}
function preview() { var n = run_(true); SpreadsheetApp.getUi().alert(n + ' line(s) written to the SYNC LOG tab. Nothing else was changed.'); }
function startSync() {
  run_(false); stopSync();
  ScriptApp.newTrigger('everyMinute').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  SpreadsheetApp.getUi().alert('Syncing is on. See the SYNC LOG tab for anything that needs attention.');
}
function stopSync() { ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); }); }
function syncNow() { run_(false); }
function onSheetEdit(e) { if (e && e.range && e.range.getSheet().getName() === 'SYNC LOG') return; run_(false); }
/* Cheap check each minute; a full sync when the app changed, and every 10 minutes for changes made by other programs. */
function everyMinute() {
  var p = PropertiesService.getScriptProperties(), stamp = rpc_('sheet_sync_stamp', { p_key: p.getProperty('SYNC_KEY') });
  if (stamp !== p.getProperty('STAMP') || Date.now() - Number(p.getProperty('FULL') || 0) > 590000) run_(false);
}

function rpc_(name, body) {
  var r = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    headers: { apikey: SUPABASE_ANON, Authorization: 'Bearer ' + SUPABASE_ANON } });
  if (r.getResponseCode() >= 300) throw new Error('App refused (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
  var t = r.getContentText(); return t ? JSON.parse(t) : null;
}
function colNo_(l) { var n = 0; for (var i = 0; i < l.length; i++) n = n * 26 + l.charCodeAt(i) - 64; return n; }
/* Columns the app may never write into the sheet, because the sheet's own checks (who may approve, no back-dating)
   only run when a person types in the sheet. These go one way: sheet to app. */
var SHEET_ONLY = { 'tc:New Requests': ['A', 'H', 'K'] };
var SECRET = /pass ?word\s*[:=\-]|\b(pwd?|pin)\s*[:=]|pass ?word\s+is\b/i, HIDDEN = 'Not stored (password)';
function colNo_(l) { var n = 0; for (var i = 0; i < l.length; i++) n = n * 26 + l.charCodeAt(i) - 64; return n; }
function colL_(n) { var s = ''; while (n) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s; }
/* dates compare as dd/mm/yyyy on both sides (the sheet may show 9/11/2026 where the app holds 09/11/2026) */
function norm_(v) {
  var s = String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').slice(0, 2000);
  return s.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, function (m, d, mo, y) { return ('0' + d).slice(-2) + '/' + ('0' + mo).slice(-2) + '/' + y; });
}
/* equal apart from spacing, or the same number apart from rounding noise */
function same_(a, b) {
  var x = a.replace(/\s+/g, ' ').trim(), y = b.replace(/\s+/g, ' ').trim(), n = /^-?\d+(\.\d+)?(e-?\d+)?$/i;
  if (x === y) return true;
  return n.test(x) && n.test(y) && Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x));
}
/* same rule as the app's Excel import: the heading row */
function headRow_(vals, codes) {
  for (var i = 0; i < Math.min(vals.length, codes ? 5 : 10); i++) {
    if (codes) { if (vals[i].filter(function (v) { return v !== ''; }).length >= 3) return i + 1; }
    else if (vals[i].slice(0, 3).some(function (v) { return /^client$/i.test(String(v).trim()); })) return i + 1;
  }
  return 0;
}
/* rows keyed by their first two filled-in identity columns; repeats are numbered in order */
function keyed_(list, idCols) {
  var out = {}, count = {};
  list.forEach(function (r) {
    var k = idCols.map(function (c) { return (r.cells[c] || '').trim().toLowerCase(); }).join(' | ');
    if (!k.replace(/[ |]/g, '')) k = 'row';
    count[k] = (count[k] || 0) + 1; out[k + ' #' + count[k]] = r;
  });
  return out;
}

function run_(dry) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 0;
  try { return sync_(dry); }
  catch (err) { log_(['Sync failed: ' + err.message]); throw err; }
  finally { lock.releaseLock(); }
}
function log_(lines) {
  if (!lines.length) return;
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('SYNC LOG');
  if (!sh) { sh = ss.insertSheet('SYNC LOG', ss.getSheets().length); sh.appendRow(['When', 'What happened']); sh.setColumnWidth(1, 150); sh.setColumnWidth(2, 800); }
  var now = new Date();
  sh.getRange(sh.getLastRow() + 1, 1, lines.length, 2).setValues(lines.map(function (l) { return [now, /^[=+]/.test(l) ? "'" + l : l]; }));
}

function sync_(dry) {
  var key = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!key) throw new Error('Enter the sync key first (App sync menu).');
  var got = rpc_('sheet_sync_read', { p_key: key }), codes = got.scope === 'codes', base = got.base || {}, logged = base.logged || {};
  var notes = [], seen = {}, updates = [], inserts = [], writes = [], appends = [], nextBase = {}, matched = 0;
  function once(msg) { if (!logged[msg] && !seen[msg]) notes.push(msg); seen[msg] = 1; }
  if (!got.rows.length) throw new Error('Import the ' + (codes ? 'task codes' : 'client list') + ' Excel file into the app first.');
  var app = {};
  got.rows.forEach(function (r) { (app[r.sheet] = app[r.sheet] || []).push(r); });

  SpreadsheetApp.getActive().getSheets().forEach(function (sh) {
    var title = sh.getName(), name = ((codes ? 'tc:' : '') + title).slice(0, 80);
    if (title === 'SYNC LOG') return;
    if (!app[name]) { once(title + ': there is no tab with this name in the app, so it is not synced.'); return; }
    if (!sh.getLastRow()) return;
    var range = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()), vals = range.getDisplayValues(), forms = range.getFormulas(), raws = range.getValues();
    var hr = headRow_(vals, codes);
    if (!hr) { once(title + ': no heading row was found, so it is not synced.'); return; }
    var appHead = app[name].filter(function (r) { return r.pos === 0; })[0] || { cells: {} };
    var appPw = app[name].filter(function (r) { return r.pos <= 0; });
    var cols = [], width = sh.getLastColumn();
    for (var n = 1; n <= width; n++) {
      var col = colL_(n);
      var secret = vals.slice(0, hr).some(function (v) { return /pass ?word/i.test(v[n - 1]); }) || appPw.some(function (r) { return /pass ?word/i.test(r.cells[col] || ''); });
      if (secret) continue;
      if (norm_(vals[hr - 1][n - 1]).trim() !== norm_(appHead.cells[col]).trim()) { once(title + ' column ' + col + ': the heading differs from the app, so this column is not synced.'); continue; }
      cols.push(col);
    }
    if (!codes && /planning|client list/i.test(title) && !vals.slice(0, hr).some(function (v) { return v.some(function (x) { return /pass ?word/i.test(x); }); })) {
      once(title + ': expected a password column heading, so this tab is not synced.'); return;
    }
    if (!cols.length) return;
    matched++;
    var clientCol = cols.filter(function (col) { return /^client$/i.test(norm_(appHead.cells[col]).trim()); })[0];
    var idCols = !codes && clientCol ? [clientCol] : cols.slice(0, 2), sheetRows = [], last = hr;
    for (var i = hr; i < vals.length; i++) {
      var c = {}, at = {}, filled = false;
      cols.forEach(function (col) {
        var j = colNo_(col) - 1, v = typeof raws[i][j] === 'number' ? String(raws[i][j]) : norm_(vals[i][j]), hide = SECRET.test(v);
        c[col] = hide ? HIDDEN : v; at[col] = { row: i + 1, col: j + 1, formula: !!forms[i][j], hide: hide };
        if (v !== '') filled = true;
      });
      if (filled) { sheetRows.push({ cells: c, at: at }); last = i + 1; }
    }
    var appRows = app[name].filter(function (r) { return r.pos > 0; }).map(function (r) {
      var c = {}; cols.forEach(function (col) { c[col] = norm_(r.cells[col]); });
      return { id: r.id, raw: r.cells, cells: c };
    }).filter(function (r) { return cols.some(function (col) { return r.cells[col] !== ''; }); });
    var B = (base.tabs || {})[name] || {}, S = keyed_(sheetRows, idCols), A = keyed_(appRows, idCols);
    if (Object.keys(B).length > 4 && sheetRows.length < Object.keys(B).length / 2) throw new Error(title + ' has lost more than half of its rows since the last sync; nothing was synced.');
    /* a row whose identity columns were edited: match it to the row it was at the last sync */
    [S, A].forEach(function (side) {
      var lost = Object.keys(B).filter(function (k) { return !side[k] && !B[k].gone; });
      Object.keys(side).filter(function (k) { return !B[k]; }).forEach(function (k) {
        var hits = lost.filter(function (old) {
          var same = 0, diff = 0;
          cols.forEach(function (col) { var was = B[old].cells[col] || '', now = side[k].cells[col]; if (was !== now) diff++; else if (was !== '') same++; });
          return diff <= 1 && same >= 1;
        });
        if (hits.length === 1) { side[hits[0]] = side[k]; delete side[k]; lost.splice(lost.indexOf(hits[0]), 1); }
      });
    });
    /* first run: pair rows that differ only in the second identity column, when the first column is unique on both sides */
    var spare = function (side, other, v) { return Object.keys(side).filter(function (k) { return !other[k] && !B[k] && (side[k].cells[idCols[0]] || '').trim().toLowerCase() === v; }); };
    Object.keys(S).filter(function (k) { return !A[k] && !B[k]; }).forEach(function (k) {
      var v = (S[k].cells[idCols[0]] || '').trim().toLowerCase(), mineS = spare(S, A, v), theirs = spare(A, S, v);
      if (v && mineS.length === 1 && theirs.length === 1) { A[k] = A[theirs[0]]; delete A[theirs[0]]; }
    });
    var out = nextBase[name] = {}, keys = {};
    [S, A, B].forEach(function (m) { Object.keys(m).forEach(function (k) { keys[k] = 1; }); });
    Object.keys(keys).forEach(function (k) {
      var s = S[k], a = A[k], b = B[k], label = title + ': ' + k.replace(/ #1$/, '');
      if (s && a) {
        var cells = {};
        cols.forEach(function (col) {
          var sv = s.cells[col], av = a.cells[col], bv = b && b.cells ? b.cells[col] : undefined;
          if (same_(sv, av)) { cells[col] = sv; return; }
          if (s.at[col].hide || av === HIDDEN || SECRET.test(av)) { cells[col] = bv; return; }
          var oneWay = (SHEET_ONLY[name] || []).indexOf(col) >= 0;
          if (oneWay && av !== '' && av !== bv) once(label + ' column ' + col + ': the app value "' + av + '" was not accepted. This column can only be filled in the sheet.');
          var toSheet = !oneWay && (bv === undefined ? sv === '' : sv === bv);
          if (toSheet) {
            if (s.at[col].formula) { once(label + ' column ' + col + ' holds a formula in the sheet, so the app value was not written.'); cells[col] = bv; return; }
            writes.push({ sh: sh, at: s.at[col], val: av, label: label + ' column ' + col, cells: cells, col: col, was: bv });
          } else {
            if (av !== '' && (bv === undefined || av !== bv)) notes.push(label + ' column ' + col + ': both sides differed. Kept the sheet value "' + sv + '"; the app had "' + av + '".');
            updates.push({ u: { id: a.id, col: col, old: String(a.raw[col] === undefined ? '' : a.raw[col]), val: sv }, cells: cells, col: col, was: bv });
          }
          cells[col] = toSheet ? av : sv;
        });
        out[k] = { cells: cells };
      } else if (s) {
        if (b) { once(label + ' was deleted in the app. It is still in the sheet.'); out[k] = { cells: b.cells, gone: 'app' }; }
        else { inserts.push({ sheet: name, cells: s.cells }); out[k] = { cells: s.cells }; }
      } else if (a) {
        if (b) { once(label + ' was removed from the sheet. It is still in the app.'); out[k] = { cells: b.cells, gone: 'sheet' }; }
        else {
          var copy = {};
          cols.forEach(function (col) {
            var blocked = (SHEET_ONLY[name] || []).indexOf(col) >= 0;
            if (blocked && a.cells[col] !== '') once(label + ' column ' + col + ': "' + a.cells[col] + '" was not copied. Fill this column in the sheet.');
            copy[col] = blocked ? '' : a.cells[col];
          });
          appends.push({ sh: sh, row: ++last, cells: copy, label: label }); out[k] = { cells: copy };
        }
      }
    });
  });
  if (!matched) throw new Error('No tab in this sheet matches a tab in the app; nothing was synced.');

  if (dry) {
    var plan = ['PREVIEW: ' + updates.length + ' cell(s) would change in the app, ' + inserts.length + ' row(s) would be added to the app, ' + writes.length + ' cell(s) would change here, ' + appends.length + ' row(s) would be added here.'];
    log_(plan.concat(notes)); return plan.length + notes.length;
  }
  /* text that starts like a formula is written as plain text */
  function safe(v) { return /^[=+]/.test(v) ? "'" + v : v; }
  writes.forEach(function (w) {
    try { w.sh.getRange(w.at.row, w.at.col).setValue(safe(w.val)); }
    catch (e) { notes.push(w.label + ': the sheet refused the app value (' + e.message + ').'); w.cells[w.col] = w.was; }
  });
  appends.forEach(function (p) {
    if (p.row > p.sh.getMaxRows()) p.sh.insertRowsAfter(p.sh.getMaxRows(), 1);
    Object.keys(p.cells).forEach(function (col) {
      var v = p.cells[col]; if (v === '' || v === HIDDEN) return;
      try { p.sh.getRange(p.row, colNo_(col)).setValue(safe(v)); }
      catch (e) { notes.push(p.label + ' column ' + col + ': the sheet refused the app value.'); }
    });
  });
  for (var x = 0; x < Math.max(updates.length, inserts.length); x += 200) {
    var batch = updates.slice(x, x + 200);
    var res = rpc_('sheet_sync_apply', { p_key: key, p_updates: batch.map(function (y) { return y.u; }), p_inserts: inserts.slice(x, x + 200) });
    res.failed.forEach(function (i) { var y = batch[i]; y.cells[y.col] = y.was; });
  }
  rpc_('sheet_sync_save', { p_key: key, p_base: { tabs: nextBase, logged: seen } });
  log_(notes);
  var p = PropertiesService.getScriptProperties();
  p.setProperty('STAMP', rpc_('sheet_sync_stamp', { p_key: key })); p.setProperty('FULL', String(Date.now()));
  return notes.length;
}
