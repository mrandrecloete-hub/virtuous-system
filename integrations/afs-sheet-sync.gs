/* Two-way sync: this Google Sheet <-> the AFS tracker in Virtuoso System.
   Paste into Extensions > Apps Script, save, reload the sheet, then use the "App sync" menu.
   The sync key is typed into a prompt and kept in the script's own properties; never write it into this code.
   Synced: input cells of TO COMPLETE, WEEKLY LOG, MONTHLY LOG and the SETTINGS values. Formulas are never written.
   Rows are matched by client + year end (logs by date). Deleting a row is NOT copied across; it is listed in SYNC LOG.
   If the same cell changed on both sides since the last sync, this sheet wins and the app's value is written in SYNC LOG. */
var SUPABASE_URL = 'https://kpxqqntkbepaeosscaba.supabase.co';
var SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtweHFxbnRrYmVwYWVvc3NjYWJhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMDY2OTUsImV4cCI6MjEwODU4MjY5NX0.s_NuDev4ki0YyVJYEcxBLbInPs9TXrBI4WAusMhGHVI'; // public by design

var INPUT = 'B C D E F J Q R S T U V W Z AA AB AC AE AF AH'.split(' ');
var LOGCOLS = 'A B C D E F G H I J K L M N O P Q'.split(' ');
var SETCELLS = { A: 'B3', B: 'B4', C: 'B5', D: 'B6', E: 'B7', F: 'B8', G: 'C13', H: 'C14', I: 'C15', J: 'C16', K: 'C17', L: 'C18', M: 'C19', N: 'C20' };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('App sync')
    .addItem('1. Enter sync key', 'enterKey').addItem('2. Preview (changes nothing)', 'preview')
    .addItem('3. Start syncing', 'startSync').addSeparator().addItem('Sync now', 'syncNow').addItem('Stop syncing', 'stopSync').addToUi();
}
function enterKey() {
  var ui = SpreadsheetApp.getUi(), r = ui.prompt('App sync', 'Paste the sync key:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var key = r.getResponseText().trim();
  rpc_('afs_sync_stamp', { p_key: key });
  PropertiesService.getScriptProperties().setProperty('AFS_KEY', key);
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
  var p = PropertiesService.getScriptProperties(), stamp = rpc_('afs_sync_stamp', { p_key: p.getProperty('AFS_KEY') });
  if (stamp !== p.getProperty('AFS_STAMP') || Date.now() - Number(p.getProperty('AFS_FULL') || 0) > 590000) run_(false);
}

function rpc_(name, body) {
  var r = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    headers: { apikey: SUPABASE_ANON, Authorization: 'Bearer ' + SUPABASE_ANON } });
  if (r.getResponseCode() >= 300) throw new Error('App refused (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
  var t = r.getContentText(); return t ? JSON.parse(t) : null;
}
function colNo_(l) { var n = 0; for (var i = 0; i < l.length; i++) n = n * 26 + l.charCodeAt(i) - 64; return n; }
/* one comparable form for both sides: dates yyyy-mm-dd, numbers without trailing zeros */
function norm_(v, tz) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  var s = String(v).replace(/\r\n?/g, '\n').slice(0, 2000), m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(s.trim());
  if (m && +m[2] <= 12 && +m[1] <= 31) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  if (/^-?\d+(\.\d+)?$/.test(s)) return String(Math.round(Number(s) * 1e9) / 1e9);
  return s;
}
function cellValue_(v, numeric, tz) {
  if (/^\d{4}-\d\d-\d\d$/.test(v)) return Utilities.parseDate(v, tz, 'yyyy-MM-dd');
  if (numeric && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return /^[=+]/.test(v) ? "'" + v : v;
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
  var key = PropertiesService.getScriptProperties().getProperty('AFS_KEY');
  if (!key) throw new Error('Enter the sync key first (App sync menu).');
  var ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone();
  var main = ss.getSheetByName('TO COMPLETE'), set = ss.getSheetByName('SETTINGS');
  if (!main || !set || String(main.getRange('B4').getValue()).trim() !== 'Client' || String(main.getRange('J4').getValue()).trim() !== 'Stage') throw new Error('TO COMPLETE or SETTINGS is not laid out as expected; nothing was synced.');
  var got = rpc_('afs_sync_read', { p_key: key }), base = got.base || {}, logged = base.logged || {}, notes = [], seen = {};
  if (!got.rows.some(function (r) { return r.sheet === 'afs:data'; })) throw new Error('Import the tracker into the app first.');
  function once(msg) { if (!logged[msg] && !seen[msg]) notes.push(msg); seen[msg] = 1; }
  var updates = [], inserts = [], writes = [], appends = [], nextBase = {};

  var tabs = [
    { name: 'data', sheet: main, title: 'TO COMPLETE', cols: INPUT, numeric: ['S', 'AF'], keyCol: 'B', width: 34,
      key: function (c) { return c.B ? c.B.trim().toLowerCase() + ' | ' + (c.E || '') : ''; } },
    { name: 'weekly', sheet: ss.getSheetByName('WEEKLY LOG'), title: 'WEEKLY LOG', cols: LOGCOLS, numeric: LOGCOLS.slice(1), keyCol: 'A', width: 18, key: function (c) { return c.A || ''; } },
    { name: 'monthly', sheet: ss.getSheetByName('MONTHLY LOG'), title: 'MONTHLY LOG', cols: LOGCOLS, numeric: LOGCOLS.slice(1), keyCol: 'A', width: 18, key: function (c) { return (c.A || '').slice(0, 7); } },
    { name: 'settings', sheet: set, title: 'SETTINGS', cols: Object.keys(SETCELLS), numeric: Object.keys(SETCELLS).slice(1), key: function () { return 'settings'; } }
  ];

  tabs.forEach(function (t) {
    if (!t.sheet) throw new Error('The ' + t.title + ' tab is missing; nothing was synced.');
    var S = {}, A = {}, dupes = {}, B = (base.tabs || {})[t.name] || {}, last = 4;
    function put(map, cells, extra) {
      var k = t.key(cells); if (!k) return;
      if (map[k]) { dupes[k] = 1; return; }
      extra.cells = cells; map[k] = extra;
    }
    if (t.name === 'settings') {
      var c = {}, at = {};
      t.cols.forEach(function (col) { var r = set.getRange(SETCELLS[col]); c[col] = norm_(r.getValue(), tz); at[col] = { a1: SETCELLS[col], formula: !!r.getFormula() }; });
      put(S, c, { at: at });
    } else if (t.sheet.getLastRow() >= 5) {
      var range = t.sheet.getRange(5, 1, t.sheet.getLastRow() - 4, t.width), vals = range.getValues(), f = range.getFormulas();
      vals.forEach(function (v, i) {
        if (v[colNo_(t.keyCol) - 1] === '') return;
        var c = {}, at = {}; last = 5 + i;
        t.cols.forEach(function (col) { var n = colNo_(col) - 1; c[col] = norm_(v[n], tz); at[col] = { row: 5 + i, col: n + 1, formula: !!f[i][n] }; });
        put(S, c, { at: at });
      });
    }
    got.rows.filter(function (r) { return r.sheet === 'afs:' + t.name; }).forEach(function (r) {
      var c = {}; t.cols.forEach(function (col) { c[col] = norm_(r.cells[col], tz); });
      put(A, c, { id: r.id, raw: r.cells });
    });
    if (Object.keys(B).length > 4 && Object.keys(S).length < Object.keys(B).length / 2) throw new Error(t.title + ' has lost more than half of its rows since the last sync; nothing was synced.');

    /* a renamed client (or changed year end) keeps its identity: match it to the row it was at the last sync */
    if (t.name === 'data') [S, A].forEach(function (side) {
      var lost = Object.keys(B).filter(function (k) { return !side[k] && !B[k].gone; });
      Object.keys(side).filter(function (k) { return !B[k]; }).forEach(function (k) {
        var hits = lost.filter(function (old) {
          var was = B[old].cells, now = side[k].cells, diff = t.cols.filter(function (c) { return c !== 'B' && c !== 'E' && was[c] !== now[c]; }).length;
          return (was.B === now.B || was.E === now.E) && diff <= 1;
        });
        if (hits.length === 1) { side[hits[0]] = side[k]; delete side[k]; lost.splice(lost.indexOf(hits[0]), 1); }
      });
    });

    var out = nextBase[t.name] = {}, keys = {};
    [S, A, B].forEach(function (m) { Object.keys(m).forEach(function (k) { keys[k] = 1; }); });
    Object.keys(keys).forEach(function (k) {
      var s = S[k], a = A[k], b = B[k], label = t.title + ': ' + ((s || a) ? ((s || a).cells[t.keyCol || 'A'] || k) : k);
      if (dupes[k]) { once(t.title + ': two rows share "' + k + '", so they are not synced.'); if (b) out[k] = b; return; }
      if (s && a) {
        var cells = {};
        t.cols.forEach(function (col) {
          var sv = s.cells[col], av = a.cells[col], bv = b && b.cells ? b.cells[col] : undefined;
          if (sv === av) { cells[col] = sv; return; }
          var toSheet = bv === undefined ? sv === '' : sv === bv; /* with no history, a filled cell beats an empty one */
          if (toSheet) {
            if (s.at[col].formula) { once(label + ' column ' + col + ' holds a formula in the sheet, so the app value "' + av + '" was not written.'); cells[col] = bv; return; }
            writes.push({ t: t, at: s.at[col], col: col, val: av, label: label, cells: cells, was: bv });
            cells[col] = av;
          } else {
            if (av !== '' && (bv === undefined || av !== bv)) notes.push(label + ' column ' + col + ': both sides differed. Kept the sheet value "' + sv + '"; the app had "' + av + '".');
            updates.push({ u: { id: a.id, col: col, old: String(a.raw[col] === undefined ? '' : a.raw[col]), val: sv }, cells: cells, col: col, was: bv });
            cells[col] = sv;
          }
        });
        out[t.key(cells) || k] = { cells: cells };
      } else if (s) {
        if (b) { once(label + ' was deleted in the app. It is still in the sheet; delete it here too, or leave it.'); out[k] = { cells: b.cells, gone: 'app' }; }
        else { inserts.push({ sheet: 'afs:' + t.name, cells: s.cells }); out[k] = { cells: s.cells }; }
      } else if (a) {
        if (b) { once(label + ' was removed from the sheet. It is still in the app; delete it there too, or leave it.'); out[k] = { cells: b.cells, gone: 'sheet' }; }
        else if (t.name !== 'settings') { appends.push({ t: t, cells: a.cells, label: label }); out[k] = { cells: a.cells }; }
      }
    });
    t.last = last;
  });

  if (dry) {
    var plan = ['PREVIEW: ' + updates.length + ' cell(s) would change in the app, ' + inserts.length + ' row(s) would be added to the app, ' + writes.length + ' cell(s) would change here, ' + appends.length + ' row(s) would be added here.'];
    log_(plan.concat(notes)); return plan.length + notes.length;
  }

  writes.forEach(function (w) {
    var range = w.at.a1 ? w.t.sheet.getRange(w.at.a1) : w.t.sheet.getRange(w.at.row, w.at.col);
    try { range.setValue(cellValue_(w.val, w.t.numeric.indexOf(w.col) >= 0, tz)); }
    catch (e) { notes.push(w.label + ' column ' + w.col + ': the sheet refused "' + w.val + '" (' + e.message + ').'); w.cells[w.col] = w.was; }
  });
  appends.forEach(function (p) {
    var t = p.t, row = ++t.last;
    if (row > t.sheet.getMaxRows()) t.sheet.insertRowsAfter(t.sheet.getMaxRows(), 1);
    if (row > 5) {
      var prev = t.sheet.getRange(row - 1, 1, 1, t.width), next = t.sheet.getRange(row, 1, 1, t.width);
      prev.copyTo(next); /* brings formulas, formats and drop-downs */
      var f = next.getFormulas()[0];
      f.forEach(function (x, i) { if (!x) t.sheet.getRange(row, i + 1).clearContent(); });
      if (t.name === 'data') t.sheet.getRange(row, 1).setValue(Number(prev.getValues()[0][0] || 0) + 1);
    }
    t.cols.forEach(function (col) {
      if (p.cells[col] === '') return;
      try { t.sheet.getRange(row, colNo_(col)).setValue(cellValue_(p.cells[col], t.numeric.indexOf(col) >= 0, tz)); }
      catch (e) { notes.push(p.label + ' column ' + col + ': the sheet refused "' + p.cells[col] + '".'); }
    });
  });
  if (updates.length || inserts.length) {
    var res = rpc_('afs_sync_apply', { p_key: key, p_updates: updates.map(function (x) { return x.u; }), p_inserts: inserts });
    /* the app changed that cell meanwhile: forget the new value so the next run looks at it again */
    res.failed.forEach(function (i) { var x = updates[i]; x.cells[x.col] = x.was; });
  }
  rpc_('afs_sync_save', { p_key: key, p_base: { tabs: nextBase, logged: seen } });
  log_(notes);
  var p = PropertiesService.getScriptProperties();
  p.setProperty('AFS_STAMP', rpc_('afs_sync_stamp', { p_key: key })); p.setProperty('AFS_FULL', String(Date.now()));
  return notes.length;
}
