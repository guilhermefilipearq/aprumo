/* APRUMO: armazenamento offline (IndexedDB) + sincronização entre dispositivos (Gist privado do GitHub) */
(function () {
  'use strict';
  var ST = 'kv', META = '__meta', DESC = 'APRUMO sync data', FILE = 'aprumo.json', CFG = 'aprumo_sync_cfg';
  var SYNC_KEYS = ['arqsimulados_questions_v3', 'arqsimulados_history_v3', 'arqsimulados_favorites_v3',
    'arqsimulados_texts_v3', 'arqsimulados_flashcards_v3', 'arqsimulados_text_extras_v1'];
  var mem = new Map(), meta = {}, db = null, timer = null, status = '';
  var cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(CFG) || '{}'); } catch (e) {}

  function openDb() {
    return new Promise(function (res) {
      try {
        var r = indexedDB.open('aprumo', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore(ST); };
        r.onsuccess = function () { db = r.result; res(); };
        r.onerror = function () { res(); };
      } catch (e) { res(); }
    });
  }
  function loadAll() {
    return new Promise(function (res) {
      if (!db) return res();
      var tx = db.transaction(ST), rq = tx.objectStore(ST).openCursor();
      rq.onsuccess = function () { var c = rq.result; if (c) { mem.set(c.key, c.value); c.continue(); } };
      tx.oncomplete = res; tx.onerror = res;
    });
  }
  function put(k, v) { try { if (db) db.transaction(ST, 'readwrite').objectStore(ST).put(v, k); } catch (e) {} }
  function saveMeta() { var s = JSON.stringify(meta); mem.set(META, s); put(META, s); }

  function set(k, v) {
    mem.set(k, v); put(k, v);
    if (SYNC_KEYS.indexOf(k) >= 0) { meta[k] = Date.now(); saveMeta(); schedule(); }
  }
  window.__kv = { mem: mem, set: set };

  function migrate() {
    if (mem.size > 0) return;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('arqsimulados_') === 0) {
          var v = localStorage.getItem(k); mem.set(k, v); put(k, v);
          if (SYNC_KEYS.indexOf(k) >= 0) meta[k] = 1;
        }
      }
      saveMeta();
    } catch (e) {}
  }

  // ---------- GitHub Gist ----------
  function gh(path, opt) {
    opt = opt || {};
    opt.headers = { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
    return fetch('https://api.github.com' + path, opt).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 ? 'Token inválido' : 'GitHub erro ' + r.status);
      return r.json();
    });
  }
  function findGist() {
    if (cfg.gistId) return Promise.resolve(cfg.gistId);
    return gh('/gists?per_page=100').then(function (list) {
      var g = list.filter(function (x) { return x.description === DESC; })[0];
      if (g) return g.id;
      var files = {}; files[FILE] = { content: '{}' };
      return gh('/gists', { method: 'POST', body: JSON.stringify({ description: DESC, public: false, files: files }) })
        .then(function (c) { return c.id; });
    }).then(function (id) { cfg.gistId = id; localStorage.setItem(CFG, JSON.stringify(cfg)); return id; });
  }
  function readRemote(id) {
    return gh('/gists/' + id).then(function (g) {
      var f = g.files && g.files[FILE]; if (!f) return {};
      return (f.truncated ? fetch(f.raw_url).then(function (r) { return r.text(); }) : Promise.resolve(f.content))
        .then(function (t) { try { return JSON.parse(t || '{}'); } catch (e) { return {}; } });
    });
  }

  // mode 'full': aplica o que for mais novo na nuvem e envia o que for mais novo aqui. 'push': só envia.
  // Retorna true se dados locais foram atualizados pela nuvem.
  function sync(mode) {
    if (!cfg.token || !navigator.onLine) return Promise.resolve(false);
    return findGist().then(function (id) {
      return readRemote(id).then(function (remote) {
        var rk = remote.keys || {}, out = {}, pulled = false, push = false;
        SYNC_KEYS.forEach(function (k) {
          var r = rk[k], lt = meta[k] || 0, has = mem.has(k);
          if (r && (!has || r.ts > lt)) {
            out[k] = r;
            if (mode === 'full') { mem.set(k, r.value); put(k, r.value); meta[k] = r.ts; pulled = true; }
          } else if (has && (!r || lt > r.ts)) {
            out[k] = { ts: lt, value: mem.get(k) }; push = true;
          } else if (r) { out[k] = r; }
        });
        if (pulled) saveMeta();
        var next = push ? gh('/gists/' + id, { method: 'PATCH', body: JSON.stringify({ files: (function () {
          var f = {}; f[FILE] = { content: JSON.stringify({ v: 1, keys: out }) }; return f; })() }) }) : Promise.resolve();
        return next.then(function () { status = 'Sincronizado às ' + new Date().toLocaleTimeString('pt-BR'); return pulled; });
      });
    }).catch(function (e) { status = 'Erro: ' + e.message; return false; });
  }
  function schedule() {
    if (!cfg.token) return;
    clearTimeout(timer);
    timer = setTimeout(function () { sync('push'); }, 3000);
  }

  // ---------- interface ----------
  function buildUi() {
    var themeBtn = document.getElementById('theme-toggle-btn');
    if (!themeBtn || document.getElementById('sync-btn')) return;
    var wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;gap:8px;flex-shrink:0';
    themeBtn.parentNode.insertBefore(wrap, themeBtn);
    var b = document.createElement('button');
    b.id = 'sync-btn'; b.type = 'button'; b.className = 'theme-btn'; b.setAttribute('aria-label', 'Sincronização');
    b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-15-6.7L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15 6.7L21 16"/><path d="M16 16h5v5"/></svg>';
    wrap.appendChild(b); wrap.appendChild(themeBtn);
    b.addEventListener('click', openModal);
  }
  function openModal() {
    var m = document.createElement('div');
    m.style.cssText = 'position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = '<div class="card-elevated" style="width:100%;max-width:440px;max-height:90vh;overflow:auto">' +
      '<h2 class="section-heading">Sincronizar dispositivos</h2>' +
      '<p class="section-desc">Seu progresso, textos e flashcards ficam num Gist <b>privado</b> da sua conta GitHub. Use o mesmo token em todos os aparelhos.</p>' +
      '<p class="section-desc">1) <a href="https://github.com/settings/tokens/new?scopes=gist&description=APRUMO" target="_blank" rel="noopener" style="color:var(--accent-amber)">Crie um token</a> (classic, só a permissão <i>gist</i>).<br>2) Cole abaixo e toque em Salvar.</p>' +
      '<label class="field-label" style="margin-top:12px">Token do GitHub</label>' +
      '<input id="sync-token" class="input-control" type="password" autocomplete="off" placeholder="ghp_..." />' +
      '<p id="sync-status" class="section-desc" style="margin-top:10px"></p>' +
      '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">' +
      '<button id="sync-save" class="btn-primary" type="button">Salvar e sincronizar</button>' +
      '<button id="sync-off" class="btn-ghost-danger" type="button">Desativar</button>' +
      '<button id="sync-close" class="btn-secondary" type="button">Fechar</button></div></div>';
    document.body.appendChild(m);
    var tok = m.querySelector('#sync-token'), st = m.querySelector('#sync-status');
    tok.value = cfg.token || ''; st.textContent = cfg.token ? (status || 'Ativa neste aparelho.') : 'Sincronização desativada.';
    m.querySelector('#sync-close').onclick = function () { m.remove(); };
    m.querySelector('#sync-off').onclick = function () { cfg = {}; localStorage.removeItem(CFG); tok.value = ''; st.textContent = 'Desativada neste aparelho.'; };
    m.querySelector('#sync-save').onclick = function () {
      cfg = { token: tok.value.trim() }; localStorage.setItem(CFG, JSON.stringify(cfg));
      st.textContent = 'Sincronizando...';
      sync('full').then(function (pulled) {
        if (pulled) { location.reload(); } else { st.textContent = status; }
      });
    };
  }

  // ---------- boot ----------
  openDb().then(loadAll).then(function () {
    try { meta = JSON.parse(mem.get(META) || '{}'); } catch (e) { meta = {}; }
    migrate();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    var guard = new Promise(function (r) { setTimeout(function () { r(false); }, 3500); });
    return Promise.race([sync('full'), guard]);
  }).then(function () {
    window.__aprumoBoot();
    buildUi();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { clearTimeout(timer); sync('push'); }
      else if (cfg.token) { sync('full').then(function (p) { if (p) location.reload(); }); }
    });
    window.addEventListener('online', function () { sync('push'); });
  });
})();
