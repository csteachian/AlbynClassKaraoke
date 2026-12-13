/**
 * Class Karaoke – Google Apps Script backend
 * ------------------------------------------
 * Paste this whole file into Extensions > Apps Script in your Google Sheet,
 * run "setup" once, then Deploy > New deployment > Web app.
 *
 * The Sheet is the database:
 *   Songs    : ID | Title | Artist | Student | YouTube | Status | Submitted | Played
 *   Students : Name | Added
 *
 * The teacher password lives in Project Settings > Script Properties
 * (key TEACHER_PASSWORD), never in the web page.
 */

var MAX_SONGS_PER_STUDENT = 2;
var MAX_TEXT = 100;
var SONG_HEADERS = ['ID', 'Title', 'Artist', 'Student', 'YouTube', 'Status', 'Submitted', 'Played'];
var STUDENT_HEADERS = ['Name', 'Added'];
var YOUTUBE_RE = /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com\/(watch\?.*v=|shorts\/|live\/|embed\/)|youtu\.be\/)[a-zA-Z0-9_-]{11}/;

/* ---------- one-time setup (run from the editor) ---------- */

function setup() {
  var ss = SpreadsheetApp.getActive();
  var songs = ensureSheet_(ss, 'Songs', SONG_HEADERS);
  var students = ensureSheet_(ss, 'Students', STUDENT_HEADERS);
  // keep names and titles as plain text so Sheets never turns them into dates or numbers
  songs.getRange('A:F').setNumberFormat('@');
  students.getRange('A:A').setNumberFormat('@');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TEACHER_PASSWORD')) {
    props.setProperty('TEACHER_PASSWORD', 'change-me');
  }
  Logger.log('Setup done. Now set TEACHER_PASSWORD in Project Settings > Script Properties.');
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/* ---------- web app entry points ---------- */

function doGet(e) {
  return handle_((e && e.parameter) || {});
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { body = {}; }
  return handle_(body);
}

function handle_(req) {
  var out;
  try {
    out = { ok: true, data: route_(req) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function route_(req) {
  var a = String(req.action || '');
  switch (a) {
    // public
    case 'ping':         return { time: new Date().toISOString() };
    case 'stats':        return stats_();
    case 'students':     return { names: studentNames_() };
    case 'mySongs':      return { songs: mySongs_(req.student) };
    case 'submit':       return withLock_(function () { return submit_(req); });
    case 'removeMine':   return withLock_(function () { return removeMine_(req); });
    // teacher
    case 'login':        checkTeacher_(req); return { ok: true };
    case 'dashboard':    checkTeacher_(req); return dashboard_();
    case 'setStatus':    checkTeacher_(req); return withLock_(function () { return setStatus_(req); });
    case 'deleteSong':   checkTeacher_(req); return withLock_(function () { return deleteSong_(req.id); });
    case 'addStudents':  checkTeacher_(req); return withLock_(function () { return addStudents_(req.names); });
    case 'removeStudent':checkTeacher_(req); return withLock_(function () { return removeStudent_(req.name); });
    case 'clearPlayed':  checkTeacher_(req); return withLock_(clearPlayed_);
    default: throw new Error('Unknown action');
  }
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function checkTeacher_(req) {
  var pw = PropertiesService.getScriptProperties().getProperty('TEACHER_PASSWORD');
  if (!pw || String(req.password || '') !== pw) throw new Error('Incorrect teacher password');
}

/* ---------- helpers ---------- */

function clean_(s, max) {
  s = String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  // stop spreadsheet formula injection
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s.slice(0, max || MAX_TEXT);
}

function norm_(s) { return String(s || '').trim().toLowerCase(); }

function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Sheet "' + name + '" is missing. Run setup() in Apps Script.');
  return sh;
}

function readSongs_() {
  var sh = sheet_('Songs');
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, SONG_HEADERS.length).getValues().map(function (r, i) {
    return {
      row: i + 2,
      id: String(r[0]),
      title: String(r[1]),
      artist: String(r[2]),
      student: String(r[3]),
      youtube: String(r[4]),
      status: String(r[5] || 'pending').toLowerCase(),
      submitted: r[6] instanceof Date ? r[6].toISOString() : String(r[6] || ''),
      played: r[7] instanceof Date ? r[7].toISOString() : String(r[7] || '')
    };
  }).filter(function (s) { return s.id; });
}

function publicSong_(s) {
  var c = {}; for (var k in s) if (k !== 'row') c[k] = s[k]; return c;
}

function studentNames_() {
  var sh = sheet_('Students');
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 1).getValues()
    .map(function (r) { return String(r[0]).trim(); })
    .filter(String)
    .sort(function (a, b) { return a.localeCompare(b); });
}

function findStudent_(name) {
  var key = norm_(name);
  var names = studentNames_();
  for (var i = 0; i < names.length; i++) if (norm_(names[i]) === key) return names[i];
  return null;
}

function findSongById_(songs, id) {
  for (var i = 0; i < songs.length; i++) if (songs[i].id === String(id)) return songs[i];
  return null;
}

/* ---------- public actions ---------- */

function stats_() {
  var songs = readSongs_();
  var pending = songs.filter(function (s) { return s.status === 'pending'; });
  var singers = {};
  pending.forEach(function (s) { singers[norm_(s.student)] = 1; });
  return {
    pending: pending.length,
    played: songs.length - pending.length,
    singers: Object.keys(singers).length,
    maxSongs: MAX_SONGS_PER_STUDENT
  };
}

function mySongs_(student) {
  var name = findStudent_(student);
  if (!name) throw new Error('That name is not on the class list');
  return readSongs_().filter(function (s) {
    return s.status === 'pending' && norm_(s.student) === norm_(name);
  }).map(publicSong_);
}

function submit_(req) {
  var name = findStudent_(req.student);
  if (!name) throw new Error('That name is not on the class list. Ask your teacher to add you.');
  var title = clean_(req.title), artist = clean_(req.artist), yt = clean_(req.youtube, 300);
  if (!title) throw new Error('Song title is required');
  if (!artist) throw new Error('Artist is required');
  if (!YOUTUBE_RE.test(yt)) throw new Error('Please paste a valid YouTube link');
  if (!/^https?:\/\//i.test(yt)) yt = 'https://' + yt;

  var mine = mySongs_(name);
  if (mine.length >= MAX_SONGS_PER_STUDENT) {
    throw new Error('You already have ' + MAX_SONGS_PER_STUDENT + ' songs in the queue. Remove one first.');
  }
  var dup = mine.some(function (s) { return norm_(s.title) === norm_(title) && norm_(s.artist) === norm_(artist); });
  if (dup) throw new Error('You have already added that song');

  var id = Utilities.getUuid();
  sheet_('Songs').appendRow([id, title, artist, name, yt, 'pending', new Date(), '']);
  return { id: id };
}

function removeMine_(req) {
  var name = findStudent_(req.student);
  if (!name) throw new Error('That name is not on the class list');
  var song = findSongById_(readSongs_(), req.id);
  if (!song || song.status !== 'pending' || norm_(song.student) !== norm_(name)) {
    throw new Error('Song not found');
  }
  sheet_('Songs').deleteRow(song.row);
  return { removed: true };
}

/* ---------- teacher actions ---------- */

function dashboard_() {
  var songs = readSongs_().map(publicSong_);
  var sh = sheet_('Students');
  var n = sh.getLastRow() - 1;
  var students = n < 1 ? [] : sh.getRange(2, 1, n, 2).getValues()
    .filter(function (r) { return String(r[0]).trim(); })
    .map(function (r) {
      return { name: String(r[0]).trim(), added: r[1] instanceof Date ? r[1].toISOString() : String(r[1] || '') };
    })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });
  return { songs: songs, students: students, maxSongs: MAX_SONGS_PER_STUDENT };
}

function setStatus_(req) {
  var status = req.status === 'played' ? 'played' : 'pending';
  var song = findSongById_(readSongs_(), req.id);
  if (!song) throw new Error('Song not found');
  var sh = sheet_('Songs');
  sh.getRange(song.row, 6).setValue(status);
  sh.getRange(song.row, 8).setValue(status === 'played' ? new Date() : '');
  return { id: song.id, status: status };
}

function deleteSong_(id) {
  var song = findSongById_(readSongs_(), id);
  if (!song) throw new Error('Song not found');
  sheet_('Songs').deleteRow(song.row);
  return { removed: true };
}

function addStudents_(names) {
  if (!Array.isArray(names)) names = String(names || '').split(/\r?\n|,/);
  var existing = {};
  studentNames_().forEach(function (n) { existing[norm_(n)] = 1; });
  var added = [], skipped = [];
  var rows = [];
  names.forEach(function (raw) {
    var n = clean_(raw);
    if (!n) return;
    if (existing[norm_(n)]) { skipped.push(n); return; }
    existing[norm_(n)] = 1;
    added.push(n);
    rows.push([n, new Date()]);
  });
  if (rows.length) {
    var sh = sheet_('Students');
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, 2).setValues(rows);
  }
  return { added: added, skipped: skipped };
}

function removeStudent_(name) {
  var sh = sheet_('Students');
  var n = sh.getLastRow() - 1;
  if (n < 1) throw new Error('Student not found');
  var vals = sh.getRange(2, 1, n, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (norm_(vals[i][0]) === norm_(name)) { sh.deleteRow(i + 2); return { removed: true }; }
  }
  throw new Error('Student not found');
}

function clearPlayed_() {
  var songs = readSongs_().filter(function (s) { return s.status === 'played'; });
  var sh = sheet_('Songs');
  // delete from the bottom up so row numbers stay valid
  songs.sort(function (a, b) { return b.row - a.row; }).forEach(function (s) { sh.deleteRow(s.row); });
  return { removed: songs.length };
}
