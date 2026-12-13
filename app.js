/* Class Karaoke front end – plain JavaScript, no build step. */
(function () {
  "use strict";

  var CFG = window.KARAOKE_CONFIG || {};
  var API_URL = (CFG.API_URL || "").trim();
  var DEMO = !API_URL;
  var MAX_SONGS = 2;
  var YT_RE = /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com\/(watch\?.*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
  var app = document.getElementById("app");

  /* ---------------- small helpers ---------------- */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function norm(s) { return String(s || "").trim().toLowerCase(); }
  function ytId(url) { var m = YT_RE.exec(String(url || "").trim()); return m ? m[5] || extractV(url) : null; }
  function extractV(url) { var m = /[?&]v=([a-zA-Z0-9_-]{11})/.exec(url) || /(?:youtu\.be\/|shorts\/|live\/|embed\/)([a-zA-Z0-9_-]{11})/.exec(url); return m ? m[1] : null; }
  function thumb(url) { var id = ytId(url); return id ? "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg" : ""; }
  function initials(name) { return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join(""); }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso); if (isNaN(d)) return "";
    var mins = Math.round((Date.now() - d) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    if (mins < 60 * 24) return Math.round(mins / 60) + " h ago";
    return d.toLocaleDateString();
  }
  function ytSearch(title, artist) {
    return "https://www.youtube.com/results?search_query=" + encodeURIComponent((title + " " + artist + " karaoke lyrics").trim());
  }

  function toast(msg, type) {
    var el = document.createElement("div");
    el.className = "toast " + (type || "");
    el.textContent = msg;
    $("#toasts").appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }

  function loading(text) {
    return '<div class="loading"><div class="spinner"></div>' + esc(text || "Loading…") + "</div>";
  }

  function modal(html, onReady) {
    var root = $("#modal-root");
    root.innerHTML = '<div class="backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + "</div></div>";
    var bd = $(".backdrop", root);
    function close() { root.innerHTML = ""; document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    bd.addEventListener("click", function (e) { if (e.target === bd) close(); });
    document.addEventListener("keydown", onKey);
    if (onReady) onReady($(".modal", root), close);
    var f = $("[autofocus], .modal .btn", root); if (f) f.focus();
    return close;
  }

  function confirmBox(title, text, okLabel) {
    return new Promise(function (resolve) {
      modal(
        "<h2>" + esc(title) + "</h2><p>" + esc(text) + "</p>" +
        '<div class="modal-actions"><button class="btn ghost" data-no>Cancel</button>' +
        '<button class="btn" style="background:var(--red)" data-yes>' + esc(okLabel || "Delete") + "</button></div>",
        function (m, close) {
          $("[data-no]", m).onclick = function () { close(); resolve(false); };
          $("[data-yes]", m).onclick = function () { close(); resolve(true); };
        }
      );
    });
  }

  /* ---------------- API ---------------- */

  function api(action, data) {
    var payload = Object.assign({ action: action }, data || {});
    if (DEMO) return Demo.call(payload);
    // text/plain keeps this a "simple" request so Apps Script needs no CORS preflight
    return fetch(API_URL, { method: "POST", body: JSON.stringify(payload), redirect: "follow" })
      .then(function (r) { if (!r.ok) throw new Error("Network error (" + r.status + ")"); return r.json(); })
      .catch(function (e) {
        if (e instanceof SyntaxError) throw new Error("The server sent an unexpected reply. Check the web app deployment.");
        if (e.message && e.message.indexOf("Network error") === 0) throw e;
        throw new Error("Couldn't reach the song list. Check your internet connection.");
      })
      .then(function (res) { if (!res.ok) throw new Error(res.error || "Something went wrong"); return res.data; });
  }

  /* Demo backend: same rules as Code.gs, stored in localStorage */
  var Demo = (function () {
    var KEY = "karaoke-demo-v1";
    function load() {
      try { var d = JSON.parse(localStorage.getItem(KEY)); if (d) return d; } catch (e) {}
      var now = new Date().toISOString();
      return {
        students: ["Alex Morgan", "Jamie Lee", "Priya Patel", "Sam Taylor", "Chris Wong"].map(function (n) { return { name: n, added: now }; }),
        songs: [
          { id: "d1", title: "Don't Stop Believin'", artist: "Journey", student: "Jamie Lee", youtube: "https://www.youtube.com/watch?v=1k8craCGpgs", status: "pending", submitted: now, played: "" },
          { id: "d2", title: "Shake It Off", artist: "Taylor Swift", student: "Priya Patel", youtube: "https://www.youtube.com/watch?v=nfWlot6h_JM", status: "pending", submitted: now, played: "" }
        ]
      };
    }
    function save(d) { localStorage.setItem(KEY, JSON.stringify(d)); }
    function find(d, name) { for (var i = 0; i < d.students.length; i++) if (norm(d.students[i].name) === norm(name)) return d.students[i].name; return null; }
    function teacher(p) { if (p.password !== "demo") throw new Error("Incorrect teacher password (demo password is \"demo\")"); }
    function mine(d, name) { return d.songs.filter(function (s) { return s.status === "pending" && norm(s.student) === norm(name); }); }
    function clean(s) { return String(s || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 100); }
    var handlers = {
      stats: function (p, d) {
        var pend = d.songs.filter(function (s) { return s.status === "pending"; }), who = {};
        pend.forEach(function (s) { who[norm(s.student)] = 1; });
        return { pending: pend.length, played: d.songs.length - pend.length, singers: Object.keys(who).length, maxSongs: MAX_SONGS };
      },
      students: function (p, d) { return { names: d.students.map(function (s) { return s.name; }).sort(function (a, b) { return a.localeCompare(b); }) }; },
      mySongs: function (p, d) { var n = find(d, p.student); if (!n) throw new Error("That name is not on the class list"); return { songs: mine(d, n) }; },
      submit: function (p, d) {
        var n = find(d, p.student); if (!n) throw new Error("That name is not on the class list. Ask your teacher to add you.");
        var t = clean(p.title), a = clean(p.artist), y = String(p.youtube || "").trim();
        if (!t) throw new Error("Song title is required");
        if (!a) throw new Error("Artist is required");
        if (!YT_RE.test(y)) throw new Error("Please paste a valid YouTube link");
        if (!/^https?:\/\//i.test(y)) y = "https://" + y;
        var m = mine(d, n);
        if (m.length >= MAX_SONGS) throw new Error("You already have " + MAX_SONGS + " songs in the queue. Remove one first.");
        if (m.some(function (s) { return norm(s.title) === norm(t) && norm(s.artist) === norm(a); })) throw new Error("You have already added that song");
        var id = "d" + Date.now();
        d.songs.push({ id: id, title: t, artist: a, student: n, youtube: y, status: "pending", submitted: new Date().toISOString(), played: "" });
        save(d); return { id: id };
      },
      removeMine: function (p, d) {
        var n = find(d, p.student);
        var i = d.songs.findIndex(function (s) { return s.id === p.id && s.status === "pending" && norm(s.student) === norm(n); });
        if (i < 0) throw new Error("Song not found");
        d.songs.splice(i, 1); save(d); return { removed: true };
      },
      login: function (p) { teacher(p); return { ok: true }; },
      dashboard: function (p, d) { teacher(p); return { songs: d.songs, students: d.students, maxSongs: MAX_SONGS }; },
      setStatus: function (p, d) {
        teacher(p); var s = d.songs.find(function (x) { return x.id === p.id; }); if (!s) throw new Error("Song not found");
        s.status = p.status === "played" ? "played" : "pending"; s.played = s.status === "played" ? new Date().toISOString() : "";
        save(d); return { id: s.id, status: s.status };
      },
      deleteSong: function (p, d) { teacher(p); d.songs = d.songs.filter(function (s) { return s.id !== p.id; }); save(d); return { removed: true }; },
      addStudents: function (p, d) {
        teacher(p); var added = [], skipped = [];
        (p.names || []).forEach(function (raw) {
          var n = clean(raw); if (!n) return;
          if (find(d, n)) { skipped.push(n); return; }
          d.students.push({ name: n, added: new Date().toISOString() }); added.push(n);
        });
        save(d); return { added: added, skipped: skipped };
      },
      removeStudent: function (p, d) { teacher(p); d.students = d.students.filter(function (s) { return norm(s.name) !== norm(p.name); }); save(d); return { removed: true }; },
      clearPlayed: function (p, d) { teacher(p); var before = d.songs.length; d.songs = d.songs.filter(function (s) { return s.status !== "played"; }); save(d); return { removed: before - d.songs.length }; }
    };
    return {
      call: function (p) {
        return new Promise(function (resolve, reject) {
          setTimeout(function () {
            try {
              var h = handlers[p.action]; if (!h) throw new Error("Unknown action");
              resolve(JSON.parse(JSON.stringify(h(p, load()))));
            } catch (e) { reject(e); }
          }, 250);
        });
      }
    };
  })();

  /* ---------------- router ---------------- */

  var stopTimers = [];
  function clearTimers() { stopTimers.forEach(function (f) { f(); }); stopTimers = []; }

  function route() {
    clearTimers();
    $("#modal-root").innerHTML = "";
    var page = (location.hash.replace(/^#\/?/, "") || "").split("/")[0];
    document.body.className = page ? "page-" + page : "home";
    $all("[data-nav]").forEach(function (a) { a.classList.toggle("active", a.getAttribute("data-nav") === page); });
    window.scrollTo(0, 0);
    if (page === "student") return Student.render();
    if (page === "teacher") return Teacher.render();
    return Home.render();
  }

  /* ---------------- home ---------------- */

  var Home = {
    render: function () {
      app.innerHTML =
        '<h1 class="sr-only">' + esc(CFG.CLASS_NAME || "Class Karaoke") + "</h1>" +
        '<div class="stage" role="img" aria-label="A milk shake bar with a pink sign, a counter and three red stools">' +
          '<div class="on-sign sign-font"><div class="tagline">' + "🎤 " + esc(CFG.CLASS_NAME || "Class Karaoke") + " 🎤</div></div>" +
          '<div class="on-counter sign-font">' +
            '<a class="counter-btn" href="#/student">🎶 Add my songs<small>Students start here</small></a>' +
            '<a class="counter-btn teacher" href="#/teacher">🎛️ Teacher<small>Run the show</small></a>' +
          "</div>" +
          '<div class="stool s1 sign-font"><span class="n" id="st-pending">–</span><span class="l">in queue</span></div>' +
          '<div class="stool s2 sign-font"><span class="n" id="st-singers">–</span><span class="l">singers</span></div>' +
          '<div class="stool s3 sign-font"><span class="n" id="st-played">–</span><span class="l">sung</span></div>' +
        "</div>" +
        '<div class="mobile-actions sign-font">' +
          '<a class="counter-btn" href="#/student">🎶 Add my songs<small>Students start here</small></a>' +
          '<a class="counter-btn teacher" href="#/teacher">🎛️ Teacher<small>Run the show</small></a>' +
        "</div>" +
        '<p class="credit">Milk Shake Bar artwork drawn by one of our students ✏️</p>';
      api("stats").then(function (s) {
        $("#st-pending").textContent = s.pending;
        $("#st-singers").textContent = s.singers;
        $("#st-played").textContent = s.played;
      }).catch(function () { /* stats are a nice-to-have */ });
    }
  };

  /* ---------------- student ---------------- */

  var Student = {
    name: localStorage.getItem("karaoke-student") || "",
    names: [],
    songs: [],

    render: function () {
      app.innerHTML = '<div class="narrow">' +
        '<div class="page-title"><h1>Add your karaoke songs</h1><p class="sub">Pick up to ' + MAX_SONGS + " songs. Keep them school-friendly!</p></div>" +
        '<div id="student-body">' + loading("Getting the class list…") + "</div></div>";
      var self = this;
      api("students").then(function (d) {
        self.names = d.names || [];
        if (self.name && !self.names.some(function (n) { return norm(n) === norm(self.name); })) self.name = "";
        self.name ? self.loadSongs() : self.renderPicker();
      }).catch(function (e) { $("#student-body").innerHTML = '<div class="card"><div class="notice bad">' + esc(e.message) + "</div></div>"; });
    },

    renderPicker: function () {
      var self = this;
      var body = $("#student-body");
      if (!self.names.length) {
        body.innerHTML = '<div class="card"><div class="notice warn">The class list is empty. Ask your teacher to add your name.</div></div>';
        return;
      }
      body.innerHTML =
        '<div class="card"><h2>Who are you?</h2>' +
        '<label for="name-search" class="sr-only">Search your name</label>' +
        '<input type="search" id="name-search" placeholder="Start typing your name…" autocomplete="off">' +
        '<div class="name-grid" id="name-grid"></div>' +
        '<p class="hint">Can\'t find your name? Ask your teacher to add you.</p></div>';
      function draw(q) {
        var list = self.names.filter(function (n) { return norm(n).indexOf(norm(q)) !== -1; });
        $("#name-grid").innerHTML = list.length
          ? list.map(function (n) { return '<button class="name-btn" data-name="' + esc(n) + '">' + esc(n) + "</button>"; }).join("")
          : '<p class="hint">No names match “' + esc(q) + "”.</p>";
      }
      draw("");
      var input = $("#name-search");
      input.addEventListener("input", function () { draw(input.value); });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { var first = $(".name-btn"); if (first) first.click(); }
      });
      $("#name-grid").addEventListener("click", function (e) {
        var b = e.target.closest(".name-btn"); if (!b) return;
        self.name = b.getAttribute("data-name");
        localStorage.setItem("karaoke-student", self.name);
        self.loadSongs();
      });
      input.focus();
    },

    loadSongs: function () {
      var self = this;
      $("#student-body").innerHTML = loading("Loading your songs…");
      api("mySongs", { student: self.name }).then(function (d) {
        self.songs = d.songs || [];
        self.renderMain();
      }).catch(function (e) { toast(e.message, "error"); self.name = ""; self.renderPicker(); });
    },

    renderMain: function () {
      var self = this, n = self.songs.length, full = n >= MAX_SONGS;
      var slots = ""; for (var i = 0; i < MAX_SONGS; i++) slots += '<span class="slot' + (i < n ? " full" : "") + '"></span>';
      $("#student-body").innerHTML =
        '<div class="card"><div class="card-head"><div class="whoami"><div class="avatar">' + esc(initials(self.name)) + "</div>" +
          "<div><div style=\"font-weight:800;font-size:19px\">Hi, " + esc(self.name.split(" ")[0]) + "!</div>" +
          '<button class="linkbtn" id="not-me">Not you? Switch name</button></div></div>' +
          '<div style="text-align:right"><div class="slots" aria-hidden="true">' + slots + '</div><div class="hint">' + n + " of " + MAX_SONGS + " songs</div></div></div>" +
          '<h2 style="margin-top:8px">Your songs in the queue</h2>' +
          (n ? '<div class="songs">' + self.songs.map(songRowStudent).join("") + "</div>"
             : '<div class="empty"><span class="big">🎧</span>No songs yet. Add your first one below!</div>') +
        "</div>" +
        (full
          ? '<div class="card"><div class="notice">🎉 You\'re all set! You have ' + MAX_SONGS + " songs in the queue. Remove one if you want to swap it.</div></div>"
          : '<div class="card"><h2>➕ Add a song</h2>' +
            '<form id="song-form" novalidate>' +
              '<label for="f-title">Song title</label><input type="text" id="f-title" maxlength="100" placeholder="e.g. Dancing Queen" required>' +
              '<label for="f-artist">Artist</label><input type="text" id="f-artist" maxlength="100" placeholder="e.g. ABBA" required>' +
              '<label for="f-yt">YouTube link</label><input type="url" id="f-yt" placeholder="Paste the link to a lyrics or karaoke video" required>' +
              '<div class="hint">Need one? <a id="yt-find" href="https://www.youtube.com" target="_blank" rel="noopener">Search YouTube for a karaoke version ↗</a>, then copy the link from the address bar.</div>' +
              '<div id="yt-feedback"></div>' +
              '<button class="btn block party" type="submit" style="margin-top:18px" id="f-submit">Add to the queue 🎤</button>' +
            "</form></div>");

      $("#not-me").onclick = function () { localStorage.removeItem("karaoke-student"); self.name = ""; self.renderPicker(); };
      $all("[data-remove]").forEach(function (b) {
        b.onclick = function () {
          var song = self.songs.find(function (s) { return s.id === b.getAttribute("data-remove"); });
          confirmBox("Remove this song?", "“" + song.title + "” by " + song.artist + " will be taken out of the queue.", "Remove").then(function (ok) {
            if (!ok) return;
            b.disabled = true;
            api("removeMine", { student: self.name, id: song.id })
              .then(function () { toast("Song removed", "success"); self.loadSongs(); })
              .catch(function (e) { b.disabled = false; toast(e.message, "error"); });
          });
        };
      });
      if (!full) self.wireForm();
    },

    wireForm: function () {
      var self = this;
      var t = $("#f-title"), a = $("#f-artist"), y = $("#f-yt"), fb = $("#yt-feedback"), find = $("#yt-find");
      function updFind() { find.href = (t.value || a.value) ? ytSearch(t.value, a.value) : "https://www.youtube.com"; }
      t.oninput = a.oninput = updFind;
      y.oninput = function () {
        var v = y.value.trim();
        y.classList.remove("valid", "invalid");
        if (!v) { fb.innerHTML = ""; return; }
        var id = ytId(v);
        if (id) {
          y.classList.add("valid");
          fb.innerHTML = '<div class="preview"><img alt="" src="https://i.ytimg.com/vi/' + id + '/mqdefault.jpg" onerror="this.remove()"><div>✅ Got it! Check this is the right video.</div></div>';
        } else {
          y.classList.add("invalid");
          fb.innerHTML = '<div class="error-text">That doesn\'t look like a YouTube video link. It should start with youtube.com/watch or youtu.be/</div>';
        }
      };
      $("#song-form").onsubmit = function (e) {
        e.preventDefault();
        if (!t.value.trim()) { toast("Please type the song title", "error"); t.focus(); return; }
        if (!a.value.trim()) { toast("Please type the artist", "error"); a.focus(); return; }
        if (!ytId(y.value)) { toast("Please paste a YouTube video link", "error"); y.focus(); return; }
        var btn = $("#f-submit"); btn.disabled = true; btn.textContent = "Adding…";
        api("submit", { student: self.name, title: t.value, artist: a.value, youtube: y.value.trim() })
          .then(function () { toast("🎵 “" + t.value.trim() + "” added to the queue!", "success"); self.loadSongs(); })
          .catch(function (err) { toast(err.message, "error"); btn.disabled = false; btn.textContent = "Add to the queue 🎤"; });
      };
    }
  };

  function songThumb(s) {
    var src = thumb(s.youtube);
    return src ? '<img class="thumb" alt="" loading="lazy" src="' + esc(src) + '" onerror="this.outerHTML=\'<div class=thumb-ph>🎵</div>\'">' : '<div class="thumb-ph">🎵</div>';
  }

  function songRowStudent(s) {
    return '<div class="song">' + songThumb(s) +
      '<div class="song-main"><div class="song-title">' + esc(s.title) + '</div><div class="song-meta">' + esc(s.artist) + "</div></div>" +
      '<div class="song-actions"><a class="btn ghost sm" href="' + esc(s.youtube) + '" target="_blank" rel="noopener">▶ Preview</a>' +
      '<button class="btn danger sm" data-remove="' + esc(s.id) + '" aria-label="Remove ' + esc(s.title) + '">🗑 Remove</button></div></div>';
  }

  /* ---------------- teacher ---------------- */

  var Teacher = {
    pw: sessionStorage.getItem("karaoke-teacher") || "",
    tab: "queue",
    data: null,
    query: "",
    fair: localStorage.getItem("karaoke-fair") !== "0",

    render: function () {
      if (!this.pw) return this.renderLogin();
      app.innerHTML = '<div class="page-title"><h1>Teacher dashboard</h1><p class="sub">Pick singers, play songs and manage the class list.</p></div><div id="t-body">' + loading() + "</div>";
      this.refresh(true);
      var self = this;
      var timer = setInterval(function () { if (!document.hidden && !$(".backdrop")) self.refresh(false); }, 30000);
      stopTimers.push(function () { clearInterval(timer); });
    },

    renderLogin: function (err) {
      var self = this;
      app.innerHTML = '<div class="narrow"><div class="page-title"><h1>Teacher dashboard</h1><p class="sub">Enter the teacher password to continue.</p></div>' +
        '<div class="card"><form id="login"><label for="pw">Password</label>' +
        '<input type="password" id="pw" autocomplete="current-password" required autofocus>' +
        (err ? '<div class="error-text">' + esc(err) + "</div>" : "") +
        (DEMO ? '<p class="hint">Demo mode password: <code>demo</code></p>' : "") +
        '<button class="btn block" style="margin-top:16px" id="login-btn">Open dashboard</button></form></div></div>';
      $("#pw").focus();
      $("#login").onsubmit = function (e) {
        e.preventDefault();
        var pw = $("#pw").value, btn = $("#login-btn");
        btn.disabled = true; btn.textContent = "Checking…";
        api("login", { password: pw }).then(function () {
          self.pw = pw; sessionStorage.setItem("karaoke-teacher", pw); self.render();
        }).catch(function (e) { self.renderLogin(e.message); });
      };
    },

    logout: function () { this.pw = ""; this.data = null; sessionStorage.removeItem("karaoke-teacher"); location.hash = "#/"; },

    call: function (action, data) {
      var self = this;
      return api(action, Object.assign({ password: self.pw }, data || {})).catch(function (e) {
        if (/password/i.test(e.message)) { self.pw = ""; sessionStorage.removeItem("karaoke-teacher"); self.renderLogin(e.message); }
        throw e;
      });
    },

    refresh: function (showErrors) {
      var self = this;
      return self.call("dashboard").then(function (d) {
        MAX_SONGS = d.maxSongs || MAX_SONGS;
        self.data = d; self.draw();
      }).catch(function (e) {
        if (showErrors && $("#t-body")) $("#t-body").innerHTML = '<div class="card"><div class="notice bad">' + esc(e.message) + '</div><button class="btn ghost" style="margin-top:12px" onclick="location.reload()">Try again</button></div>';
      });
    },

    pending: function () {
      return this.data.songs.filter(function (s) { return s.status === "pending"; })
        .sort(function (a, b) { return String(a.submitted).localeCompare(String(b.submitted)); });
    },
    played: function () {
      return this.data.songs.filter(function (s) { return s.status === "played"; })
        .sort(function (a, b) { return String(b.played).localeCompare(String(a.played)); });
    },

    draw: function () {
      var self = this, body = $("#t-body"); if (!body) return;
      var pend = self.pending(), played = self.played(), students = self.data.students;
      var singers = {}; pend.forEach(function (s) { singers[norm(s.student)] = 1; });
      var focused = document.activeElement && document.activeElement.id;
      body.innerHTML =
        '<div class="stats">' +
          stat(pend.length, "Songs in queue") + stat(Object.keys(singers).length, "Students waiting to sing") +
          stat(played.length, "Songs sung") + stat(students.length, "Students on the list") +
        "</div>" +
        '<div class="toolbar">' +
          '<button class="btn big party" id="pick"' + (pend.length ? "" : " disabled") + ">🎲 Pick a random song</button>" +
          '<label class="check" title="Every student gets the same chance, however many songs they added"><input type="checkbox" id="fair"' + (self.fair ? " checked" : "") + "> Fair pick (equal chance per student)</label>" +
          '<span class="spacer"></span>' +
          '<button class="btn ghost" id="reload">↻ Refresh</button>' +
          '<button class="btn ghost" id="logout">Log out</button>' +
        "</div>" +
        '<div class="card">' +
          '<div class="tabs" role="tablist">' +
            tabBtn("queue", "Queue", pend.length, self.tab) + tabBtn("played", "Already sung", played.length, self.tab) + tabBtn("students", "Class list", students.length, self.tab) +
          "</div>" +
          '<div id="tab-body"></div>' +
        "</div>";

      $("#pick").onclick = function () { self.pick(); };
      $("#fair").onchange = function () { self.fair = this.checked; localStorage.setItem("karaoke-fair", self.fair ? "1" : "0"); };
      $("#reload").onclick = function () { self.refresh(true).then(function () { toast("Up to date", "success"); }); };
      $("#logout").onclick = function () { self.logout(); };
      $all(".tab").forEach(function (b) { b.onclick = function () { self.tab = b.getAttribute("data-tab"); self.draw(); }; });

      if (self.tab === "students") self.drawStudents(); else self.drawSongs(self.tab === "queue" ? pend : played);
      if (focused === "song-search") { var s = $("#song-search"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
    },

    drawSongs: function (list) {
      var self = this, isQueue = self.tab === "queue", q = norm(self.query);
      var shown = q ? list.filter(function (s) { return norm(s.title + " " + s.artist + " " + s.student).indexOf(q) !== -1; }) : list;
      $("#tab-body").innerHTML =
        '<div class="searchrow"><input type="search" id="song-search" placeholder="Search songs, artists or students…" value="' + esc(self.query) + '">' +
        (!isQueue && list.length ? '<button class="btn danger" id="clear-played">Clear all sung songs</button>' : "") + "</div>" +
        (shown.length
          ? '<div class="songs">' + shown.map(function (s) { return songRowTeacher(s, isQueue); }).join("") + "</div>"
          : '<div class="empty"><span class="big">' + (isQueue ? "🎤" : "📼") + "</span>" +
            (q ? "No songs match your search." : isQueue ? "The queue is empty. Students can add songs from the home page." : "No songs have been sung yet.") + "</div>");

      $("#song-search").oninput = function () { self.query = this.value; self.drawSongs(list); var s = $("#song-search"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); };
      var clr = $("#clear-played");
      if (clr) clr.onclick = function () {
        confirmBox("Clear all sung songs?", "This deletes " + list.length + " sung songs from the sheet. Students' queued songs are not affected.", "Clear them").then(function (ok) {
          if (!ok) return;
          self.call("clearPlayed").then(function (r) { toast("Cleared " + r.removed + " songs", "success"); self.refresh(true); }).catch(function (e) { toast(e.message, "error"); });
        });
      };
      $("#tab-body").onclick = function (e) {
        var b = e.target.closest("button[data-act]"); if (!b) return;
        var song = self.data.songs.find(function (s) { return s.id === b.getAttribute("data-id"); }); if (!song) return;
        var act = b.getAttribute("data-act");
        if (act === "played") self.setStatus(song, "played", b);
        if (act === "requeue") self.setStatus(song, "pending", b);
        if (act === "delete") self.remove(song);
      };
    },

    setStatus: function (song, status, btn) {
      var self = this; if (btn) btn.disabled = true;
      return self.call("setStatus", { id: song.id, status: status }).then(function () {
        song.status = status; song.played = status === "played" ? new Date().toISOString() : "";
        toast(status === "played" ? "✅ “" + song.title + "” marked as sung" : "↩ “" + song.title + "” is back in the queue", "success");
        self.draw();
      }).catch(function (e) { if (btn) btn.disabled = false; toast(e.message, "error"); });
    },

    remove: function (song) {
      var self = this;
      confirmBox("Delete this song?", "“" + song.title + "” by " + song.artist + " (added by " + song.student + ") will be removed for good.").then(function (ok) {
        if (!ok) return;
        self.call("deleteSong", { id: song.id }).then(function () {
          self.data.songs = self.data.songs.filter(function (s) { return s.id !== song.id; });
          toast("Song deleted", "success"); self.draw();
        }).catch(function (e) { toast(e.message, "error"); });
      });
    },

    drawStudents: function () {
      var self = this, list = self.data.students;
      $("#tab-body").innerHTML =
        '<form id="add-students"><label for="new-names">Add students</label>' +
        '<textarea id="new-names" placeholder="Type or paste names, one per line.&#10;You can paste a whole column from your register."></textarea>' +
        '<button class="btn" style="margin-top:10px" id="add-btn">Add to class list</button></form>' +
        '<h2 style="margin-top:26px">On the list</h2>' +
        (list.length
          ? '<div class="student-list">' + list.map(function (s) {
              var count = self.data.songs.filter(function (x) { return x.status === "pending" && norm(x.student) === norm(s.name); }).length;
              return '<div class="student-row"><div><div style="font-weight:700">' + esc(s.name) + '</div><div class="meta">' + count + " song" + (count === 1 ? "" : "s") + " queued</div></div>" +
                '<button class="btn danger sm" data-student="' + esc(s.name) + '" aria-label="Remove ' + esc(s.name) + '">✕</button></div>';
            }).join("") + "</div>"
          : '<div class="empty"><span class="big">🧑‍🎓</span>No students yet. Add some above.</div>');

      $("#add-students").onsubmit = function (e) {
        e.preventDefault();
        var names = $("#new-names").value.split(/\r?\n|,|\t/).map(function (s) { return s.trim(); }).filter(Boolean);
        if (!names.length) { toast("Type at least one name", "error"); return; }
        var btn = $("#add-btn"); btn.disabled = true; btn.textContent = "Adding…";
        self.call("addStudents", { names: names }).then(function (r) {
          var msg = "Added " + r.added.length + " student" + (r.added.length === 1 ? "" : "s");
          if (r.skipped.length) msg += " (" + r.skipped.length + " already on the list)";
          toast(msg, "success"); self.refresh(true);
        }).catch(function (e) { btn.disabled = false; btn.textContent = "Add to class list"; toast(e.message, "error"); });
      };
      $all("[data-student]").forEach(function (b) {
        b.onclick = function () {
          var name = b.getAttribute("data-student");
          confirmBox("Remove " + name + "?", "They won't be able to add songs. Songs they already added stay in the queue.", "Remove").then(function (ok) {
            if (!ok) return;
            self.call("removeStudent", { name: name }).then(function () { toast(name + " removed", "success"); self.refresh(true); }).catch(function (e) { toast(e.message, "error"); });
          });
        };
      });
    },

    choose: function () {
      var pend = this.pending();
      if (!pend.length) return null;
      if (!this.fair) return pend[Math.floor(Math.random() * pend.length)];
      var by = {};
      pend.forEach(function (s) { (by[norm(s.student)] = by[norm(s.student)] || []).push(s); });
      var keys = Object.keys(by), k = keys[Math.floor(Math.random() * keys.length)];
      return by[k][Math.floor(Math.random() * by[k].length)];
    },

    pick: function () {
      var self = this, pend = self.pending();
      if (!pend.length) { toast("The queue is empty", "error"); return; }
      var finalSong = self.choose();
      modal('<div class="spotlight spinning" id="spot"><div class="label">Next up…</div><div class="title"></div><div class="artist"></div><div class="singer"></div><div id="spot-img"></div></div>' +
        '<div class="modal-actions" id="spot-actions" hidden></div>', function (m, close) {
        var spot = $("#spot", m), i = 0, steps = Math.min(18, 8 + pend.length), reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
        function show(s) {
          $(".title", spot).textContent = s.title;
          $(".artist", spot).textContent = s.artist;
          $(".singer", spot).innerHTML = "🎤 <strong>" + esc(s.student) + "</strong>";
        }
        function tick() {
          if (reduce || i >= steps) return done();
          show(pend[Math.floor(Math.random() * pend.length)]);
          i++; setTimeout(tick, 60 + i * 12);
        }
        function done() {
          spot.classList.remove("spinning");
          show(finalSong);
          $(".label", spot).textContent = "Now singing";
          var src = thumb(finalSong.youtube);
          $("#spot-img", m).innerHTML = src ? '<img alt="" src="' + esc(src.replace("mqdefault", "hqdefault")) + '" onerror="this.remove()">' : "";
          var acts = $("#spot-actions", m);
          acts.hidden = false;
          acts.innerHTML = '<button class="btn ghost" data-a="again">🎲 Pick again</button>' +
            '<a class="btn" href="' + esc(finalSong.youtube) + '" target="_blank" rel="noopener" data-a="open">▶ Play on YouTube</a>' +
            '<button class="btn green" data-a="done">✓ Mark as sung</button>';
          acts.onclick = function (e) {
            var a = e.target.closest("[data-a]"); if (!a) return;
            var what = a.getAttribute("data-a");
            if (what === "again") { close(); self.pick(); }
            if (what === "done") { close(); self.setStatus(finalSong, "played"); }
          };
          $("[data-a=open]", acts).focus();
        }
        tick();
      });
    }
  };

  function stat(n, label) { return '<div class="stat"><div class="num">' + n + '</div><div class="label">' + esc(label) + "</div></div>"; }
  function tabBtn(id, label, n, cur) {
    return '<button class="tab" role="tab" data-tab="' + id + '" aria-selected="' + (id === cur) + '">' + esc(label) + '<span class="count">' + n + "</span></button>";
  }
  function songRowTeacher(s, isQueue) {
    return '<div class="song">' + songThumb(s) +
      '<div class="song-main"><div class="song-title">' + esc(s.title) + '</div><div class="song-meta">' + esc(s.artist) + " · <strong>" + esc(s.student) + "</strong> · " +
        esc(isQueue ? "added " + when(s.submitted) : "sung " + when(s.played)) + "</div></div>" +
      '<div class="song-actions">' +
        '<a class="btn ghost sm" href="' + esc(s.youtube) + '" target="_blank" rel="noopener">▶ Play</a>' +
        (isQueue
          ? '<button class="btn green sm" data-act="played" data-id="' + esc(s.id) + '">✓ Sung</button>'
          : '<button class="btn ghost sm" data-act="requeue" data-id="' + esc(s.id) + '">↩ Back to queue</button>') +
        '<button class="btn danger sm" data-act="delete" data-id="' + esc(s.id) + '" aria-label="Delete ' + esc(s.title) + '">🗑</button>' +
      "</div></div>";
  }

  /* ---------------- start ---------------- */

  if (CFG.CLASS_NAME) { $("#brand-name").textContent = CFG.CLASS_NAME; document.title = CFG.CLASS_NAME; }
  if (DEMO) $("#demo-banner").hidden = false;
  window.addEventListener("hashchange", route);
  route();
})();
