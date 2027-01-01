(function () {
'use strict';
if (window.top !== window.self) return;
document.body.insertAdjacentHTML('afterbegin', '<header hidden>  <strong>工作平台</strong>  <nav aria-label="主選單"><button type="button" data-go="search">查詢</button><button type="button" data-go="projects">專案</button><button type="button" data-go="finance">月報</button><button type="button" data-go="todos" hidden>待辦</button><button type="button" data-go="building" hidden>建案</button><button type="button" data-go="notebook" hidden>筆記本</button><button type="button" data-go="learn" hidden>學習</button><button type="button" data-go="guests" hidden>留言</button><button type="button" data-go="shares">對外分享</button><button type="button" data-go="upload">上傳謄本</button></nav>  <span class="right"><button type="button" class="link" data-go="update">更新資料</button><button type="button" class="link" data-go="access" hidden>權限</button><span id="who"></span></span></header><main id="main"><p role="status">讀取資料中…</p></main>');
var main = document.getElementById('main');
/* 同一份程式開兩個地方：財務後台（另一個網址 desk/）是完整的平台；工作平台一樣，只少了財務。財務的資料後端只送給財務後台。 */
var FIN = document.documentElement.getAttribute('data-app') === 'fin';
if (FIN) document.querySelector('header strong').textContent = '財務後台';
else document.querySelectorAll('[data-go=finance], [data-go=update]').forEach(function (b) { b.remove(); });
var DB = null, view = { name: 'search' }, query = { q: '', owner: '', kind: '', state: '' }, busy = false;
var PING = 0.3025;

/* GitHub 版：先用 Google 登入拿到身分憑證，每次呼叫後端都帶上。憑證只放在記憶體，關掉網頁就沒了。 */
var HOST = (function () {
  var FIN = document.documentElement.getAttribute('data-app') === 'fin', CFG = window.APP_CONFIG, token = '', claims = {}, waiting = null, started = false, cover = document.getElementById('cover'), home = cover, loading = null;
  // LINE、FB 這類程式裡的瀏覽器，Google 不給登入
  var inside = /\bLine\//i.test(navigator.userAgent) ? 'LINE' : /FBAN|FBAV|FB_IAB|Instagram|MicroMessenger/i.test(navigator.userAgent) ? '這個程式' : '';

  // 手機上不跳 Google 的自動登入小視窗，只留按鈕：少載一個框，也少一個可能讓分頁當掉的地方
  var phone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform);
  /* 記下走到哪一步。分頁當掉時不會有 pagehide，下次打開就知道上次停在哪裡。 */
  var last = '';
  try { var old = JSON.parse(localStorage.getItem('test-step') || 'null'); if (old && !old.end) last = old.at + ' 停在「' + old.step + '」'; } catch (e) { /* 讀不到就算了 */ }
  function step(name) { try { localStorage.setItem('test-step', JSON.stringify({ step: name, at: new Date().toLocaleTimeString('zh-TW', { hour12: false }) })); } catch (e) { /* 存不了就算了 */ } }
  window.addEventListener('pagehide', function () { try { var s = JSON.parse(localStorage.getItem('test-step') || 'null'); if (s) { s.end = true; localStorage.setItem('test-step', JSON.stringify(s)); } } catch (e) { /* 同上 */ } });
  step('打開封面');

  /* 瀏覽器會留舊檔，改版後看到的還是舊畫面。打開時問一次現在的版本，不同就自己重新載入。
     登入後不動；登入過期又回到這頁，而且沒有打到一半的東西，才換。 */
  var MINE = document.documentElement.getAttribute('data-v'), left = false;
  function idle() {
    if (cover) return !cover.querySelector('.gbtn') && !cover.querySelector('.enter').disabled && !cover.querySelector('dialog[open]') && !Array.from(cover.querySelectorAll('input, textarea')).some(function (i) { return i.value; });   // 訪客留言打到一半也不換
    return !loading && !valid() && !waiting && !SHOTS.length && !document.querySelector('.job') &&
      !Array.from(document.querySelectorAll('textarea, input:not([type=search])')).some(function (i) { return i.type === 'checkbox' || i.type === 'radio' ? i.checked !== i.defaultChecked : i.value !== i.defaultValue; });
  }
  async function renew() {
    try {
      if (!MINE || !idle()) return;
      var page = await (await fetch(location.pathname, { cache: 'reload', credentials: 'omit' })).text(), now = (/data-v="([0-9a-f]+)"/.exec(page) || [])[1];
      if (!now || now === MINE || !idle()) return;
      // 20 秒內最多試兩次，免得一直重新載入。之後再打開可以再試：瀏覽器有時又拿出更舊的那份
      var was = (sessionStorage.getItem('renewed') || '').split('|'), tries = was[0] === now && Date.now() - was[1] < 20000 ? Number(was[2]) : 0;
      if (tries > 1) return;
      // 網頁還沒載完就重新載入，Chrome 會當作沒這回事，所以等載完
      if (document.readyState !== 'complete') await new Promise(function (ok) { window.addEventListener('load', function () { setTimeout(ok, 50); }); setTimeout(ok, 4000); });
      if (!idle()) return;
      sessionStorage.setItem('renewed', now + '|' + Date.now() + '|' + (tries + 1));
      // 重新載入還是舊的，就換一個瀏覽器沒存過的網址
      if (tries) location.replace(location.pathname + '?r=' + now); else location.reload();
    } catch (e) { /* 問不到就照舊用 */ }
  }
  renew();
  document.addEventListener('visibilitychange', function () { if (document.hidden) left = true; else if (left) { left = false; renew(); } });

  function read(jwt) {
    var b = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), function (c) { return c.charCodeAt(0); })));
  }
  function valid() { return token && claims.exp * 1000 > Date.now() + 60000; }
  function gsi() {
    return new Promise(function (ok, fail) {
      var n = 0;
      (function wait() {
        if (window.google && google.accounts && google.accounts.id) return ok(google.accounts.id);
        if (++n > 100) return fail(new Error('Google 登入程式載入失敗，請檢查網路或廣告阻擋程式，再重新整理。'));
        setTimeout(wait, 100);
      })();
    });
  }
  /* ---------- 財務密碼（只有財務後台） ---------- */
  /* pass 是後端給的通行證，和 Google 憑證一樣只放記憶體。滿一小時，或 Google 重新登入，就再輸入一次。 */
  var pass = '', passTill = 0, greet = null, asking = null, me = '';
  function passed() { return pass && Date.now() < passTill; }
  function took(r) { pass = r.pass; passTill = Date.now() + 3600e3 - 60000; if (r.last) greet = r; }
  function field(label, fresh) {
    var i = el('input', { type: 'password', inputmode: 'numeric', maxlength: 12, autocomplete: fresh ? 'new-password' : 'off' });
    return [el('label', {}, label, i), i];
  }
  /* s 是後端說的狀態。change 是自己要換密碼，可以取消。 */
  function askPass(s, change) {
    if (asking) return asking;
    if (change) s.name = me; else me = s.name;
    asking = new Promise(function (ok) {
      var card = el('form', {}), box = el('div', { class: 'gate shut', role: 'dialog', 'aria-modal': 'true', 'aria-label': '輸入密碼' }, card), warn = el('div', { role: 'alert' });
      function out() { return link('登出', HOST.leave); }
      function end(r) { if (r) took(r); box.remove(); asking = null; ok(); }
      function say(text) { warn.textContent = ''; if (text) warn.append(el('p', { class: 'warn', text: text })); }
      function put() { card.textContent = ''; card.append.apply(card, [].slice.call(arguments).filter(Boolean)); }
      function busy(b, text, job) {
        var was = b.textContent; b.disabled = true; b.textContent = text; say('');
        job().catch(function (e) { say(reason(e)); }).then(function () { b.disabled = false; b.textContent = was; });
      }
      async function ask(fn, args) {
        if (!valid()) { await signIn('登入時間到了，請再登入一次。'); }
        var o = await send(fn, args);
        if (o.login) { token = ''; await signIn('登入已失效，請再登入一次。'); o = await send(fn, args); }
        if (o.denied) { HOST.leave(); throw new Error('這個帳號不能進來。'); }
        if (o.error) throw new Error(o.error);
        return o.value;
      }
      async function look() { s = await ask('passState', []); draw(); }
      function again() { var b = el('button', { type: 'button', class: 'go line', text: '再看一次' }); b.addEventListener('click', function () { busy(b, '讀取中…', look); }); return b; }
      function first(i) { setTimeout(function () { i.focus(); }, 30); }
      function draw(text) {
        card.onsubmit = function (e) { e.preventDefault(); };
        if (change || s.mode === 'open') return fresh();
        if (s.mode !== 'ask') {
          var why = s.mode === 'wait' ? '錯太多次，' + s.till + ' 以後再試。' : s.mode === 'dead' ? '連錯 10 次，已經鎖住，要重設才能再用。' : '還沒有設定密碼。';
          return put(el('h1', { text: s.mode === 'none' ? '設定密碼' : '請輸入密碼' }), el('p', { class: 'warn', text: why }), s.mode === 'wait' ? null : help(), el('div', { class: 'inside' }, again(), out()));
        }
        var f = field('密碼'), b = el('button', { type: 'submit', class: 'go', text: '進入' });
        put(el('h1', { text: '請輸入密碼' }), el('p', { class: 'small', text: s.name }), warn, f[0], b, el('div', { class: 'inside' }, link('忘記密碼', forgot), out()));
        say(text || (s.bad ? count() : ''));
        card.onsubmit = function (e) {
          e.preventDefault(); if (b.disabled) return; if (!f[1].value) return f[1].focus();
          busy(b, '核對中…', async function () { var r = await ask('enterPass', [f[1].value]); if (r.ok) return end(r); s = r.state; draw(s.mode === 'ask' ? '密碼不對。' + count() : ''); });
        };
        first(f[1]);
      }
      function count() { return s.hard ? '再錯 ' + s.left + ' 次就會鎖住，要重設才能再用。' : '再錯 ' + s.left + ' 次會鎖 15 分鐘。'; }
      function help() { return el('p', { text: s.owner ? '請用管理帳號在後台打開設定，30 分鐘內回來這裡設新的。' : '請 ' + s.boss + ' 在「權限」幫你打開，30 分鐘內回來這裡設新的。' }); }
      function forgot() { say(''); put(el('h1', { text: '忘記密碼' }), help(), el('p', { class: 'small', text: '設好新的之前，舊密碼還是能用。' }), warn, el('div', { class: 'inside' }, again(), link('回去輸入', function () { draw(); }))); }
      function fresh() {
        var o = change ? field('現在的密碼') : null, a = field('新密碼（6 到 12 位數字）', true), c = field('再打一次', true), b = el('button', { type: 'submit', class: 'go', text: change ? '改密碼' : '設定並進入' });
        put(el('h1', { text: change ? '改密碼' : '設定密碼' }), el('p', { class: 'small', text: s.name + (!change && s.till ? '，請在 ' + s.till + ' 前設好' : '') }), warn, o && o[0], a[0], c[0], el('p', { class: 'small', text: '不要用生日、電話，也不要跟手機解鎖碼一樣。瀏覽器問要不要記住，請按不要。' }), b,
          el('div', { class: 'inside' }, change ? link('取消', function () { end(); }) : el('span'), change ? null : out()));
        card.onsubmit = function (e) {
          e.preventDefault(); if (b.disabled) return;
          if (!/^\d{6,12}$/.test(a[1].value)) return say('密碼要 6 到 12 位數字。');
          if (a[1].value !== c[1].value) return say('兩次打的不一樣。');
          busy(b, '設定中…', async function () {
            var r = await ask('setPass', [a[1].value, o ? o[1].value : '']); if (r.ok) { end(r); if (change) toast('密碼改好了'); return; }
            s = r.state; if (change && s.mode === 'ask') return say('現在的密碼不對。' + count()); change = false; pass = ''; draw();
          });
        };
        first((o || a)[1]);
      }
      draw(); cover_(box);
    });
    return asking;
  }
  /* 滿一小時，不等他按下一個東西就先蓋住 */
  if (FIN) setInterval(function () { if (pass && !passed() && !waiting && !asking) call('passState', []).catch(function () { /* 按下一步時會再問 */ }); }, 15000);

  /* 登入畫面蓋在上面，不清掉後面的內容；憑證一小時到期時，正在核對的謄本不會不見。 */
  function signIn(note) {
    if (waiting) return waiting;
    waiting = (cover ? opened(note) : gsi()).then(function (id) {
      return new Promise(function (ok, fail) {
        var spot = el('div', { class: 'gbtn' }), front = cover;
        if (front) { front.querySelector('.enter').hidden = true; front.querySelector('.in').append(spot); }
        var box = front || el('div', { class: FIN ? 'gate shut' : 'gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': '登入' }, el('div', {}, el('h1', { text: FIN ? '請登入' : '工作平台' }), el('p', { text: note || '請用名單上的 Google 帳號登入。' }), spot, FIN ? link('登出', HOST.leave) : link('先不登入，回到畫面', function () { id.cancel(); box.remove(); fail(new Error('還沒登入，所以這一步沒有做。要做的話再按一次。')); })));
        if (!front) cover_(box);
        function done(r) {
          token = r.credential; claims = read(token); pass = ''; step('登入成功');
          id.cancel();
          spot.remove(); cover = null; waiting = null;
          // 第一次讀資料要等幾秒，封面留著講清楚，不要讓人以為當掉
          if (front) { front.querySelector('.note').textContent = '登入成功，正在讀取資料。大約要幾秒，請不要關掉。'; loading = front; } else box.remove();
          ok();
        }
        HOST.done = done;
        if (!started) { started = true; id.initialize({ client_id: CFG.clientId, callback: function (r) { HOST.done(r); }, auto_select: !phone && !FIN, cancel_on_tap_outside: false }); }
        id.renderButton(spot, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', locale: 'zh_TW' });
        if (!phone && !FIN) id.prompt();
      });
    });
    waiting.catch(function () { waiting = null; });
    return waiting;
  }
  /* 放大的地籍圖、照片打開時，瀏覽器會鎖住它後面的東西；登入畫面要放進最上面那個框，才按得到。框關了就搬回網頁上。 */
  function cover_(box) {
    var top = Array.from(document.querySelectorAll('dialog[open]')).pop();
    (top || document.body).append(box);
    if (top) top.addEventListener('close', function () { if (box.parentNode === top) cover_(box); }, { once: true });
  }
  /* 封面是公開的訪客區：一張圖和聯絡資訊，免登入。按了左上角的標誌才載入 Google 登入。 */
  function opened(note) {
    var btn = cover.querySelector('.enter'), msg = cover.querySelector('.note');
    msg.textContent = note || '';
    btn.hidden = false;
    if (inside) {
      // 訪客照樣看得到圖，要登入才說不行
      btn.onclick = function () {
        btn.hidden = true;
        msg.textContent = inside + '裡面不能登入，請改用手機的 Safari 或 Chrome 打開這個網頁。';
        msg.after(el('a', { class: 'out', href: location.pathname + '?openExternalBrowser=1', text: '用瀏覽器打開' }));
      };
      return new Promise(function () { /* 換瀏覽器才能繼續 */ });
    }
    return new Promise(function (ok) {
      btn.onclick = function () {
        btn.disabled = true;
        gsi().then(ok, function (e) { msg.textContent = reason(e); }).then(function () { btn.disabled = false; });
      };
    });
  }
  /* 不在名單的人回到訪客區，不會看到後台。要換帳號就按「換帳號」或標誌。
     後端只認 gmail.com，別種信箱不用送出去問，直接當作不在名單。 */
  function outside() { return (claims.email || '').toLowerCase().split('@')[1] !== 'gmail.com'; }
  function turnAway() {
    google.accounts.id.disableAutoSelect(); token = ''; claims = {}; uncover();
    cover = home; document.body.prepend(home); home.scrollTop = 0; step('不在名單，回到訪客區');
    // 對訪客只說歡迎，不提名單、不顯示信箱；登錯帳號的人可以按旁邊的小字換
    var again = signIn(FIN || !document.getElementById('ask') ? '這個帳號不能進來。' : '歡迎你來！有想問的，往下拉留言給我們。');
    home.querySelector('.note').append(el('button', { type: 'button', class: 'swap', text: '換帳號', on: { click: function (e) { e.target.remove(); home.querySelector('.enter').click(); } } }));
    home.dispatchEvent(new Event('gift'));
    return again;
  }
  function uncover() { if (loading) { loading.remove(); loading = null; } }
  /* 全部資料分 6 份同時要，比一次要快很多。收訊不好掉了一份，就再要一次那份。 */
  async function sendAll() {
    try {
      var got = await Promise.all([0, 1, 2, 3, 4, 5].map(function (n) {
        var ask = [{ part: n, last: last, device: navigator.userAgent, app: FIN ? 'fin' : '' }];
        return send('getData', ask).catch(function () { return send('getData', ask); });
      }));
      var bad = got.filter(function (o) { return o.login || o.denied || o.error || o.pass; })[0];
      if (bad) return bad;
      var all = got.map(function (o) { return o.value; }), value = Object.assign.apply(null, [{}].concat(all));
      value.tables = Object.assign.apply(null, [{}].concat(all.map(function (v) { return v.tables; })));
      return { value: value };
    } finally { uncover(); }
  }
  async function send(fn, args) {
    var res;
    try {
      // 不帶 cookie：同時登入幾個 Google 帳號都不影響
      res = await fetch(CFG.api, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, keepalive: fn === 'leavePass', body: JSON.stringify(pass ? { token: token, pass: pass, fn: fn, args: args } : { token: token, fn: fn, args: args }) });
      var text = await res.text(), out;
    } catch (e) { throw new Error('連不上資料，請檢查網路再試一次。'); }
    finally { if (fn !== 'getData' && !/Pass|passState/.test(fn)) uncover(); }
    try { out = JSON.parse(text); } catch (e) { throw new Error('資料伺服器沒有正常回應，請稍後再試。'); }
    return out;
  }
  async function call(fn, args) {
    if (!valid()) await signIn(token ? '登入時間到了，請再登入一次。剛才的內容還在。' : '');
    if (outside()) { await turnAway(); return call(fn, args); }
    var go = fn === 'getData' ? sendAll : send, out = null;
    if (FIN && !passed()) { pass = ''; out = await send('passState', []); if (out.value) { await askPass(out.value); out = null; } else if (out.error) out = null; }   // 沒有財務權限的，讓下面照舊說明
    if (!out) out = await go(fn, args);
    if (out.login) { token = ''; await signIn('登入已失效，請再登入一次。'); out = await go(fn, args); }
    if (out.denied) { await turnAway(); return call(fn, args); }
    if (out.pass) { if (!FIN) throw new Error('這一步要到財務後台做。'); pass = ''; await askPass(out.pass); return call(fn, args); }
    if (out.error) throw new Error(out.error);
    return out.value;
  }
  return {
    call: call,
    leave: function () { google.accounts.id.disableAutoSelect(); if (pass && valid()) send('leavePass', [pass]).catch(function () { /* 一小時後也會自己失效 */ }); location.reload(); },
    /* 進來之後說一次上次的時間，以及之後有沒有人打錯 */
    hello: function (main) { if (!greet) return; if (greet.bad) main.prepend(el('p', { class: 'warn', text: '上次進來之後，有 ' + greet.bad + ' 次密碼打錯。不是你的話，請改密碼。' })); main.prepend(el('p', { class: 'small', text: '上次進來：' + greet.last })); greet = null; },
    step: step,
    go: function (now, next) { history.replaceState(now, ''); history.pushState(next, ''); },
    onBack: function (fn) { window.addEventListener('popstate', function (e) { fn(e.state); }); },
    readerUrl: function () { return Promise.resolve((FIN ? '../' : '') + 'access-reader.js' + (MINE ? '?v=' + MINE : '')); },
    sheet: function (db) { return db.sheet; },
    email: function () { return claims.email || ''; },
    ready: function () {
      document.title = FIN ? '財務後台' : '工作平台';
      try { localStorage.setItem('test-own', '1'); } catch (e) { /* 存不了就算了，只是自己開分享網址也會被計次 */ }
      document.querySelector('header').hidden = false;
      var who = document.getElementById('who');
      if (FIN) who.append(' ', link('改密碼', async function () { try { if (!valid() || !passed()) await call('passState', []); askPass({}, true); } catch (e) { toast(reason(e)); } }));
      who.append(' ', link('登出', this.leave));
    }
  };
})();

function server(fn) {
  return HOST.call(fn, [].slice.call(arguments, 1));
}
function reason(e) { return String(e && e.message ? e.message : e).replace(/^(Error|Exception):\s*/, ''); }

/* 建立畫面元素。文字一律用 textContent，資料裡的符號不會變成網頁碼。 */
function el(tag, attrs) {
  var e = document.createElement(tag);
  Object.keys(attrs || {}).forEach(function (k) {
    if (k === 'on') Object.keys(attrs.on).forEach(function (n) { e.addEventListener(n, attrs.on[n]); });
    else if (k === 'text') e.textContent = attrs.text;
    else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
  });
  [].slice.call(arguments, 2).forEach(function add(c) {
    if (Array.isArray(c)) c.forEach(add);
    else if (c !== null && c !== undefined && c !== '') e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  });
  return e;
}
function link(text, fn) { return el('button', { type: 'button', class: 'link', text: text, on: { click: fn } }); }
function table(heads, rows, foot) {
  var numeric = heads.map(function (h) { return h.charAt(0) === '>'; });
  function cells(r, tag) { return r.map(function (c, i) { return el(i === 0 ? 'th' : tag, { class: numeric[i] ? 'n' : null, scope: i === 0 ? 'row' : null }, c); }); }
  return el('div', { class: 'box' }, el('table', {},
    el('thead', {}, el('tr', {}, heads.map(function (h, i) { return el('th', { scope: 'col', class: numeric[i] ? 'n' : null, text: h.replace('>', '') }); }))),
    el('tbody', {}, rows.map(function (r) { return el('tr', {}, cells(r, 'td')); })),
    foot && foot.length ? el('tfoot', {}, foot.map(function (r) { return el('tr', {}, cells(r, 'td')); })) : ''));
}
/* ---------- 收合 ---------- */
/* 一次只開一塊，內容點開才建立。記住每一頁開著哪一塊、列到第幾筆，按上一頁回來時還在原位。 */
var SEEN = {};
function seen() { var k = [view.name, view.id, view.tab].join('|'); return SEEN[k] = SEEN[k] || { open: null, shown: {} }; }
function fold(title, hint, body, opt) {
  opt = opt || {};
  var mem = opt.free ? null : seen(), inner = el('div', { class: 'in' }), built = false;
  var open = mem && mem.open !== null ? mem.open === title : !!opt.open;
  function fill() { if (!built) { built = true; inner.append.apply(inner, [].concat(body()).filter(Boolean)); } }
  var d = el('details', { class: opt.side ? 'fold shots' : 'fold', open: open }, el('summary', {}, opt.mark || '', el('b', { text: title }), hint ? el('span', { class: 'hint' }, hint) : '', opt.side || ''), inner);
  if (open) fill();
  d.addEventListener('toggle', function () {
    if (!d.isConnected) return;
    if (d.open) {
      fill();
      if (mem) mem.open = title; else if (!opt.one) return;
      [].forEach.call(d.parentNode.children, function (x) { if (x !== d && x.tagName === 'DETAILS') x.open = false; });
    } else if (mem && mem.open === title) mem.open = '';
  });
  return d;
}
/* 長的清單先列幾筆，要看再往下加。draw(n) 畫出前 n 筆。 */
function pages(total, size, key, draw) {
  var mem = seen().shown, box = el('div', {});
  function show(n) {
    mem[key] = n; box.textContent = '';
    box.append.apply(box, [].concat(draw(n)));
    if (n < total) box.append(el('div', { class: 'more' }, el('span', { text: '列出 ' + n + ' 筆，共 ' + total + ' 筆' }), link('再看 10 筆', function () { show(n + 10); }), link('全部列出', function () { show(total); })));
  }
  show(Math.max(size, mem[key] || 0));
  return box;
}
function list(key, heads, items, row, size) { return pages(items.length, size || 5, key, function (n) { return table(heads, items.slice(0, n).map(row)); }); }
function stat(label, value) { return el('div', {}, el('span', { text: label }), el('strong', {}, value)); }

/* ---------- 數字與日期 ---------- */
function fmt(n, d) { return n === '' || n === null || n === undefined ? '' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function m2(n) { return fmt(n, 2); }
function ping(n) { return n === '' ? '' : fmt(n * PING, 2); }
function price(n) { return n === '' ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function roc(iso) { var p = String(iso).split('-'); return p.length === 3 ? (Number(p[0]) - 1911) + '/' + p[1] + '/' + p[2] : ''; }
function gcd(a, b) { return b ? gcd(b, a % b) : a; }
function addShares(list) {
  var n = 0n, d = 1n;
  if (list.length === 1) return list[0].num + '/' + list[0].den;
  list.forEach(function (s) {
    if (!s.den) return;
    var sd = BigInt(s.den); n = n * sd + BigInt(s.num) * d; d = d * sd;
    var g = gcd(n, d) || 1n; n /= g; d /= g;
  });
  return list.length ? n + '/' + d : '';
}
function age(iso) {
  if (!iso) return 'none';
  var p = iso.split('-').map(Number), now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (new Date(p[0] + 1, p[1] - 1, p[2]) >= today) return 'y1';
  return new Date(p[0] + 3, p[1] - 1, p[2]) >= today ? 'y3' : 'old';
}
var AGE = { y1: ['green', '1 年內'], y3: ['blue', '1 到 3 年'], old: ['red', '超過 3 年'], none: ['gray', '沒有謄本'] };
function docTag(iso, words) { var a = age(iso); return el('span', { class: 'tag ' + AGE[a][0], text: iso ? (words ? AGE[a][1] + '，' : '') + roc(iso) : '沒有謄本' }); }

/* ---------- 整理資料 ---------- */
var COLS = {
  '專案': ['id', 'name', 'state', 'strategy', 'note', 'folder', 'ask', 'web'],
  '資產': ['id', 'kind', 'city', 'town', 'section', 'no', 'bno', 'address', 'area', 'zone', 'use', 'status', 'note'],
  '持有明細': ['id', 'asset', 'project', 'contract', 'owner', 'num', 'den', 'held'],
  '所有人': ['id', 'name', 'mask'],
  '地價紀錄': ['id', 'asset', 'source', 'date', 'ym', 'unit', 'total', 'ym2', 'unit2', 'code', 'note', 'doc'],
  '謄本檔案': ['id', 'type', 'code', 'date', 'name', 'file', 'project', 'by', 'at', 'state'],
  '謄本標的': ['id', 'doc', 'asset', 'section', 'no', 'area', 'ym', 'unit', 'limited', 'check'],
  '謄本抵押': ['target', 'order', 'holder', 'type', 'amount', 'date', 'receipt'],
  '借款': ['id', 'owner', 'org', 'ym', 'first', 'left', 'late', 'type', 'use', 'set', 'note', 'rate', 'rateFrom'],
  '還款明細': ['id', 'loan', 'no', 'date', 'pay', 'principal', 'interest', 'left', 'from'],
  '抵押設定': ['id', 'bank', 'type', 'amount', 'receipt', 'cert', 'date', 'until', 'end', 'note', 'endWhy'],
  '擔保物': ['id', 'asset', 'end', 'setting', 'rank'],
  '取得合約': ['id', 'project', 'no', 'seller', 'signed', 'moved', 'total', 'scribe', 'agent', 'deedTax', 'gainTax', 'landPrice', 'housePrice', 'note'],
  '費用': ['id', 'project', 'vendor', 'amount', 'signed', 'done', 'note', 'kind', 'owner']
};
function build(data) {
  var T = {}, db = { can: data.can || { owner: true, edit: true, first: true, fin: true, share: true }, updated: data.updated, sheet: data.sheet || '', byKey: {}, assetByKey: {}, T: T, fixed: data.fixed };
  Object.keys(COLS).forEach(function (n) {
    T[n] = data.tables[n].map(function (r) { var o = {}; COLS[n].forEach(function (c, i) { o[c] = r[i]; }); return o; });
  });
  T['謄本檔案'].forEach(function (f) { f.cloud = f.state.indexOf('雲端') === 0 && !!f.file; f.targets = []; f.group = docGroup(f.type, f.name); });
  function index(rows) { var m = {}; rows.forEach(function (r) { m[r.id] = r; }); return m; }
  db.projects = T['專案'].sort(function (a, b) { return a.id - b.id; }); db.project = index(db.projects);
  db.owners = T['所有人']; db.owner = index(db.owners);
  db.assets = T['資產']; db.asset = index(db.assets);
  db.docs = T['謄本檔案']; var docs = index(db.docs), targets = index(T['謄本標的']);
  db.projects.forEach(function (p) { p.assets = []; p.title = ('0' + p.id).slice(-2) + ' ' + p.name.replace(/^(台中|臺中|彰化|苗栗)--/, ''); });
  db.assets.forEach(function (a) {
    a.holds = []; a.prices = []; a.targets = []; a.maps = []; a.projects = [];
    a.land = a.kind === '土地' || a.kind === '田賦';
    a.title = a.no ? a.section + ' ' + a.no : a.address;
    if (a.no) db.assetByKey[a.section + '|' + a.no] = a;
    if (a.bno) db.assetByKey[a.bno.replace(/^(.*?)(\d[\d-]*)$/, '$1|建號 $2')] = a;
  });
  T['持有明細'].forEach(function (h) {
    var a = db.asset[h.asset], p = db.project[h.project]; if (!a) return;
    a.holds.push(h);
    if (p && a.projects.indexOf(p) < 0) { a.projects.push(p); p.assets.push(a); }
  });
  T['謄本標的'].forEach(function (t) {
    t.file = docs[t.doc]; t.rights = []; t.key = t.section + '|' + t.no;
    if (t.file) { t.file.targets.push(t); (db.byKey[t.key] = db.byKey[t.key] || []).push(t); }
    var a = db.asset[t.asset]; if (!a || !t.file) return;
    (t.file.type === '地籍圖' ? a.maps : a.targets).push(t);
  });
  T['謄本抵押'].forEach(function (r) { if (targets[r.target]) targets[r.target].rights.push(r); });
  T['地價紀錄'].forEach(function (r) {
    var a = db.asset[r.asset];
    if (a && r.unit !== '') a.prices.push({ ym: r.ym, unit: r.unit, date: r.date, doc: r.source === '謄本', source: r.source });
  });
  db.assets.forEach(function (a) {
    a.targets.sort(function (x, y) { return y.file.date < x.file.date ? -1 : y.file.date > x.file.date ? 1 : y.id - x.id; });
    a.date = a.targets.length ? a.targets[0].file.date : '';
    a.targets.forEach(function (t) { if (t.unit !== '') a.prices.push({ ym: t.ym, unit: t.unit, date: t.file.date, doc: true, cloud: 1, source: '謄本' }); });
    // 有謄本的排前面，再看公告年月、查詢日期；同年月同金額只留一筆（以雲端找得到的謄本為準）
    a.prices.sort(function (x, y) { return (y.doc - x.doc) || (ymKey(y.ym) - ymKey(x.ym)) || ((y.cloud || 0) - (x.cloud || 0)) || (y.date < x.date ? -1 : y.date > x.date ? 1 : 0); });
    var seen = {};
    a.prices = a.prices.filter(function (p) { var k = p.ym + '|' + p.unit + '|' + p.doc; if (seen[k]) return false; return (seen[k] = true); });
    a.hay = norm([a.section + a.no, a.city, a.town, a.address, a.bno, a.projects.map(function (p) { return p.title + ' ' + p.name; }).join(' ')].join(' '));
  });
  db.projects.forEach(function (p) {
    p.assets.sort(byPlace);
    p.lands = p.assets.filter(function (a) { return a.land; });
    p.missing = p.lands.filter(function (a) { return !a.date; });
  });
  db.assets.sort(byPlace);
  db.fills = data.tables['成本填補'] || null;
  db.idle = data.idle || null;
  db.places = data.places ? data.places.rows.map(readPlace) : []; db.placeError = data.places && data.places.error || '';
  db.asks = data.asks || null;
  db.prices = data.prices ? data.prices.rows.map(readPrice) : []; db.priceError = data.prices && data.prices.error || ''; db.todoError = data.todos && data.todos.error || ''; db.todos = data.todos ? data.todos.rows.map(readTodo) : []; db.contacts = data.contacts ? data.contacts.rows.map(readContact) : []; db.contactError = data.contacts && data.contacts.error || ''; linkTodos(db);
  db.notes = readNotes(data.notes, data.logs); db.noteError = [data.notes, data.logs].map(function (x) { return x && x.error || ''; }).filter(Boolean).join(' ');
  db.building = data.building ? readBuilding(data.building) : null;
  return db;
}
function ymKey(ym) { var p = String(ym).split('/'); return p.length === 2 ? Number(p[0]) * 12 + Number(p[1]) : 0; }
function byPlace(a, b) {
  if (a.land !== b.land) return a.land ? -1 : 1;
  if (a.section !== b.section) return a.section < b.section ? -1 : 1;
  var x = a.no.split('-').map(Number), y = b.no.split('-').map(Number);
  return (x[0] - y[0]) || ((x[1] || 0) - (y[1] || 0)) || (a.address < b.address ? -1 : 1);
}
function norm(s) { return String(s).normalize('NFKC').replace(/台/g, '臺').toLowerCase(); }

/* ---------- 查詢 ---------- */
/* 「940」找得到 940 和 940-4，不會找到 1940；「秀山段81-9」連著打也可以。 */
function matcher(q) {
  var words = norm(q).replace(/地號|建號/g, ' ').replace(/之(?=\d)/g, '-').split(/[\s,、，]+/).filter(Boolean);
  function hitNo(a, w) { return a.no === w || a.no.indexOf(w.slice(-1) === '-' ? w : w + '-') === 0; }
  return function (a) {
    return words.every(function (w) {
      if (/^\d+(-\d*)?$/.test(w)) return hitNo(a, w) || a.bno.replace(/^\D+/, '') === w || (!a.no && a.hay.indexOf(w) >= 0) || a.projects.some(function (p) { return a.no === '' && String(p.id) === w; });
      if (a.hay.indexOf(w) >= 0 && !/段\d/.test(w)) return true;
      var m = /^(.*段)(\d+(?:-\d*)?)$/.exec(w);
      return !!m && norm(a.section).indexOf(m[1]) >= 0 && hitNo(a, m[2]);
    });
  };
}
function find() {
  var hit = matcher(query.q);
  return DB.assets.filter(function (a) {
    if (query.kind === 'land' ? !a.land : query.kind && a.kind !== query.kind) return false;
    if (query.state && age(a.date) !== query.state) return false;
    return hit(a) && (!query.owner || a.holds.some(function (h) { return String(h.owner) === query.owner; }));
  }).map(function (a) {
    var holds = a.holds.filter(function (h) { return !query.owner || String(h.owner) === query.owner; });
    return { a: a, share: addShares(holds), held: holds.length ? holds.reduce(function (s, h) { return s + Number(h.held || 0); }, 0) : '' };
  });
}
function total(rows, land) { return rows.reduce(function (s, r) { return s + (r.a.land === land && r.a.kind !== '車輛' ? Number(r.held || 0) : 0); }, 0); }

function priceCell(a) {
  var p = a.prices[0]; if (!p) return '';
  return [price(p.unit), el('br'), el('span', { class: 'small', text: p.source + ' ' + roc(p.date) })];
}
function showSearch() {
  function field(label, node) { return el('label', {}, label, node); }
  function select(key, options) {
    return el('select', { on: { change: function () { query[key] = this.value; results(); } } }, options.map(function (o) { return el('option', { value: o[0], selected: query[key] === o[0], text: o[1] }); }));
  }
  var box = el('input', { type: 'search', autocomplete: 'off', placeholder: '例如：西湳北段 940' });
  box.value = query.q;
  var timer = null;
  box.addEventListener('input', function () { query.q = this.value; clearTimeout(timer); timer = setTimeout(results, 150); });
  var out = el('div', { id: 'results' });
  var used = [query.owner, query.kind, query.state].filter(Boolean).length;
  main.append(el('h1', { text: '查物件、地號、面積' }),
    el('div', { class: 'filters', style: 'margin-bottom:12px' }, field('地段、地號、專案、門牌都可以打', box)),
    fold('篩選', used ? '用了 ' + used + ' 個條件' : '所有人、類別、謄本狀態', function () {
      return el('div', { class: 'filters', style: 'margin:0' }, field('所有人', select('owner', [['', '全部']].concat(DB.owners.map(function (o) { return [String(o.id), o.name]; })))),
        field('類別', select('kind', [['', '全部'], ['land', '土地'], ['房屋', '房屋'], ['車輛', '車輛']])),
        field('謄本狀態', select('state', [['', '全部'], ['y1', '1 年內'], ['y3', '1 到 3 年'], ['old', '超過 3 年'], ['none', '沒有謄本']])));
    }, { free: true, open: used > 0 }), out);
  function results(back) {
    var rows = find(), land = total(rows, true), house = total(rows, false), asked = query.q.trim() || query.owner || query.kind || query.state;
    if (back !== true) { seen().shown = {}; query.list = false; }
    out.textContent = '';
    out.append(el('div', { class: 'stats', role: 'status', style: 'margin-top:22px' }, stat(asked ? '符合筆數' : '全部', rows.length + ' 筆'),
      land ? stat('持有土地', m2(land) + ' ㎡') : '', land ? stat('土地坪數', ping(land) + ' 坪') : '', house ? stat('持有房屋', m2(house) + ' ㎡，' + ping(house) + ' 坪') : ''));
    if (!rows.length) { out.append(el('p', { text: '找不到。試試只打地段或地號，或把篩選改成「全部」。' })); return; }
    if (!asked && !query.list) { out.append(el('p', {}, '打地段或地號就會列出來。', link('直接列出清單', function () { query.list = true; results(true); }))); return; }
    out.append(pages(rows.length, 10, 'rows', function (n) {
      var some = rows.slice(0, n), more = query.wide;
      var wide = table(['地號', '地段', '專案'].concat(more ? ['>總面積 ㎡', '>持分', '>持有 ㎡'] : [], ['>持有坪'], more ? ['>公告現值／㎡'] : [], ['謄本日期']), some.map(function (r) {
        var a = r.a;
        return [link(a.no || a.address, function () { go({ name: 'asset', id: a.id }); }), a.section || a.kind, a.projects.map(function (p) { return p.title; }).join('、')]
          .concat(more ? [m2(a.area), r.share, m2(r.held)] : [], [ping(r.held)], more ? [priceCell(a)] : [], [a.kind === '車輛' ? '' : docTag(a.date)]);
      }));
      return [el('div', { class: 'wide' }, wide), el('div', { class: 'cards' }, some.map(function (r) {
        var a = r.a;
        return el('button', { type: 'button', class: 'card', on: { click: function () { go({ name: 'asset', id: a.id }); } } },
          el('div', {}, el('b', { text: a.title }), a.kind === '車輛' ? '' : docTag(a.date)),
          el('span', { text: r.held === '' ? '沒有持有資料' : '持有 ' + ping(r.held) + ' 坪' }));
      }))];
    }), el('p', { class: 'small wide' }, '點地號看明細。', link(query.wide ? '收起面積、持分、公告現值' : '加看面積、持分、公告現值', function () { query.wide = !query.wide; results(true); })));
  }
  results(true);
}

/* ---------- 地號明細 ---------- */
function fileLink(f) {
  if (!f.cloud) return f.name + '（沒有放雲端，在電腦）';
  var a = driveLink(f), mark = f.state.replace(/^雲端，?/, '');
  return mark ? [a, el('br'), el('span', { class: 'tag red', text: mark })] : a;
}
/* 網址帶上登入的帳號，同時登入多個帳號時才不會用錯。 */
function gUrl(url) { return HOST.email() ? url + (url.indexOf('?') < 0 ? '?' : '&') + 'authuser=' + encodeURIComponent(HOST.email()) : url; }
function driveLink(f) { return !DB.can.owner ? link(f.name, function () { openPdf(f, this); }) : el('a', { href: gUrl('https://drive.google.com/file/d/' + encodeURIComponent(f.file) + '/view'), target: '_blank', rel: 'noopener', text: f.name }); }
/* 只能查詢的帳號沒有雲端權限，由後端把 PDF 送過來。先開分頁再下載，才不會被擋彈出視窗。 */
async function openPdf(f, btn) {
  if (btn.disabled) return;
  var tab = window.open('', '_blank'), old = btn.parentNode.querySelector('.warn');
  if (old) old.remove();
  btn.disabled = true; btn.textContent = f.name + '（開啟中…）';
  try {
    var r = await server('getPdf', f.id);
    var url = URL.createObjectURL(new File([Uint8Array.from(atob(r.base64), function (c) { return c.charCodeAt(0); })], r.name, { type: 'application/pdf' }));
    if (tab && !tab.closed) tab.location.href = url;
    else { var a = el('a', { href: url, download: r.name }); document.body.append(a); a.click(); a.remove(); }
  } catch (e) { if (tab) tab.close(); btn.after(el('span', { class: 'warn small', role: 'alert', style: 'display:block;margin:4px 0', text: reason(e) })); }
  btn.disabled = false; btn.textContent = f.name;
}
function showAsset(id) {
  var a = DB.asset[id];
  if (!a) { go({ name: 'search' }); return; }
  var t = a.targets.filter(function (x) { return x.file.type.indexOf('個人') < 0; })[0] || a.targets[0], p = a.prices[0], held = a.holds.reduce(function (s, h) { return s + Number(h.held || 0); }, 0);
  main.append(link('回查詢結果', function () { go({ name: 'search' }); }), el('h1', { text: a.title, style: 'margin-bottom:4px' }),
    el('p', { class: 'sub', text: [a.city + a.town, a.projects.map(function (x) { return x.title; }).join('、'), a.zone, a.use, a.status].filter(Boolean).join('，') }));
  if (t && t.limited) main.append(el('p', { class: 'warn', text: '謄本（' + roc(t.file.date) + '）有查封、假扣押、假處分或預告登記，請打開謄本看。' }));
  if (t && t.area !== '' && a.area !== '' && Math.abs(t.area - a.area) > 0.005) main.append(el('p', { class: 'warn', text: '面積和謄本不同：Access ' + m2(a.area) + ' ㎡，謄本（' + roc(t.file.date) + '）' + m2(t.area) + ' ㎡。可能是分割或合併前的舊謄本。' }));
  var off = a.holds.filter(function (h) { return h.den && Math.abs(a.area * h.num / h.den - h.held) > 0.02; });
  if (off.length) main.append(el('p', { class: 'warn', text: '取得面積和持分算出來的不同：' + off.map(function (h) { return ownerName(h) + ' 持分算出 ' + m2(a.area * h.num / h.den) + ' ㎡，Access 是 ' + m2(h.held) + ' ㎡'; }).join('；') + '。' }));
  main.append(el('div', { class: 'stats' }, stat('總面積', m2(a.area) + ' ㎡'), stat('坪數', ping(a.area) + ' 坪'),
    p ? stat('公告現值（' + (p.ym || p.source + ' ' + roc(p.date)) + '）', price(p.unit) + ' 元／㎡') : '', a.kind === '車輛' ? '' : el('div', {}, el('span', { text: '謄本狀態' }), docTag(a.date, true))));
  var rights = !t ? el('p', { text: '雲端沒有謄本。' }) : t.area === '' ? el('p', { text: '最新一份是掃描檔，請打開檔案看。' }) :
    t.rights.length ? table(['權利人', '種類', '>擔保總金額'], t.rights.map(function (r) { return [r.holder + '（' + roc(r.date) + '）', r.type, r.amount === '' ? '' : price(r.amount) + ' 元']; })) :
    el('p', { text: t.file.type.indexOf('個人') >= 0 ? '最新一份是個人謄本，看不到全部抵押。' : '沒有登記抵押。' });
  var files = a.targets.concat(a.maps).filter(function (x) { return x.file.state !== '已移除'; });
  main.append(el('div', {},
    fold('持有人', a.holds.length ? a.holds.length + ' 筆，' + ping(held) + ' 坪' : '沒有資料', function () {
      return a.holds.length ? table(['所有人', '>持分', '>㎡', '>坪'], a.holds.map(function (h) { return [ownerName(h), h.num + '/' + h.den, m2(h.held), ping(h.held)]; }),
        [['合計', addShares(a.holds), m2(held), ping(held)]]) : el('p', { text: 'Access 沒有持有資料。' });
    }),
    a.kind === '車輛' ? '' : fold('謄本上的抵押', !t ? '沒有謄本' : t.area === '' ? '請看掃描檔' : t.rights.length ? t.rights.length + ' 筆' : t.file.type.indexOf('個人') >= 0 ? '看不到全部' : '沒有', function () { return [t ? el('p', { class: 'small', text: '謄本 ' + roc(t.file.date) }) : '', rights]; }),
    fold('地價紀錄', a.prices.length ? a.prices.length + ' 筆' : '沒有', function () {
      return [a.prices.length ? list('price', ['公告年月', '>公告現值／㎡', '來源'], a.prices, function (x) { return [x.ym || '沒有記錄', price(x.unit), x.source + ' ' + roc(x.date)]; }) : el('p', { text: '沒有紀錄。' }),
        a.prices.some(function (x) { return x.source === '財產清單'; }) && a.holds.some(function (h) { return h.num !== h.den; }) ? el('p', { class: 'small', text: '財產清單的單價只算一個人的持分，會比實際低。' }) : ''];
    }),
    fold('檔案', files.length ? files.length + ' 份' : '沒有', function () {
      return [files.length ? list('file', ['檔名', '類型'], files, function (x) { return [fileLink(x.file), x.file.type]; }) : el('p', { text: '雲端沒有檔案。' }),
        files.some(function (x) { return /一類/.test(x.file.type + x.file.name); }) ? el('p', { class: 'small', text: '第一類謄本有完整姓名和身分證字號，不要給仲介。' }) : ''];
    }),
    a.note ? fold('備註', '', function () { return el('p', { text: a.note }); }) : ''));
}
function ownerName(h) { return DB.owner[h.owner] ? DB.owner[h.owner].name : '不明'; }

/* ---------- 專案 ---------- */
/* 路：現況記成「通行用」，或分區、地類本來就是道路、交通用地。 */
function isRoad(a) { return a.status === '通行用' || a.zone === '道路用地' || a.use === '交通用地'; }
/* 只剩道路：每一筆土地都是路，也沒有房屋。有一筆不是就不算。 */
function onlyRoad(p) { return p.lands.length > 0 && p.lands.length === p.assets.length && p.lands.every(isRoad); }
function byId(a, b) { return a.id - b.id; }
var ROAD = '只剩道路';
function projectGroups() {
  var by = {}, first = PROJECT_STATES;
  DB.projects.forEach(function (p) { var k = stateOf(p); (by[k] = by[k] || []).push(p); });
  function rank(k) { return k === ROAD ? 9 : k === NO_STATE ? 8 : first.indexOf(k) >= 0 ? first.indexOf(k) : 5; }
  return Object.keys(by).sort(function (a, b) { return rank(a) - rank(b); }).map(function (k) { return { key: k, items: by[k].sort(byId) }; });
}
/* ---------- 謄本狀態：照地號看缺哪些、哪些太舊，再照專案收在一起 ---------- */
var DOC_STATES = [['none', '沒有謄本'], ['old', '超過 3 年'], ['changed', '內容有變'], ['no2', '缺第二類'], ['y3', '1 到 3 年'], ['y1', '1 年內']];
function docStateOf(a) {
  var two = a.targets.filter(function (t) { return t.file.cloud && t.file.group === 2; })[0], out = [age(a.date)];
  if (a.date && !two) out.push('no2');
  if (two && two.file.state.indexOf('內容已變動') >= 0) out.push('changed');
  return out;
}
function docStates(body, mem) {
  var by = {}, out = el('div', {});
  DOC_STATES.forEach(function (k) { by[k[0]] = []; });
  DB.assets.forEach(function (a) { if (a.land) docStateOf(a).forEach(function (k) { by[k].push(a); }); });
  var tabs = DOC_STATES.filter(function (k) { return by[k[0]].length; });
  body.append(el('p', { class: 'small', text: '數字是地號筆數。點專案看是哪幾筆，只剩道路的專案排在最後。' }), out);
  function draw() {
    if (!tabs.length) { out.append(el('p', { text: '還沒有土地。' })); return; }
    var now = by[mem.doc] && by[mem.doc].length ? mem.doc : tabs[0][0], groups = DB.projects.map(function (p) { return { id: p.id, p: p, title: p.title, road: stateOf(p) === ROAD, lands: p.lands.filter(function (a) { return by[now].indexOf(a) >= 0; }) }; });
    groups.push({ id: 1e9, title: '沒有歸專案', road: false, lands: by[now].filter(function (a) { return !a.projects.length; }) });
    groups = groups.filter(function (g) { return g.lands.length; }).sort(function (a, b) { return a.road - b.road || byId(a, b); });
    out.textContent = '';
    out.append(pickBar('tabs', '謄本狀態', tabs.map(function (k) { return [k[0], k[1], by[k[0]].length]; }), now, function (k) { mem.doc = k; mem.shown = {}; draw(); }),
      el('div', { class: 'job', style: 'margin:0' }, now === 'no2' ? el('p', { class: 'small', text: '線上只有第一類或第三類，沒有可以給仲介的第二類。' }) : '', paged(groups, 'docs', function (g) {
        return fold(g.title, [g.road ? el('span', { text: ROAD }) : '', el('span', { text: g.lands.length + ' 筆' + (g.p && g.p.lands.length > g.lands.length ? '，共 ' + g.p.lands.length + ' 筆' : '') })], function () {
          return [paged(g.lands, 'd' + g.id, function (a) {
            return el('button', { type: 'button', class: 'prow', on: { click: function () { go({ name: 'asset', id: a.id }); } } }, el('b', { text: a.title }), el('span', { class: 'hint' }, docTag(a.date)));
          }), g.p ? link('看這個專案', function () { go({ name: 'project', id: g.id, tab: 'docs' }); }) : ''];
        }, { free: true, one: true });
      })));
  }
  draw();
}

/* ---------- 專案：左欄選專案，右邊上排切要看的 ---------- */
/* 上次看的專案記在這台裝置，只記編號。 */
var LAST_PROJECT = 0;
function lastProject(id) {
  try { if (id) localStorage.setItem('test-project', String(id)); else if (!LAST_PROJECT) LAST_PROJECT = Number(localStorage.getItem('test-project')) || 0; } catch (e) { /* 存不了就算了 */ }
  if (id) LAST_PROJECT = id;
  return DB.project[LAST_PROJECT] || (projectGroups()[0] || { items: [] }).items[0] || null;
}
function projectHome() { return SEEN['projects||home'] = SEEN['projects||home'] || { tab: 'todo' }; }
/* 有沒有空間在待辦旁邊放地籍圖 */
function roomy() { return window.matchMedia('(min-width: 1100px)').matches; }
function projectTodo(p) {
  var mine = DB.todos.filter(function (t) { return t.pids.indexOf(p.id) >= 0; });
  return { jobs: mine.filter(function (t) { return t.open; }).map(function (t) { return t.job; }).filter(function (j, i, a) { return a.indexOf(j) === i; }).sort(byJob), done: mine.filter(function (t) { return !t.open; }).sort(byDone) };
}
function heldIn(p) { return function (a) { return a.holds.filter(function (h) { return h.project === p.id; }).reduce(function (s, h) { return s + Number(h.held || 0); }, 0); }; }

function showProjects() {
  var tab = view.tab === 'price' && DB.can.price ? 'price' : view.tab === 'docs' ? 'docs' : '', p = tab ? null : lastProject();
  if (p) { view = { name: 'project', id: p.id }; showProject(p.id); return; }
  var body = projectFrame(null, tab);
  if (!tab) body.append(el('p', { text: '還沒有專案。' }));
  else {
    body.append(el('h2', { class: 'desk', text: tab === 'price' ? '全部開價紀錄' : '謄本狀態' }));
    if (tab === 'price') body.append(priceBlock()); else docStates(body, seen());
  }
}
/* 標題、左欄和右邊的空位。手機上左欄收成一個選單。how 是別的畫面借用左欄時的不同：點了去哪裡（next）、右邊的字（count）、排在最上面不選專案的那一項（all）。 */
function projectFrame(p, tab, how) {
  var home = projectHome(), body = el('div', { class: 'todobody' }), at = p && p.id + stateOf(p);
  if (at && home.at !== at) { home.at = at; home.open = stateOf(p); }   // 換專案或改狀態，左欄打開它那一組
  var list = el('div', {}), find = el('input', { type: 'search', autocomplete: 'off', placeholder: '找專案：名稱或編號', 'aria-label': '找專案' }), extra = [];
  function item(on, title, count, next, cls) {
    return el('button', { type: 'button', class: cls || null, 'aria-pressed': String(on), on: { click: function () {
      if (busy) return;
      if (on) { query.p = find.value = ''; paint(); shut(); return; }
      query.p = ''; setAsk(null); go(next);
    } } }, el('span', { text: title }), count ? el('span', { class: 'count', text: String(count) }) : '');
  }
  function one(x) { return item(x === p, x.title, how ? how.count(x) : DB.can.todo ? projectTodo(x).jobs.length : 0, how ? how.next(x.id) : { name: 'project', id: x.id }, 'inner'); }
  function hits() {
    var word = norm(query.p || '').trim();
    return word ? DB.projects.filter(function (x) { return /^\d+$/.test(word) && x.id === Number(word) || norm(x.title + ' ' + x.name).indexOf(word) >= 0; }).sort(byId) : null;
  }
  function paint() {
    var hit = hits();
    list.textContent = '';
    if (hit) { list.append(hit.length ? paged(hit, 'find', one) : el('p', { class: 'small nohit', role: 'status', text: '找不到這個專案。' })); return; }
    projectGroups().forEach(function (g) {
      var on = home.open === g.key;
      list.append(el('button', { type: 'button', class: 'others', 'aria-expanded': String(on), on: { click: function () { home.open = on ? '' : g.key; paint(); [].some.call(list.children, function (b) { if (b.firstChild.textContent === g.key) b.focus(); return b === document.activeElement; }); } } }, el('span', { text: g.key }), el('span', { class: 'count', text: g.items.length + ' 個' })));
      if (on) list.append.apply(list, g.items.map(one));
    });
  }
  find.value = query.p || '';
  find.addEventListener('input', function () { query.p = find.value; delete seen().shown.find; paint(); });
  find.addEventListener('keydown', function (e) { var hit = e.key === 'Enter' && !e.isComposing && hits(); if (hit && hit.length) list.querySelector('button').click(); });
  paint();
  if (how) extra = item(!p, how.all, 0, how.next());
  else {
    if (DB.can.price) extra.push(item(tab === 'price', '全部開價紀錄', livePrices().length, { name: 'projects', tab: 'price' }));
    extra.push(item(tab === 'docs', '謄本狀態', 0, { name: 'projects', tab: 'docs' }));
  }
  var nav = el('div', { class: 'side projects', role: 'group', 'aria-label': '看哪一個專案' }, how ? [extra, el('hr')] : '', find, list, how ? '' : [el('hr'), extra]);
  var pick = el('button', { type: 'button', class: 'sidepick', 'aria-expanded': 'false', on: { click: function () { pick.setAttribute('aria-expanded', String(nav.classList.toggle('on'))); } } }, el('b', { text: p ? p.title : how ? how.all : tab === 'price' ? '全部開價紀錄' : tab === 'docs' ? '謄本狀態' : '選專案' }));
  function shut() { nav.classList.remove('on'); pick.setAttribute('aria-expanded', 'false'); }
  main.append(how ? '' : el('h1', { text: '專案', style: 'margin-bottom:12px' }), el('div', { class: 'todos2' }, el('div', {}, pick, nav), body));
  return body;
}
function showProject(id) {
  var p = DB.project[id], home = projectHome();
  if (!p) { go({ name: 'projects' }); return; }
  if (view.tab) { home.tab = view.tab; delete view.tab; }   // 別的畫面指定要看哪一項
  lastProject(p.id);
  var mine = heldIn(p), body = projectFrame(p, ''), land = p.lands.reduce(function (s, a) { return s + mine(a); }, 0), files = DB.docs.filter(function (d) { return d.project === p.id && d.state !== '已移除'; }), todo = projectTodo(p), more = projectMore(p);
  function fact2(label, value) { return el('span', {}, el('i', { text: label }), el('b', { text: value })); }
  var state = stateLine(p);
  body.append(el('div', { class: 'ttl' }, el('h2', { text: p.title }), el('span', { class: 'tools' }, VIEWS.print && allowed('print') ? [toolBtn('print', '列印', function () { go({ name: 'print', id: p.id }); }), typeof makePdf === 'function' ? toolBtn('share', '分享 PDF', function () { go({ name: 'print', id: p.id, how: 'share' }); }) : ''] : '', state.btn), state.box),
    p.lands.length ? el('div', { class: 'stats2' }, fact2('土地', p.lands.length + ' 筆'), fact2('持有', ping(land) + ' 坪'), fact2('分區', zoneText(p, mine)), fact2('每坪開價', Number(p.ask) ? perPing(p.ask) : '未填')) : '', askLine(p), briefBox(p));
  var tabs = [DB.can.todo && ['todo', '待辦', DB.todoError ? undefined : todo.jobs.length, function () { return todoPart(p, todo); }],
    ['land', p.lands.length || !p.assets.length ? '土地' : '房屋', p.lands.length || p.assets.length, function () { return landPart(p, mine); }],
    ['docs', '謄本', files.length, function () { return docPart(p, files); }],
    DB.can.price && ['price', '開價', DB.priceError ? undefined : livePrices(p).length, function () { return pricePart(p); }],
    (p.lands.length || DB.places.some(function (x) { return Number(x.project) === p.id; })) && ['map', '地籍圖', undefined, function () { return el('div', { class: 'duo' }, projectMap(p), projectPlace(p)); }],
    more.length && ['more', '更多', undefined, function () { return el('div', { class: 'morelist' }, more); }]].filter(Boolean);
  var now = tabs.filter(function (t) { return t[0] === home.tab; })[0] || tabs[0];
  body.append(pickBar('picks three', '要看哪一項', tabs, now[0], function (k) { if (busy) return; home.tab = k; setAsk(null); seen().card = ''; view.scroll = window.scrollY; draw(); }), el('div', { class: 'part' }, now[3]()));
}
/* 待辦：未完成的一件一張卡，已完成的收在下面。寬螢幕旁邊放小張地籍圖。 */
function todoPart(p, todo) {
  if (DB.todoError) return el('p', { class: 'warn', text: '待辦讀不出來：' + DB.todoError });
  var add = el('div', {}), opt = { inside: true, project: true }, n = todo.jobs.length;
  var btn = el('button', { type: 'button', class: 'go', text: '新增', 'aria-expanded': 'false', on: { click: function () { var on = !add.firstChild; add.textContent = ''; btn.setAttribute('aria-expanded', String(on)); if (on) { add.append(newTodo(function () { btn.click(); }, p.id)); add.querySelector('input').focus(); } } } });
  var box = el('div', { class: 'todos' }, el('div', { class: 'inside' }, el('h2', { text: n ? '未完成 ' + n + ' 件' : '沒有未完成的待辦' }), btn), add, n ? cards('todo', todo.jobs, function (j) { return jobCard(j, { inside: true, project: true, first: j === todo.jobs[0] }); }) : '',
    todo.done.length ? fold('已完成和封存', todo.done.length + ' 筆', function () { return cards('tododone', todo.done, function (t) { return doneCard(t, opt); }); }, { free: true }) : '');
  if (!p.lands.length || !roomy()) return box;
  var small = el('div', { class: 'smallmap' }, el('p', { class: 'small', role: 'status', text: '讀取地籍圖…' })), pair = el('div', { class: 'pair' }, box, small);
  function alone() { small.remove(); pair.className = ''; }
  mapsOf(p).then(function (d) {
    var m = d.maps[0];
    if (!m || !d.pic || d.pic.error) { alone(); return; }
    function big() { bigMap(p.id, m, d.pic); }
    small.textContent = '';
    small.append(el('button', { type: 'button', class: 'mapview', 'aria-label': '放大 ' + m.name, on: { click: big } }, el('img', { src: picSrc(d.pic), alt: m.name })), el('p', { class: 'small' }, m.date ? mapName(m) + ' 地籍圖' : '地籍圖', '　', link('放大', big)));
  }, alone);
  return pair;
}
/* 6 筆一頁的表格；手機改成一筆一塊，不用左右滑。 */
function pagedTable(key, heads, items, row) {
  return paged(items, key, null, function (some) {
    return el('div', {}, el('div', { class: 'wide' }, table(heads, some.map(row))), el('div', { class: 'cards box stack' }, some.map(function (x) {
      var r = row(x);
      return el('div', {}, el('b', {}, r[0]), r.slice(1).map(function (v, i) { return v === '' || v === null || v === undefined ? '' : el('p', {}, el('span', { text: heads[i + 1].replace('>', '') }), el('span', {}, v)); }));
    })));
  });
}
function landPart(p, mine) {
  if (!p.assets.length) return el('p', { text: '這個專案在 Access 沒有持有明細。' });
  function open(a) { return function () { go({ name: 'asset', id: a.id }); }; }
  function tag(a) { return a.kind === '車輛' ? '' : docTag(a.date); }
  var rest = p.assets.length - p.lands.length;
  return [paged(p.assets, 'asset', null, function (some) {
    return el('div', {}, el('div', { class: 'wide' }, table(['地號', '>總面積 ㎡', '>持有 ㎡', '>持有坪', '分區', '謄本日期'], some.map(function (a) { return [link(a.title, open(a)), m2(a.area), m2(mine(a)), ping(mine(a)), [a.zone, a.use].filter(Boolean).join(' '), tag(a)]; }))),
      el('div', { class: 'cards box' }, some.map(function (a) { return el('button', { type: 'button', class: 'landrow', on: { click: open(a) } }, el('span', {}, el('b', { text: a.title }), el('span', { class: 'small', text: '持有 ' + m2(mine(a)) + ' ㎡　' + ping(mine(a)) + ' 坪' })), tag(a)); })));
  }), p.lands.length && rest ? el('p', { class: 'small', text: '清單包含土地 ' + p.lands.length + ' 筆，房屋或車輛 ' + rest + ' 筆。' }) : ''];
}
function docPart(p, files) {
  var lost = p.missing;
  return [lost.length ? lost.length > PAGE ? fold('缺謄本', lost.length + ' 筆', function () { return paged(lost, 'lost', function (a) { return el('p', { text: a.title }); }); }, { free: true }) : el('p', { text: '缺謄本的地號：' + lost.map(function (a) { return a.title; }).join('、') }) : '',
    files.length ? paged(files, 'file', function (f) { return el('div', { class: 'filerow' }, el('span', {}, fileLink(f)), el('span', { class: 'small', text: f.type })); }, 'box') : el('p', { text: '雲端沒有檔案。' }),
    p.folder ? el('p', {}, el('a', { href: gUrl('https://drive.google.com/drive/folders/' + encodeURIComponent(p.folder)), target: '_blank', rel: 'noopener', text: '打開雲端資料夾' })) : ''];
}
function projectMore(p) {
  return [DB.can.fin ? projectMoney(p) : '', projectNotes(p), DB.can.share ? fold('對外分享', '給仲介或銀行的網址', function () { return typeof sendsFold === 'function' ? [sendsFold(p), shareBox(p)] : shareBox(p); }) : ''].flat().filter(Boolean);
}

/* ---------- 月報（以前叫資產負債） ---------- */
/* 算法照 Access 的 frm_資產負債表和 qry_現金流_*。範圍是所有人 1～3 的土地，房屋和車輛不估價，保證別人的借款不算。 */
var MINE = [1, 2, 3];
function isMine(id) { return MINE.indexOf(id) >= 0; }
function money(n) { return n === '' || n === null || n === undefined ? '' : fmt(Math.round(n), 0); }
/* Access 的 Round 是四捨六入五成雙 */
function rnd(n, d) { var k = Math.pow(10, d || 0), x = n * k, f = Math.floor(x), r = x - f; return (Math.abs(r - 0.5) < 1e-7 ? f + f % 2 : Math.round(x)) / k; }
function sumOf(rows, f) { return rows.reduce(function (s, r) { return s + (Number(f(r)) || 0); }, 0); }
function isLease(name) { return /租賃|合迪|中租|和潤|裕融|新鑫/.test(name); }
function org(name) { return name.replace(/股份有限公司$/, ''); }

function finance() {
  if (DB.fin) return DB.fin;
  if (typeof useFills === 'function') useFills();   // 網頁填的成本先蓋上去再算
  var T = DB.T, F = { projects: [], gains: [], loans: T['借款'], dealOf: {}, setting: {}, plan: {} };
  function add(o, k, v) { o[k] = (o[k] || 0) + v; }
  T['取得合約'].forEach(function (c) { F.dealOf[c.project + '|' + c.no] = c; });
  T['抵押設定'].forEach(function (s) { F.setting[s.id] = s; s.assets = []; s.loans = []; });
  T['擔保物'].forEach(function (g) { var s = F.setting[g.setting], a = DB.asset[g.asset]; if (s && a && !g.end) s.assets.push(a); });
  F.loans.forEach(function (l) { l.mine = isMine(l.owner); l.setting = F.setting[l.set] || null; if (l.setting) l.setting.loans.push(l); l.month = l.rate === '' ? 0 : l.left * l.rate / 12; });
  T['還款明細'].forEach(function (r) { (F.plan[r.loan] = F.plan[r.loan] || []).push(r); });
  Object.keys(F.plan).forEach(function (k) { F.plan[k].sort(function (a, b) { return a.no - b.no; }); });
  F.loans.forEach(function (l) { var p = F.plan[l.id]; l.plan = p || []; l.due = p ? p[p.length - 1].date : DB.fixed.due[l.id] || ''; });

  /* 每份合約的土地總面積，用來分攤合約金額 */
  var dealArea = {}, P = {};
  function each(f) {
    DB.assets.forEach(function (a) { if (a.land) a.holds.forEach(function (h) { var c = F.dealOf[h.project + '|' + h.contract]; if (c) f(a, h, c, Number(h.held) || 0); }); });
  }
  each(function (a, h, c, m) { add(dealArea, c.id, m); });
  each(function (a, h, c, m) {
    var p = P[c.project] = P[c.project] || { id: c.project, area: 0, cost: 0, ours: 0, land: {}, road: {}, held: {} };
    var cost = dealArea[c.id] ? m / dealArea[c.id] * ((Number(c.landPrice) || Number(c.total) || 0) + (Number(c.scribe) || 0) + (Number(c.agent) || 0) + (Number(c.deedTax) || 0) + (Number(c.gainTax) || 0)) : 0;
    p.area += m; p.cost += cost; add(p.held, h.owner, m);
    if (isMine(h.owner)) { p.ours += cost; add(a.status === '通行用' ? p.road : p.land, h.owner, m); }
  });
  var fees = T['費用'];
  F.people = MINE.map(function (id) { return { id: id, name: DB.owner[id] ? DB.owner[id].name : String(id), land: 0, road: 0, bank: 0, lease: 0, cost: 0 }; });
  Object.keys(P).forEach(function (id) {
    var p = P[id], j = DB.project[id]; if (!j) return;
    var my = fees.filter(function (f) { return f.project === p.id; }), all = p.cost + sumOf(my, function (f) { return f.amount; });
    var land = MINE.map(function (o) { return rnd((p.land[o] || 0) * PING, 2); }), road = MINE.map(function (o) { return rnd((p.road[o] || 0) * PING, 2); });
    var held = MINE.map(function (o) { return (p.land[o] || 0) + (p.road[o] || 0); }), ours = held[0] + held[1] + held[2];
    p.noCost = !all; F.gains.push(gainOf(p, j, all, my)); if (!ours) return;
    p.asked = j.ask > 0;
    p.price = p.asked ? j.ask : rnd(rnd(all / (p.area * PING)) * 1.3 / 100) * 100;
    var cost = rnd(p.ours + sumOf(my, function (f) { return f.owner === '' ? f.amount : 0; }) * ours / p.area + sumOf(my, function (f) { return isMine(f.owner) ? f.amount : 0; }));
    p.value = 0; p.ping = 0;
    F.people.forEach(function (w, i) {
      var a = rnd(land[i] * p.price), b = rnd(road[i] * p.price);
      w.land += a; w.road += b; w.cost += rnd(cost * held[i] / ours);
      p.value += a + b; p.ping += land[i] + road[i];
    });
    p.title = j.title; F.projects.push(p);
  });
  F.noCost = Object.keys(P).filter(function (id) { return P[id].noCost; }).length;
  F.projects.sort(function (a, b) { return b.value - a.value || a.id - b.id; });
  F.people.forEach(function (w) { F.loans.forEach(function (l) { if (l.owner === w.id) w[isLease(l.org) ? 'lease' : 'bank'] += Number(l.left) || 0; }); });
  var all = { name: '合計', land: 0, road: 0, bank: 0, lease: 0, cost: 0 };
  F.people.forEach(function (w) { ['land', 'road', 'bank', 'lease', 'cost'].forEach(function (k) { all[k] += w[k]; }); });
  F.cols = [all].concat(F.people);
  F.cols.forEach(function (w) { w.asset = w.land + w.road; w.debt = w.bank + w.lease; w.net = w.asset - w.debt; });
  F.mine = F.loans.filter(function (l) { return l.mine; }).sort(function (a, b) { return b.left - a.left || a.id - b.id; });
  F.others = F.loans.filter(function (l) { return !l.mine; });
  F.uncounted = T['抵押設定'].filter(function (s) { return !s.end && /抵押/.test(s.type) && !s.loans.length; });
  return (DB.fin = F);
}
/* ---------- 專案損益、股東損益 ---------- */
/* Access 的「總損益」是已銷售額減成本，但銷售合約沒有真的資料，所以這裡算的是「照開價賣掉」的預估。
   成本照 qry_專案彙總：合約價、代書、仲介、契稅、買的時候的增值稅，加上費用。
   股東照 qry_股東損益_依人依專案：用持份坪數佔全案的比例分成本和賣價，再扣指定給他的費用。 */
function gainOf(p, j, all, fees) {
  var deals = DB.T['取得合約'].filter(function (c) { return c.project === p.id; });
  // 合約價查不到的專案，用給的整案平均每坪成本；總表的帳面成本仍照 Access
  var ping = rnd(p.area * PING, 2), guess = (DB.fixed && DB.fixed.guess || {})[p.id] || 0;
  return { id: p.id, j: j, area: p.area, held: p.held, ping: ping, guess: guess, cost: guess ? rnd(ping * guess) + sumOf(fees, function (f) { return f.amount; }) : rnd(all), own: fees.filter(function (f) { return f.owner !== ''; }),
    ask: Number(j.ask) || 0, value: ping * (Number(j.ask) || 0), lack: guess ? 0 : deals.filter(function (c) { return !Number(c.total) && !Number(c.landPrice); }).length };
}
/* 名義人併到真正的股東。對照表在後端，網頁裡不放。 */
function realOwner(id) { var same = DB.fixed && DB.fixed.same || {}; return same[id] || id; }
function gainText(n) { return n < 0 ? el('b', { class: 'loss', text: '-' + money(-n) }) : el('b', { text: money(n) }); }
function costTag(g) { return g.guess ? [' ', el('span', { class: 'tag blue', text: '估計成本' })] : g.lack ? [' ', el('span', { class: 'tag red', text: '成本不全' })] : ''; }
function rateText(a, b) { return b ? (a / b * 100).toFixed(0) + '%' : ''; }
/* 兩個畫面共用：成交價打幾折 */
var DEAL_AT = 100;
function dealBar() {
  return el('label', { class: 'dealat' }, '假設成交價是開價的 ', el('select', { on: { change: function (e) { DEAL_AT = Number(e.target.value); view.scroll = window.scrollY; draw(); } } }, [100, 95, 90, 85, 80, 70].map(function (n) { return el('option', { value: String(n), selected: n === DEAL_AT, text: n === 100 ? '100%（照開價）' : n + '%' }); })));
}
function gainNote(F) {
  var bad = F.gains.filter(function (g) { return g.ask && g.cost && g.lack; }).length;
  var guess = F.gains.filter(function (g) { return g.guess && g.ask; }).map(function (g) { return ('0' + g.id).slice(-2) + ' 每坪 ' + money(g.guess); });
  return el('p', { class: 'small', text: (guess.length ? '標「估計成本」的，合約價查不到，整案用平均每坪成本算：' + guess.join('、') + '。' : '') + '預估損益＝坪數 × 開價 × 成交折數 − 成本，路也用同一個開價算。還沒扣賣的時候的土地增值稅、仲介費和之後的利息。' + (bad ? '標「成本不全」的有合約沒填價錢，實際賺的會比這裡少。' : '') });
}
function showGain(F) {
  var mem = seen(), mine = mem.mine === true, k = DEAL_AT / 100;
  function part(g) { return mine ? MINE.reduce(function (s, o) { return s + (g.held[o] || 0); }, 0) / g.area : 1; }
  var all = F.gains.map(function (g) { var x = part(g); return { g: g, x: x, title: g.j.title, state: stateOf(g.j), cost: g.cost * x, sold: g.value * k * x, gain: (g.value * k - g.cost) * x }; }).filter(function (r) { return r.x > 0; });
  var good = all.filter(function (r) { return r.g.ask && r.g.cost; }).sort(function (a, b) { return b.gain - a.gain; }), rest = all.filter(function (r) { return good.indexOf(r) < 0; });
  var part2 = good.filter(function (r) { return r.g.lack; });
  function sum(rows, key) { return sumOf(rows, function (r) { return r[key]; }); }
  function pick(on, text) { return el('button', { type: 'button', 'aria-pressed': String(on === mine), text: text, on: { click: function () { mem.mine = on; view.scroll = window.scrollY; draw(); } } }); }
  var cost = sum(good, 'cost'), gain = sum(good, 'gain'), groups = projectGroups().map(function (s) { return s.key; });
  main.append(el('div', { class: 'picks', role: 'group', 'aria-label': '算誰的' }, pick(false, '整個專案'), pick(true, '只算我方三人')), dealBar(),
    el('div', { class: 'stats' }, stat('預估損益', gainText(gain)), stat('成本', money(cost)), stat(DEAL_AT === 100 ? '照開價賣' : '成交價合計', money(sum(good, 'sold'))), stat('報酬率', rateText(gain, cost)), stat('算得出來的', good.length + ' 個，共 ' + all.length + ' 個')),
    el('p', { class: 'warn', text: part2.length ? '其中 ' + part2.length + ' 個專案的成本不全（有合約沒填價錢），佔預估損益 ' + money(sum(part2, 'gain')) + '。成本齊全的 ' + (good.length - part2.length) + ' 個，合計 ' + money(gain - sum(part2, 'gain')) + '。' : '成本都齊了。', hidden: !part2.length }));
  var box = el('div', {});
  groups.forEach(function (s) {
    var some = good.filter(function (r) { return r.state === s; }); if (!some.length) return;
    box.append(fold(s, [some.length + ' 個，', gainText(sum(some, 'gain'))], function () {
      return pagedTable('gain' + s, ['專案', '>預估損益', '>報酬率', '>成本', '>每坪成本', '>每坪成交價'], some, function (r) {
        return [[link(r.title, function () { go({ name: 'project', id: r.g.id }); }), costTag(r.g)], gainText(r.gain), rateText(r.gain, r.cost), money(r.cost), money(r.g.cost / r.g.ping), money(r.g.ask * k)];
      });
    }));
  });
  if (rest.length) box.append(fold('還算不出來', rest.length + ' 個，缺成本或開價', function () {
    return pagedTable('nogain', ['專案', '>坪數', '缺什麼'], rest.sort(function (a, b) { return a.g.id - b.g.id; }), function (r) { return [link(r.title, function () { go({ name: 'project', id: r.g.id }); }), fmt(r.g.ping * r.x, 2), [r.g.cost ? '' : '成本', r.g.ask ? '' : '開價'].filter(Boolean).join('、')]; });
  }));
  main.append(box, el('p', { class: 'small', text: '每坪成本就是保本價，成交低於它就賠。' }), gainNote(F));
}
function showWho(F) {
  var mem = seen(), k = DEAL_AT / 100, has = !!(DB.fixed && DB.fixed.same), join = has && mem.split !== true, by = {}, good = F.gains.filter(function (g) { return g.ask && g.cost; });
  good.forEach(function (g) {
    var part = {};
    Object.keys(g.held).forEach(function (o) { var id = join ? realOwner(Number(o)) : Number(o); part[id] = (part[id] || 0) + g.held[o]; });
    var shared = g.cost - sumOf(g.own, function (f) { return f.amount; });
    Object.keys(part).forEach(function (o) {
      var id = Number(o), x = part[o] / g.area, own = sumOf(g.own.filter(function (f) { return (join ? realOwner(f.owner) : f.owner) === id; }), function (f) { return f.amount; });
      var w = by[id] = by[id] || { id: id, name: DB.owner[id] ? DB.owner[id].name : '不明', rows: [] };
      w.rows.push({ g: g, title: g.j.title, x: x, ping: part[o] * PING, cost: shared * x, own: own, sold: g.value * k * x, gain: (g.value * k - shared) * x - own });
    });
  });
  function sum(rows, key) { return sumOf(rows, function (r) { return r[key]; }); }
  var people = Object.keys(by).map(function (o) { var w = by[o]; w.gain = sum(w.rows, 'gain'); w.rows.sort(function (a, b) { return b.gain - a.gain; }); return w; });
  var ours = people.filter(function (w) { return isMine(w.id); }).sort(function (a, b) { return a.id - b.id; }), others = people.filter(function (w) { return !isMine(w.id); }).sort(function (a, b) { return b.gain - a.gain; });
  function total(some) { return some.reduce(function (s, w) { return s + w.gain; }, 0); }
  function one(w) {
    return fold(w.name, [w.rows.length + ' 個專案，', gainText(w.gain)], function () {
      return [el('div', { class: 'stats' }, stat('預估損益', gainText(w.gain)), stat('分攤成本', money(sum(w.rows, 'cost'))), stat('分得賣價', money(sum(w.rows, 'sold'))), stat('個人費用', money(sum(w.rows, 'own')))),
        pagedTable('who' + w.id, ['專案', '>預估損益', '>持份', '>持份坪數', '>持份成本', '>分得賣價'], w.rows, function (r) {
          return [[link(r.title, function () { go({ name: 'project', id: r.g.id }); }), costTag(r.g)], gainText(r.gain), (r.x * 100).toFixed(1) + '%', fmt(r.ping, 2), money(r.cost), money(r.sold)];
        })];
    });
  }
  main.append(dealBar(), has ? el('label', { class: 'dealat' }, el('input', { type: 'checkbox', checked: join, on: { change: function (e) { mem.split = !e.target.checked; draw(); } } }), ' 子女名下的併到本人') : '',
    el('div', { class: 'stats' }, stat('我方三人預估', gainText(total(ours))), stat('其他股東預估', gainText(total(others))), stat('算得出來的', good.length + ' 個專案，共 ' + F.gains.length + ' 個')),
    el('h2', { text: '我方三人' }), el('div', {}, ours.map(one)), el('h2', { text: '其他股東' }), others.length ? pages(others.length, 6, 'others', function (n) { return others.slice(0, n).map(one); }) : el('p', { text: '沒有。' }),
    el('p', { class: 'small', text: '照 Access 的算法：持份坪數佔全案的比例，分攤成本和賣價。「已售分得」沒有列，因為 Access 還沒有真的銷售合約。' }), gainNote(F));
}
/* 從下個月起 12 個月 */
function cashflow(F, now) {
  var rent = sumOf(DB.fixed.rent, function (r) { return r[1]; });
  var bank = sumOf(F.mine, function (l) { return l.type !== '租賃放款' && !l.plan.length ? rnd(l.month) : 0; });
  var rows = [];
  for (var i = 1; i <= 12; i++) {
    var d = new Date(now.getFullYear(), now.getMonth() + i, 1), ym = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
    var r = { ym: ym, rent: rent, interest: 0, principal: 0, bank: bank, bankPrincipal: 0, notes: [], missing: DB.fixed.missing.map(function (m) { return ym >= m[1]; }) };
    F.mine.forEach(function (l) {
      l.plan.forEach(function (p, n) {
        if (p.date.slice(0, 7) !== ym) return;
        if (l.type === '租賃放款') { r.interest += Number(p.interest); r.principal += Number(p.principal); } else { r.bank += Number(p.interest); r.bankPrincipal += Number(p.principal); }
        if (n && n === l.plan.length - 1 && p.pay > l.plan[n - 1].pay * 2) r.notes.push(org(l.org) + '（原借 ' + wan(l.first) + '）到期，尾款 ' + wan(p.pay));
      });
    });
    r.net = r.rent - r.interest - r.principal - r.bank - r.bankPrincipal;
    rows.push(r);
  }
  return rows;
}
function wan(n) { return Number(n / 10000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' 萬'; }
function lots(assets, max) {
  var by = {}, out = [];
  assets.slice().sort(byPlace).forEach(function (a) { var k = a.no ? a.section.replace(/^.*[區鎮鄉市]/, '') : '房屋'; (by[k] = by[k] || []).push(a.no || a.address); });
  Object.keys(by).forEach(function (k) { var v = by[k]; out.push(k === '房屋' ? '房屋 ' + v.length + ' 間' : k + ' ' + v.slice(0, max).join('、') + (v.length > max ? ' 等 ' + v.length + ' 筆' : '')); });
  return out.join('；');
}

function showFinance() {
  var tab = view.tab || 'sum', F = finance();
  main.append(el('h1', { text: '月報' }), el('div', { class: 'tabs', role: 'group', 'aria-label': '月報' }, [['sum', '總表'], ['gain', '專案損益'], ['cost', '成本明細'], ['who', '股東損益'], ['loan', '借款'], ['cash', '現金流']].map(function (t) {
    return el('button', { type: 'button', 'aria-pressed': String(t[0] === tab), text: t[1], on: { click: function () { go({ name: 'finance', tab: t[0] }); } } });
  })));
  ({ sum: showSum, gain: showGain, cost: showCost, who: showWho, loan: showLoans, cash: showCash })[tab](F);
}
function showSum(F) {
  function line(label, f, strong) { return { strong: strong, cells: [label].concat(F.cols.map(f)) }; }
  function rate(a, b) { return b ? (a / b * 100).toFixed(1) + '%' : ''; }
  function by(k) { return function (w) { return money(w[k]); }; }
  var lines = [line('土地（不含路）', by('land')), line('路', by('road')), line('資產合計', by('asset'), 1), line('銀行、農會借款', by('bank')), line('租賃借款', by('lease')), line('負債合計', by('debt'), 1), line('淨資產', by('net'), 1),
    line('負債比（用開價算）', function (w) { return rate(w.debt, w.asset); }), line('帳面成本', by('cost')), line('負債比（用成本算）', function (w) { return rate(w.debt, w.cost); })];
  var t = table(['項目'].concat(F.cols.map(function (w) { return '>' + w.name; })), lines.map(function (l) { return l.cells; }));
  t.querySelectorAll('tbody tr').forEach(function (r, i) { if (lines[i].strong) r.className = 'strong'; });
  var all = F.cols[0];
  main.append(el('div', { class: 'stats' }, stat('資產', money(all.asset)), stat('負債', money(all.debt)), stat('淨資產', money(all.net)), stat('負債比（用開價算）', rate(all.debt, all.asset))),
    el('div', {},
      fold('細項和三人各自的數字', F.people.map(function (w) { return w.name; }).join('、'), function () { return t; }),
      fold('各專案（依金額）', F.projects.length + ' 個', function () {
        return list('project', ['專案', '>坪數', '>每坪價', '>金額'], F.projects, function (p) {
          return [link(p.title, function () { go({ name: 'project', id: p.id }); }), fmt(p.ping, 2), p.asked ? money(p.price) : [money(p.price), el('br'), el('span', { class: 'small', text: '成本加 3 成' })], money(p.value)];
        });
      }),
      fold('有設定、但沒算進負債', F.uncounted.length ? F.uncounted.length + ' 筆，' + money(sumOf(F.uncounted, function (s) { return s.amount; })) : '沒有', function () {
        return F.uncounted.length ? list('uncounted', ['權利人', '>設定金額', '擔保和說明'], F.uncounted, function (s) { return [s.bank, money(s.amount), [lots(s.assets, 3), s.note ? el('p', { class: 'small', style: 'margin:4px 0 0', text: s.note }) : '']]; }) : el('p', { text: '沒有。' });
      })),
    el('p', { class: 'small', text: '資產＝坪數 × 每坪開價，沒填開價的用成本加 3 成，不是估價報告。房屋、車輛沒算。' + (F.noCost ? '帳面成本偏低：' + F.noCost + ' 個專案在 Access 沒有任何成本。' : '') + '帳面成本只算 Access 有記的，沒有用估計值。' }));
}
function loanRate(l) { return l.rate === '' ? '待補' : [(l.rate * 100).toFixed(2) + '%', el('br'), el('span', { class: 'small', text: /^估算/.test(l.rateFrom) ? '估算' : '有依據' })]; }
function loanDue(l) { return l.due ? l.due.replace(/-/g, '/') : el('span', { class: 'tag red', text: '待補' }); }
function showLoans(F) {
  main.append(el('div', { class: 'stats' }, stat('借款筆數', String(F.mine.length)), stat('借款餘額', money(sumOf(F.mine, function (l) { return l.left; }))), stat('每月利息（部分為估算）', money(sumOf(F.mine, function (l) { return rnd(l.month); })))));
  var box = el('div', {});
  F.people.forEach(function (w) {
    var some = F.mine.filter(function (l) { return l.owner === w.id; });
    if (some.length) box.append(fold(w.name, some.length + ' 筆，' + money(w.debt), function () {
      return [list('loan' + w.id, ['機構', '>餘額', '>利率', '>月息', '到期日'], some, function (l) {
        return [link(org(l.org), function () { go({ name: 'loan', id: l.id }); }), money(l.left), loanRate(l), money(l.month), loanDue(l)];
      }), el('p', { class: 'small', text: '點機構看原借金額、擔保和還款明細。' })];
    }));
  });
  if (F.others.length) box.append(fold('沒算進來的', F.others.length + ' 筆', function () {
    return table(['機構', '>餘額', '說明'], F.others.map(function (l) { return [link(org(l.org), function () { go({ name: 'loan', id: l.id }); }), money(l.left), l.owner === '' ? '別人負擔' : ownerName(l)]; }));
  }));
  main.append(box);
}
function showLoan(id) {
  var F = finance(), l = F.loans.filter(function (x) { return x.id === id; })[0];
  if (!l) { go({ name: 'finance', tab: 'loan' }); return; }
  var now = new Date(), today = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2), paid = l.plan.filter(function (p) { return p.date <= today; });
  main.append(link('回借款', function () { go({ name: 'finance', tab: 'loan' }); }), el('h1', { text: org(l.org) + ' ' + wan(l.first), style: 'margin-bottom:4px' }), el('p', { class: 'sub', text: [l.owner === '' ? '別人負擔，不算我方' : ownerName(l), l.type, l.use].filter(Boolean).join('，') }),
    el('div', { class: 'stats' }, stat('餘額（' + l.ym + '）', money(l.left)), paid.length ? stat('照還款明細到今天', money(paid[paid.length - 1].left)) : '', stat('利率', l.rate === '' ? '待補' : (l.rate * 100).toFixed(2) + '%'), stat('到期日', l.due ? l.due.replace(/-/g, '/') : '待補')));
  var next = l.plan.filter(function (p) { return p.date > today; });
  main.append(el('div', {},
    fold('金額和利率', '原借 ' + money(l.first), function () { return [table(['項目', '內容'], [['原借金額', money(l.first)], ['每月利息', money(l.month)], ['利率來源', l.rateFrom || '沒有記錄']])]; }),
    fold('擔保', l.setting ? '設定 ' + money(l.setting.amount) : '沒有', function () {
      return el('p', {}, l.setting ? [l.setting.bank + ' 設定 ' + money(l.setting.amount) + '：', l.setting.assets.slice().sort(byPlace).map(function (a, i) { return [i ? '、' : '', link(a.title, function () { go({ name: 'asset', id: a.id }); })]; })] : 'Access 沒有對應的抵押設定。');
    }),
    fold('還款明細', l.plan.length ? '共 ' + l.plan.length + ' 期，剩 ' + next.length + ' 期' : '沒有', function () {
      function row(p) { return [String(p.no), p.date.replace(/-/g, '/'), money(p.pay), money(p.principal), money(p.interest), money(p.left)]; }
      var heads = ['>期別', '還款日', '>應繳', '>本金', '>利息', '>繳後餘額'];
      if (!l.plan.length) return el('p', { text: 'Access 沒有這筆借款的還款明細。' });
      return [next.length ? list('next', heads, next, row) : el('p', { text: '都到期了。' }), paid.length ? fold('已到期的', paid.length + ' 期', function () { return list('paid', heads, paid.slice().reverse(), row); }, { free: true }) : ''];
    }),
    l.note ? fold('備註', '', function () { return el('p', { text: l.note }); }) : ''));
}
function showCash(F) {
  var rows = cashflow(F, new Date()), names = DB.fixed.missing.map(function (m) { return m[0]; });
  function minus(n) { return n ? '-' + money(n) : '0'; }
  function bankP(n) { return n ? minus(n) : '缺'; }
  function col(k) { return sumOf(rows, function (r) { return r[k]; }); }
  main.append(el('p', { class: 'warn', text: '還缺銀行每月還本金額' + names.map(function (n) { return '、' + n; }).join('') + '，所以實際支出會比這裡多。' }),
    el('div', { class: 'stats' }, stat('下個月（' + rows[0].ym.replace('-', '/') + '）', money(rows[0].net)), stat('12 個月合計', money(col('net')))),
    el('div', {},
      fold('每個月的淨現金流', '12 個月', function () { return list('net', ['月份', '>淨現金流（未含缺項）', '大筆支出'], rows, function (r) { return [r.ym.replace('-', '/'), money(r.net), r.notes.join('；')]; }, 6); }),
      fold('收入和支出細項', '收租、利息、本金', function () {
        return table(['月份', '>收租', '>租賃利息', '>租賃本金', '>銀行利息（推算）', '>銀行本金'].concat(names.map(function (n) { return '>' + n; }), ['>淨現金流（未含缺項）', '大筆支出']), rows.map(function (r) {
          return [r.ym.replace('-', '/'), money(r.rent), minus(r.interest), minus(r.principal), minus(r.bank), bankP(r.bankPrincipal)].concat(r.missing.map(function (m) { return m ? '缺' : ''; }), [el('b', { text: money(r.net) }), r.notes.join('；')]);
        }), [['合計', money(col('rent')), minus(col('interest')), minus(col('principal')), minus(col('bank')), bankP(col('bankPrincipal'))].concat(names.map(function () { return '缺'; }), [money(col('net')), ''])]);
      })),
    el('p', { class: 'small', text: '收租只有：' + DB.fixed.rent.map(function (r) { return r[0] + '每月 ' + money(r[1]); }).join('、') + '。這是 Access 寫死的數字，沒有資料表。固定看下個月起 12 個月。' }));
}
/* 專案頁裡和錢有關的三塊 */
function projectMoney(p) {
  var F = finance(), day = function (d) { return d ? d.replace(/-/g, '/') : ''; };
  var deals = DB.T['取得合約'].filter(function (c) { return c.project === p.id; }), fees = DB.T['費用'].filter(function (f) { return f.project === p.id; });
  var sets = DB.T['抵押設定'].filter(function (s) { return !s.end && s.assets.some(function (a) { return p.assets.indexOf(a) >= 0; }); });
  function both(a, b) { return a === '' && b === '' ? '' : money((Number(a) || 0) + (Number(b) || 0)); }
  var paid = sumOf(deals, function (c) { return c.total; }), spent = sumOf(fees, function (f) { return f.amount; });
  return [
    fold('取得合約', deals.length ? deals.length + ' 份' + (paid ? '，' + money(paid) : '') : '沒有', function () {
      return deals.length ? pagedTable('deal', ['合約', '簽約日', '>合約總價', '>代書＋仲介費', '>稅金'], deals, function (c) { return [c.no, day(c.signed), Number(c.total) ? money(c.total) : '未填', both(c.scribe, c.agent), both(c.deedTax, c.gainTax)]; }) : el('p', { text: '沒有合約資料。' });
    }),
    fold('抵押和借款', sets.length ? sets.length + ' 筆設定' : '沒有', function () {
      return sets.length ? pagedTable('set', ['權利人', '>設定金額', '設定日', '>借款餘額', '擔保'], sets, function (s) {
        return [s.bank + (/抵押/.test(s.type) ? '' : '（' + s.type + '）'), money(s.amount), day(s.date), s.loans.length ? s.loans.map(function (l, i) { return [i ? el('br') : '', link(money(l.left), function () { go({ name: 'loan', id: l.id }); }), l.mine ? '' : el('span', { class: 'small', text: '（別人負擔）' })]; }) : '沒有對應的借款', lots(s.assets, 3)];
      }) : el('p', { text: '沒有抵押設定。' });
    }),
    fold('費用', fees.length ? fees.length + ' 筆，' + money(spent) : '沒有', function () {
      return fees.length ? pagedTable('fee', ['項目', '>金額', '類別', '備註'], fees, function (f) { return [f.vendor || f.kind, money(f.amount), f.kind, f.note]; }) : el('p', { text: 'Access 沒有這個專案的費用資料。' });
    })];
}

/* 財務後台 10 分鐘沒動就清掉畫面、登出。電腦睡著再醒來也算。正在更新資料、照片還沒傳完時不登出。 */
var IDLE = 10 * 60000;
function leaveWhenIdle() {
  var last = Date.now();
  function check() { if (!busy && !SHOTS.length && Date.now() - last > IDLE) { main.textContent = ''; document.querySelectorAll('dialog, .gate').forEach(function (d) { d.remove(); }); HOST.leave(); return true; } }
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'].forEach(function (n) { window.addEventListener(n, function () { if (!check()) last = Date.now(); }, { passive: true, capture: true }); });
  document.addEventListener('visibilitychange', check); window.addEventListener('focus', check);
  setInterval(check, 15000);
}

/* ---------- 對外分享 ---------- */
var SHARE_KINDS = [['含開價', '仲介：照報表，含開價和總價'], ['不含開價', '仲介：照報表，不含開價和總價'], ['含開價和抵押', '仲介：含開價，再加抵押設定'], ['銀行', '銀行：面積、公告現值、抵押，不含開價']];
/* p 是專案；沒給就列出所有專案的分享。 */
function shareBox(p, loaded) {
  var box = el('section', { class: 'share' }), rowsBox = el('div', {}, el('p', { role: 'status', text: '讀取中…' })), msg = el('div', { role: 'status' });
  function url(code) { return new URL((FIN ? '../' : '') + 'share.html#' + code, location.href).href; }
  function say(text, cls) { msg.textContent = ''; msg.append(el('p', { class: cls || null, text: text })); }
  async function copy(code) {
    try { await navigator.clipboard.writeText(url(code)); say('網址已複製，可以貼給對方。', 'good'); }
    catch (e) { msg.textContent = ''; var i = el('input', { type: 'text', readonly: true, 'aria-label': '分享網址', style: 'width:100%;min-height:44px' }); i.value = url(code); msg.append(el('p', { text: '請自己複製這個網址：' }), i); i.select(); }
  }
  async function run(button, job) { if (button.disabled) return; button.disabled = true; try { await job(); } catch (e) { say(reason(e), 'warn'); } button.disabled = false; }
  async function load() { var rows = await server('listShares', p ? p.id : ''); draw(rows); if (loaded) loaded(rows); }
  function card(r) {
    var j = DB.project[r.project], live = r.state === '分享中', tags = [];
    if (!live) tags.push(['gray', r.state]); else if (soon(r)) tags.push(['red', '快到期']);
    if (live && !r.opens.length) tags.push(['blue', '沒開過']); else if (r.opens.length) tags.push(['green', '開過 ' + r.opens.length + ' 次']);
    return fold(r.name, [p || !j ? '' : j.title + '　', tags.map(function (t) { return [el('span', { class: 'tag ' + t[0], text: t[1] }), ' ']; })], function () {
      var until = el('input', { type: 'date', 'aria-label': '新的到期日' }), peek = el('div', {});
      until.value = r.until;
      var longer = el('button', { type: 'button', class: 'go', text: '改到期日' }), stop = link('停用', function () { run(stop, async function () { await server('stopShare', r.code); await load(); say(r.name + ' 的網址已停用。', 'good'); }); });
      var look = link('看對方看到的', function () { run(look, async function () { var v = await server('previewShare', { project: r.project, name: r.name, kind: r.kind, until: r.until }), page = el('div', { class: 'peek' }); shareShow(page, v); peek.textContent = ''; peek.append(page); }); });
      longer.addEventListener('click', function () { run(longer, async function () { await server('extendShare', r.code, until.value); await load(); say(r.name + ' 的到期日改好了。', 'good'); }); });
      return [table(['項目', '內容'], [['專案', j ? link(j.title, function () { go({ name: 'project', id: j.id }); }) : ''], ['版本', r.kind], ['給的日期', slash(r.made)], ['到期日', slash(r.until)],
        ['第一次開啟', slash(r.opens[r.opens.length - 1] || '') || '沒開過'], ['最近一次開啟', slash(r.opens[0] || '') || '沒開過']].concat(r.late ? [['停用或到期後還來開', r.late + ' 次']] : [])),
        r.opens.length > 1 ? fold('每次開啟的時間', r.opens.length + ' 次', function () { return list('opens' + r.code, ['時間'], r.opens, function (t) { return [slash(t)]; }); }, { free: true }) : '',
        r.state !== '已停用' ? el('div', { class: 'form', style: 'align-items:flex-end' }, el('label', {}, '新的到期日', until), longer, el('div', { class: 'actions' }, live ? [link('複製網址', function () { copy(r.code); }), look] : '', stop)) : '', peek];
    }, { free: true });
  }
  function draw(rows) {
    rowsBox.textContent = '';
    var on = rows.filter(function (r) { return r.state === '分享中'; }), off = rows.filter(function (r) { return r.state !== '分享中'; });
    rowsBox.append(on.length ? pages(on.length, 5, 'share', function (n) { return on.slice(0, n).map(card); }) : el('p', { text: '目前沒有開放中的網址。' }));
    if (off.length) rowsBox.append(fold('已停用或到期', off.length + ' 個', function () { return pages(off.length, 5, 'shareoff', function (n) { return off.slice(0, n).map(card); }); }, { free: true }));
  }
  if (typeof sendsFold === 'function') box.append(p ? el('h2', { text: '會跟著變的網址' }) : '', el('p', { class: 'small', text: '之後改開價、改資料，對方看到的也會跟著變。要給固定的內容，用專案的「分享 PDF」。' }));
  if (p) box.append(el('p', { class: 'small', text: '拿到網址的人不用登入就能看這個專案的土地資料，看不到完整姓名、成本、借款餘額和其他專案。停用或到期後就打不開。' }));
  box.append(rowsBox);
  if (p) box.append(shareForm(p, run, async function () { await load(); say('網址做好了。點開「給誰」那一列，按「複製網址」貼給對方。', 'good'); }));
  box.append(msg);
  load().catch(function (e) { rowsBox.textContent = ''; rowsBox.append(el('p', { class: 'warn', text: reason(e) })); });
  return box;
}
function slash(t) { return String(t).replace(/-/g, '/'); }
/* 7 天內到期 */
function soon(r) { return new Date(r.until + 'T23:59:59') - new Date() < 7 * 864e5; }
function showShares() {
  var stats = el('div', { class: 'stats' });
  if (typeof sendsFold === 'function') main.append(el('h1', { text: '對外分享' }), sendsFold(null), el('h2', { style: 'margin-top:28px', text: '會跟著變的網址' })); else main.append(el('h1', { text: '對外分享' }));
  main.append(stats, shareBox(null, function (rows) {
    var on = rows.filter(function (r) { return r.state === '分享中'; });
    stats.textContent = '';
    stats.append(stat('開放中', on.length + ' 個'), stat('沒開過', on.filter(function (r) { return !r.opens.length; }).length + ' 個'), stat('7 天內到期', on.filter(soon).length + ' 個'));
  }), el('p', { class: 'small', text: '要給新的人，到專案頁最下面「對外分享」產生。網址不用登入，紀錄只代表那個網址被打開，不能確定是本人。一分鐘內重複打開算一次；你自己登入過後台的瀏覽器打開不計次。' }),
    el('div', { style: 'margin-top:28px' }, fold('後台登入紀錄', '', function () {
      var out = el('div', {}, el('p', { role: 'status', text: '讀取中…' }));
      server('listLogins').then(function (rows) {
        out.textContent = '';
        out.append(rows.length ? list('login', ['時間', '誰', '結果'], rows, function (r) { return [slash(r.at), r.who, r.ok ? '登入' : el('span', { class: 'tag red', text: '不在名單，被擋' })]; }) : el('p', { text: '還沒有紀錄。' }));
      }).catch(function (e) { out.textContent = ''; out.append(el('p', { class: 'warn', text: reason(e) })); });
      return out;
    }, { free: true })));
}
/* 先預覽，確認後才產生網址。預覽後改了任何一格，就要重新預覽。 */
function shareForm(p, run, done) {
  var d = new Date(), two = function (n) { return ('0' + n).slice(-2); }; d.setMonth(d.getMonth() + 1);
  var name = el('input', { type: 'text', maxlength: 40, placeholder: '例如：王先生' }), until = el('input', { type: 'date' }), kind = el('select', {}, el('option', { value: '', text: '請選擇' }), SHARE_KINDS.map(function (k) { return el('option', { value: k[0], text: k[1] }); }));
  var look = el('button', { type: 'button', class: 'go', text: '先看對方會看到什麼' }), out = el('div', {});
  until.value = d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  function clear() { out.textContent = ''; }
  [name, until, kind].forEach(function (x) { x.addEventListener('input', clear); });
  look.addEventListener('click', function () {
    run(look, async function () {
      var input = { project: p.id, name: name.value, kind: kind.value, until: until.value }, same = JSON.stringify(input);
      clear();
      var v = await server('previewShare', input);
      if (JSON.stringify({ project: p.id, name: name.value, kind: kind.value, until: until.value }) !== same) return;
      var page = el('div', { class: 'peek' }), ok = el('button', { type: 'button', class: 'go', text: '確認，產生網址' });
      shareShow(page, v);
      ok.addEventListener('click', function () { run(ok, async function () { await server('addShare', input); clear(); name.value = ''; await done(); }); });
      out.append(el('p', {}, '還沒產生網址。下面框裡就是「', el('b', { text: input.name.trim() }), '」會看到的全部內容：'), page, el('div', { class: 'actions' }, ok, link('取消', clear)));
    });
  });
  return el('div', {}, el('div', { class: 'form', style: 'align-items:flex-end' }, el('label', { class: 'grow' }, '給誰', name), el('label', {}, '版本', kind), el('label', {}, '到期日', until), look), out);
}
/* 分享的畫面。分享頁和後台的預覽用同一份，預覽看到的就是對方看到的。 */
var shareShow = (function () {
function el(tag, attrs) {
  var e = document.createElement(tag);
  Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') e.textContent = attrs.text; else if (attrs[k]) e.setAttribute(k, attrs[k]); });
  [].slice.call(arguments, 2).forEach(function add(c) { if (Array.isArray(c)) c.forEach(add); else if (c) e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); });
  return e;
}
function num(n, d) { return Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function day(d) { return d.replace(/-/g, '/'); }
function lot(no) { var p = no.split('-').map(Number); return p[0] * 10000 + (p[1] || 0); }
function fold(title, hint, open, body) { return el('details', { class: 'fold', open: open ? 'open' : '' }, el('summary', {}, el('b', { text: title }), el('span', { class: 'hint', text: hint })), el('div', { class: 'in' }, body)); }
/* 「某段 42」「某段 235」合成「某段 42、235」，段名只寫一次 */
function lotText(list) {
  var by = {}, order = [];
  list.forEach(function (t) { var m = /^(.*) (\d[\d-]*)$/.exec(t), k = m ? m[1] : t; if (!by[k]) { by[k] = []; order.push(k); } if (m) by[k].push(m[2]); });
  return order.map(function (k) { return by[k].length ? k + ' ' + by[k].sort(function (a, b) { return lot(a) - lot(b); }).join('、') : k; }).join('；');
}
/* 先列 10 筆，按了才列全部 */
function rowsOf(items, make) {
  var body = el('tbody', {}, items.slice(0, 10).map(make)), more = null;
  if (items.length > 10) {
    more = el('button', { type: 'button', class: 'link', text: '全部列出（共 ' + items.length + ' 筆）' });
    more.addEventListener('click', function () { items.slice(10).forEach(function (r) { body.append(make(r)); }); more.remove(); });
  }
  return [body, more];
}
function show(main, v) {
  function stat(label, value) { return el('div', {}, el('span', { text: label }), el('strong', { text: value })); }
  var rows = v.rows.sort(function (a, b) { return a.house - b.house || (a.place < b.place ? -1 : a.place > b.place ? 1 : 0) || lot(a.no) - lot(b.no); });
  var bank = rows.some(function (r) { return r.owners; });
  function heads(names) { return el('thead', {}, el('tr', {}, names.map(function (h) { return el('th', { scope: 'col', class: h.charAt(0) === '>' ? 'n' : '', text: h.replace('>', '') }); }))); }
  function td(text, n) { return el('td', { class: n ? 'n' : '', text: text }); }
  var lands = rowsOf(rows, function (r) {
    var kind = r.house ? '房屋' : '土地';
    if (bank) return el('tr', {}, td(r.place), td(r.no || kind), td([r.zone, r.use].filter(Boolean).join('，')), td(r.area === '' ? '' : num(r.area, 2), 1), el('td', {}, r.owners.map(function (o) { return el('div', { text: o }); })), td(num(r.held, 2), 1),
      r.unit ? el('td', { class: 'n' }, num(r.unit, 0), el('br'), el('span', { class: 'small', text: r.ym })) : td(r.house ? '' : '沒有謄本資料', 1));
    return el('tr', {}, td(kind), td(r.place), td(r.no), td(r.zone), td(r.use), td(r.share >= 0.9995 ? '100%' : num(r.share * 100, 1) + '%', 1), td(num(r.held, 2), 1));
  });
  main.textContent = '';
  main.append(el('h1', { text: '土地資料', style: 'margin-bottom:4px' }), el('p', { class: 'sub', text: '資料日期 ' + day(v.date) }),
    el('div', { class: 'stats' }, stat('區域', v.town), stat('地段', v.section), bank ? '' : stat('待售坪數（坪）', num(v.land, 2)), v.ask ? stat('每坪開價（元/坪）', num(v.ask, 0)) : ''),
    el('div', { class: 'stats' }, stat('土地面積（坪）', num(v.land, 2)), stat('房屋面積（坪）', v.house ? num(v.house, 2) : '無'), v.total ? stat('總價（元）', num(v.total, 0)) : ''),
    v.house && !bank ? el('p', { class: 'small', text: '房屋面積只做記錄，不計入待售坪數。' }) : '',
    fold('每筆土地和房屋', rows.length + ' 筆', true, [el('div', { class: 'box' }, el('table', {}, heads(bank ? ['地段／地址', '地號', '使用分區', '>總面積 ㎡', '所有權人、持分', '>持有坪數', '>公告現值／㎡'] : ['類別', '地段／地址', '地號', '使用分區', '使用地類別', '>持份', '>坪數']), lands[0])), lands[1]]),
    !v.rights ? '' : fold('抵押設定（尚未塗銷、尚未解除）', v.rights.length ? v.rights.length + ' 筆' : '無設定', false, !v.rights.length ? el('p', { text: '無設定' }) :
      el('div', { class: 'box' }, el('table', {}, heads(['權利人／擔保標的', '權利種類', '>設定金額', '設定日期', '收件字號']),
        el('tbody', {}, v.rights.map(function (r) { return el('tr', {}, el('td', {}, r.holder, el('br'), el('span', { class: 'small', text: lotText(r.lots) })), el('td', { text: r.type }), el('td', { class: 'n', text: num(r.amount, 0) }), el('td', { text: day(r.date) }), el('td', { text: r.receipt })); }))))),
    bank ? el('p', { class: 'small', text: '抵押設定依設定日期排列，順位以謄本為準。公告現值取自謄本，下面是公告年月。' }) : '',
    el('p', { class: 'small', text: '僅供參考，實際以地政機關最新謄本為準。這個網址到 ' + day(v.until) + ' 為止，每次開啟會留下時間紀錄。' }));
}
show.lots = lotText;
return show;
})();


/* ---------- 待辦和人脈（只有主人看得到，後端也會擋） ---------- */
var TODO_COLS = ['id', 'name', 'projects', 'group', 'parent', 'state', 'plan', 'due', 'done', 'rank', 'effort', 'kind', 'now', 'story', 'block', 'stamp', 'notion', 'visit', 'warn'];   // warn 不在試算表，是剛存完時日曆的問題
var CALENDAR_ON = true;   // 後台還沒有日曆授權時，build.py 加 nocal 會改成 false
var TODO_OPEN = ['進行中', '未開始', '暫緩'];
function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function later(days) { var d = new Date(); d.setDate(d.getDate() + days); return iso(d); }
/* 平日放假的日子（月日），照人事行政總處「政府行政機關辦公日曆表」，含補假。每年公告後加一行。核對：週末天數＋這裡的天數＝公告的全年放假日數（2027 是 104＋17＝121）。 */
var DAYS_OFF = {
  2027: '01-01 02-04 02-05 02-08 02-09 02-10 03-01 04-05 04-06 04-30 06-09 09-15 09-28 10-11 10-25 12-24 12-31'
};
function dayOf(day) { var p = day.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
function weekName(day) { return '日一二三四五六'.charAt(dayOf(day).getDay()); }
function plusDays(day, n) { var d = dayOf(day); d.setDate(d.getDate() + n); return iso(d); }
/* 遇到週末或放假就往後推到上班日 */
function workday(day) {
  while (/[六日]/.test(weekName(day)) || (DAYS_OFF[day.slice(0, 4)] || '').split(' ').indexOf(day.slice(5)) >= 0) day = plusDays(day, 1);
  return day;
}
/* 下個工作日、下週一、一週後：[日期, 名稱, 按鈕上的字]。同一天只留一個，留「下週一」。下週一放假就是下週第一個上班日，例如「下週二」；整週放假就不列。 */
function workdays(today) {
  var first = workday(plusDays(today, 1)), monday = plusDays(today, (8 - dayOf(today).getDay()) % 7 || 7), next = workday(monday), week = workday(plusDays(today, 7)), list = [];
  if (next > plusDays(monday, 6)) next = '';
  if (first !== next) list.push(workLabel(first, '下個工作日'));
  if (next) list.push([next, '下週' + weekName(next), '下週' + weekName(next) + ' ' + shortDay(next)]);
  if (week !== first && week !== next) list.push(workLabel(week, '一週後'));
  return list;
}
function shortDay(day) { var p = day.split('-').map(Number); return p[1] + '/' + p[2]; }
function workLabel(day, name) { return [day, name, name + ' ' + shortDay(day) + '（' + weekName(day) + '）']; }
function readTodo(row) {
  var t = {}; TODO_COLS.forEach(function (c, i) { t[c] = row[i] || ''; });
  t.pids = t.projects.split('、').filter(Boolean).map(Number);
  t.open = TODO_OPEN.indexOf(t.state) >= 0;
  t.date = (t.plan || t.due).slice(0, 10);   // 排定日期優先，沒排才看截止日期
  t.go = t.open && t.visit && daysTo(t.visit.slice(0, 10)) >= 0;   // 還沒到的到場時間，比排定日期早就照它排
  if (t.visit && (!t.date || t.go && t.visit.slice(0, 10) < t.date)) t.date = t.visit.slice(0, 10);
  t.own = t.date;   // 自己的日期；底下還有沒做完的，linkTodos 會改成照底下的
  var m = /^\[(等待|確認|瑕疵)\]\s*/.exec(t.name);
  t.mark = m ? m[1] : ''; t.title = m ? t.name.slice(m[0].length) : t.name;
  return t;
}
function linkTodos(db) {
  var by = {}; db.todos.forEach(function (t) { by[t.id] = t; t.kids = []; });
  db.todos.forEach(function (t) { t.up = by[t.parent.split('、')[0]] || null; if (t.up) t.up.kids.push(t); t.before = t.block.split('、').map(function (k) { return by[k]; }).filter(function (x) { return x && x !== t; }); t.wait = t.before.filter(function (x) { return x.open; }); });
  // 底下有人在等它的母項目，本身就是一步
  db.todos.forEach(function (t) { t.step = t.kids.some(function (k) { return k.before.indexOf(t) >= 0; }); });
  // 底下還有沒做完的母項目（自己不是一步）：自己的日期不算，照底下最早的。只有要親自到的那天還算
  db.todos.forEach(function (t) { t.head = t.open && !t.step && t.kids.some(function (k) { return k.open; }); t.date = !t.head ? t.own : t.go ? t.visit.slice(0, 10) : ''; });
  var jobs = [];
  db.todos.forEach(function (t) {
    var root = t, seen = {};
    while (root.up && (root.up.open || root.up.step) && !seen[root.id]) { seen[root.id] = true; root = root.up; }
    if (!root.members) { root.members = []; jobs.push(root); }
    root.members.push(t); t.root = root;
  });
  db.jobs = jobs.map(makeJob);
}
/* 一件事：母項目加上底下全部步驟。沒有步驟的就是單獨一筆。cur 是輪到的裡面日期最早的那一筆，整件事照它的日期排；same 是同一天的有幾筆。 */
function makeJob(root) {
  var all = root.members, j = { id: root.id, root: root, all: all, open: all.some(function (t) { return t.open; }), title: root.title };
  root.members = null;
  var rest = all.filter(function (t) { return t !== root || t.step && all.length > 1; }).sort(byDate), done = rest.filter(function (t) { return !t.open; }).sort(byDone).reverse(), put = done.slice();
  j.steps = all.length > 1 ? rest : []; rest = rest.filter(function (t) { return t.open; });
  while (rest.length) {
    var next = rest.filter(function (t) { return !t.wait.some(function (w) { return rest.indexOf(w) >= 0; }); })[0] || rest[0];
    rest.splice(rest.indexOf(next), 1); put.push(next);
  }
  if (j.steps.length) j.steps = put;
  j.chain = j.steps.some(function (t) { return t.open && t.before.some(function (w) { return put.indexOf(w) >= 0; }); });
  j.total = 0;
  j.steps.forEach(function (t) { t.no = j.chain && (t.open || t.before.length || put.some(function (x) { return x.before.indexOf(t) >= 0; })) ? ++j.total : 0; });
  var ready = put.filter(function (t) { return t.open && !t.wait.length && t !== root && (!t.head || t.date); });
  if (root.open && !root.wait.length && (root.date || !root.head && (root.step || !ready.length))) ready.push(root);
  j.cur = ready.sort(byDate)[0] || null; j.date = j.cur ? j.cur.date : ''; j.same = ready.filter(function (t) { return t.date === j.date; }).length;
  if (ASK && ASK.job === j.id) j.date = ASK.date;
  j.due = j.open && !!j.date && daysTo(j.date) <= 0;
  all.forEach(function (t) { t.job = j; });
  return j;
}
/* 剛做完一步，正在問下一步哪天做：{ job, next: 還沒問的, close: 要不要問整件一起完成, date: 原本排在哪 }。換畫面就不問了。 */
var ASK = null;
function daysTo(date) { var a = date.split('-').map(Number), n = new Date(); return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5); }
function shortDate(d) { var p = d.split('-').map(Number); return (p[0] === new Date().getFullYear() ? '' : p[0] + '/') + p[1] + '/' + p[2]; }
function when(t) {
  if (!t.open) return t.state === '封存' ? '封存' : t.done ? shortDate(t.done) + ' 完成' : '完成';
  if (!t.date) return '沒排日期';
  if (t.go && t.visit.slice(0, 10) === t.date) return visitText(t.visit) + ' 要到';
  var n = daysTo(t.date);
  var time = /^.{10} (\d\d:\d\d)$/.exec(t.plan);
  return n < 0 ? '晚 ' + -n + ' 天' : (n === 0 ? '今天' : n === 1 ? '明天' : shortDate(t.date)) + (time ? ' ' + time[1] : '');
}
function visitText(v) { var n = daysTo(v.slice(0, 10)); return (n === 0 ? '今天' : n === 1 ? '明天' : shortDate(v.slice(0, 10))) + v.slice(10); }
var RANK = { '很重要': 0, '重要': 1, '一般': 2, '': 3, '緩': 4 };
function byDate(a, b) { return (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : byRank(a, b); }
function byRank(a, b) { return RANK[a.rank] - RANK[b.rank] || (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0); }
function byDone(a, b) { var x = a.done || a.stamp, y = b.done || b.stamp; return x < y ? 1 : x > y ? -1 : 0; }

/* 存完在畫面下方說一聲；完成的那筆可以馬上復原。 */
var toastBox = null, toastTimer = null;
function toast(text, undo) {
  if (toastBox) toastBox.remove();
  clearTimeout(toastTimer);
  toastBox = el('div', { class: 'toast', role: 'status' }, el('span', { text: text }), undo ? el('button', { type: 'button', text: '復原', on: { click: undo } }) : '');
  document.body.append(toastBox);
  var mine = toastBox; toastTimer = setTimeout(function () { mine.remove(); }, 15000);
}
/* 送出一次修改。成功後換掉那一筆、重畫，選的分類、頁數和捲動位置都留著。 */
async function sendTodo(button, warn, job, text, undo, contact, after) {
  if (busy) return;
  busy = true; if (button) button.disabled = true;
  if (warn) warn.textContent = '';
  try {
    var out = await job(), many = !Array.isArray(out), t = many ? putRows(out) : put(contact ? DB.contacts : DB.todos, (contact ? readContact : readTodo)(out));
    linkTodos(DB); if (after) text = after(t) || text; busy = false;
    view.scroll = window.scrollY; draw();
    toast(t.warn ? '待辦存好了。' + t.warn : text, undo && (!many || out.undo) ? function () { undo(t, out.undo); } : null);
  } catch (e) {
    busy = false; if (button) button.disabled = false;
    if (warn) warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); else toast('沒有存成功：' + reason(e));
  }
}
/* 換掉一筆，沒有就加上。 */
function put(all, x) { var i = all.findIndex(function (y) { return y.id === x.id; }); if (i < 0) all.push(x); else all[i] = x; return x; }
/* 一次改了好幾筆的（記錄、復原）。回傳主要的那筆待辦。 */
function putRows(out) {
  if (out.gone) DB.todos = DB.todos.filter(function (x) { return x.id !== out.gone; });
  out.people.forEach(function (r) { put(DB.contacts, readContact(r)); });
  return out.todos.map(function (r) { return put(DB.todos, readTodo(r)); })[0];
}
function finish(t, button, warn) {
  var was = t.state;
  sendTodo(button, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'done' }); }, '完成了：' + t.title, function (now) {
    sendTodo(null, null, function () { return server('saveTodo', now.id, now.stamp, { act: 'reopen', state: was }); }, '改回未完成：' + t.title, null, false, function () { setAsk(null); });
  }, false, askAfter(t));
}
function followers(t) { return DB.todos.filter(function (x) { return x.open && x.wait.length === 1 && x.wait[0] === t; }); }
/* 完成以後要接著問什麼：輪到的下一步哪天做，或整件要不要一起完成。set 是已經排好日期、不用再問的那一步。 */
function askAfter(t, set) {
  var old = t.job, next = followers(t).map(function (x) { return x.id; }).filter(function (id) { return id !== set; });
  return function (now) {
    var j = now.job, open = DB.todos.filter(function (x) { return next.indexOf(x.id) >= 0; }), mine = open.filter(function (x) { return x.job === j; }), other = open.filter(function (x) { return x.job !== j; });
    var over = j.open && now !== j.root && j.steps.length && !j.steps.some(function (x) { return x.open; }) && !j.root.wait.length;
    setAsk(mine.length ? { job: j.id, next: mine.map(function (x) { return x.id; }), date: old.date } : over ? { job: j.id, next: [], close: true, date: old.date } : null);
    return other.length ? '完成了：' + t.title + '。接著輪到：' + other.map(function (x) { return x.title; }).join('、') : '';
  };
}
function undoRecord(t) {
  return function (now, key) { sendTodo(null, null, function () { return server('undoRecord', key); }, '復原了：' + t.title, null, false, function () { setAsk(null); }); };
}
function setAsk(ask) { ASK = ask; linkTodos(DB); }
/* 改天：選一天。原本的日期帶時間或是一段期間的，不能照原樣復原，就不給復原。 */
function offForm(t, warn, close, person) {
  var pick = nextDate(7), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  save.addEventListener('click', function () {
    var to = pick.value(), bad = !to ? '請選日期。' : to < later(0) ? '日期要選今天或以後。' : '';
    if (bad) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: bad })); return; }
    putOff(t, to, save, warn, person);
  });
  return el('div', { class: 'todoform' }, el('div', { class: 'lab', text: '改到哪天' }), pick.node, el('div', { class: 'actions', style: 'margin-top:12px' }, save, link('取消', close)));
}
function putOff(t, to, button, warn, person) {
  var was = t.plan;
  // 人和事同一張卡：兩個都往後，不然人還在，卡片不會離開今天
  if (person) return sendTodo(button, warn, function () { return server('recordTodo', t.id, t.stamp, { then: 'later', date: to, people: [[person.id, contactStamp(person)]] }); }, '改到 ' + shortDate(to) + '：' + t.title, undoRecord(t));
  sendTodo(button, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'plan', date: to }); }, '改到 ' + shortDate(to) + '：' + t.title, /^(\d{4}-\d\d-\d\d)?$/.test(was) ? function (now) {
    sendTodo(null, null, function () { return server('saveTodo', now.id, now.stamp, { act: 'plan', date: was }); }, '改回原本的日期：' + t.title);
  } : null);
}
function words(text) {
  return el('div', { class: 'story' }, text.split(/(https?:\/\/[^\s）)」]+)/).map(function (s) { return /^https?:\/\//.test(s) ? el('a', { href: s, target: '_blank', rel: 'noopener noreferrer', text: s }) : s; }));
}
var MARKS = { '等待': 'blue', '確認': 'purple', '瑕疵': 'red' };
/* 做完的只換顯示，名稱裡的標籤不動，改回未完成時原本的標籤就回來 */
function markTag(t) { var done = t.state === '完成'; return t.mark ? el('span', { class: 'tag ' + (done ? 'green' : MARKS[t.mark]), text: done ? '完成' : t.mark }) : ''; }
function short(text, n) { text = text.split('\n')[0]; return text.length > n ? text.slice(0, n) + '…' : text; }
/* 一張卡：點標題打開，一次開一張。記住開著哪一張，存完重畫時還在。 */
function card(key, head, sub, body, opt) {
  var mem = seen(), inner = el('div', { class: 'in' }), built = false, open = mem.card ? mem.card === key : !!opt.first;
  function fill() { if (!built) { built = true; inner.append.apply(inner, [].concat(body()).filter(Boolean)); } }
  var d = el('details', { class: 'fold taskcard' + (opt.done ? ' over' : ''), open: open }, el('summary', {}, el('div', { class: 'cardhead' }, el('div', {}, head), el('div', { class: 'small' }, sub)), opt.tag ? el('div', { class: 'cardtag' }, opt.tag) : ''), inner);
  if (open) fill();
  d.addEventListener('toggle', function () {
    if (!d.isConnected || !d.open) return;
    fill(); mem.card = key;
    [].forEach.call(d.parentNode.children, function (x) { if (x !== d && x.tagName === 'DETAILS') x.open = false; });
  });
  return d;
}
function cards(key, items, make) {
  var mem = seen(), here = items.some(function (x) { return x.id === mem.card; });
  if (!here) mem.card = '';
  return paged(items, key, make, 'cards2');
}
function dateText(t) { return el('span', { class: t.open && t.date && daysTo(t.date) < 0 ? 'late' : null, text: when(t) }); }
/* 整件事的日期是哪一項的，寫在前面，例如「一銀 晚 16 天」。有編號的步驟已經寫第幾步。底下都做完了就不再說晚幾天。 */
function jobDate(j) {
  var t = j.cur, late = t.date && daysTo(t.date) < 0;
  if (late && t === j.root && !t.step && j.steps.length && !t.head) return '';
  if (t === j.root || !t.date || j.chain && t.no) return dateText(t);
  return el('span', { class: late ? 'late' : null, text: short(t.title, 14) + (j.same > 1 ? '等 ' + j.same + ' 項' : '') + ' ' + when(t) });
}
/* 一件事一張卡。opt.inside：已經在這個專案裡，不用再寫專案名稱。person：同一件事要聯絡的人。 */
function jobCard(j, opt, person) {
  var t = j.cur, at = t && t.no, left = j.steps.filter(function (x) { return x.open; }).length;
  var sub = [opt.inside ? '' : j.root.group, person ? '聯絡 ' + person.name : '', j.steps.length ? j.chain && at ? '做到第 ' + at + ' 步，共 ' + j.total + ' 步' : left ? '還有 ' + left + ' 項' : '底下都做完了' : '',
    ASK && ASK.job === j.id ? '' : t ? jobDate(j) : '還在等：' + short(waitNames(j), 24), !j.steps.length && t && t.now ? short(t.now, 24) : ''].filter(Boolean);
  var mine = person && t ? Object.assign({}, opt, { person: person }) : opt;   // 人和事同一張卡，只留一個「記錄」
  return card(j.id, [markTag(j.root), el('b', { text: j.title })], sub.map(function (x) { return el('span', {}, x); }), function () {
    return [person ? el('div', { class: 'person' }, contactBody(person, !!t && !t.head)) : ''].concat(j.steps.length ? stepsBody(j, mine) : panel(j.root, mine));
  }, opt);
}
function waitNames(j) { var w = []; j.all.forEach(function (t) { if (t.open) t.wait.forEach(function (x) { if (w.indexOf(x.title) < 0 && x.job !== j) w.push(x.title); }); }); return w.join('、'); }
function stepsBody(j, opt) {
  var done = j.steps.filter(function (t) { return !t.open; }), open = j.steps.filter(function (t) { return t.open; }), box = [], ask = ASK && ASK.job === j.id ? ASK : null, key = 'step' + j.id, mem = seen().shown;
  if (j.root.head && j.root.plan && !ask) box.push(ownDate(j.root));
  if (j.cur === j.root && !j.root.step && !ask) box.push.apply(box, panel(j.root, opt));
  if (done.length > 1) box.push(fold('做完 ' + done.length + ' 步', '', function () { return paged(done, 'did' + j.id, function (t) { return stepRow(t, j, opt); }, 'steps'); }, { free: true }));
  else if (done.length) box.push(el('div', { class: 'steps' }, stepRow(done[0], j, opt)));
  if (ask && ask.close) box.push(askClose(j));
  if (open.length) {
    var lead = ask && ask.next.length ? open.map(function (t) { return t.id; }).indexOf(ask.next[0]) : open.indexOf(j.cur);
    if (!mem[key] || ask) mem[key] = Math.floor(Math.max(lead, 0) / PAGE) + 1;
    box.push(paged(open, key, function (t) { return ask && ask.next[0] === t.id ? askNext(t) : stepRow(t, j, opt); }, 'steps'));
  }
  if (j.cur !== j.root && j.root.open && !j.root.step) box.push(fold('這件事的明細', '', function () { return panel(j.root, opt); }, { free: true }));
  return box;
}
/* 一步。輪到的那步直接有按鈕，其他的點標題才打開。 */
function stepRow(t, j, opt) {
  var now = t === j.cur, inner = el('div', { class: 'stepbody', hidden: !now }), waits = t.wait.map(function (w) { return w.no && w.job === j ? '等第 ' + w.no + ' 步' : '等：' + w.title; });
  var name = now ? el('b', { text: t.title }) : el('button', { type: 'button', class: 'stepname', 'aria-expanded': 'false', text: t.title, on: { click: function () {
    if (!inner.firstChild) inner.append.apply(inner, panel(t, opt, true).filter(Boolean));
    inner.hidden = !inner.hidden; name.setAttribute('aria-expanded', String(!inner.hidden));
  } } });
  if (now) inner.append.apply(inner, panel(t, opt, true).filter(Boolean));
  return el('div', { class: 'step' + (now ? ' now' : t.open ? '' : ' did') }, el('span', { class: 'no', 'aria-hidden': t.no ? null : 'true', text: t.open ? t.no || '' : '✓' }),
    el('div', { class: 'stepin' }, el('div', {}, markTag(t), name), el('p', { class: 'small' }, waits.length ? waits.join('、') : t.head && !t.date ? '照底下的' : dateText(t)), inner));
}
/* 母項目自己還排著日期：那天不會再提醒，所以要寫出來，讓他列成底下一項或清掉。 */
function ownDate(t) {
  var warn = el('div', {}), form = el('div', {}), day = t.plan.slice(0, 10), acts = el('div', { class: 'actions' });
  var add = link('列成底下一項', function () { acts.hidden = true; form.append(addUnder(t, warn, function () { form.textContent = warn.textContent = ''; acts.hidden = false; }, true)); });
  var drop = link('不用了，清掉', function () { sendTodo(drop, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'plan', date: '' }); }, '清掉了：' + t.title + ' 自己的日期'); });
  acts.append(add, drop);
  return el('div', { class: 'asknext' }, el('p', { style: 'margin-top:0', text: '這件自己還排著 ' + shortDate(day) + '。現在日期照底下的，這一天不會再提醒。' }), form, warn, acts);
}
/* 在底下加一項，不分先後。take：把母項目自己的日期和狀況帶過去，母項目的日期清掉。 */
function addUnder(t, warn, close, take) {
  var name = el('input', { type: 'text', maxlength: 90, placeholder: '例如：一銀' }), note = el('input', { type: 'text', maxlength: 500, placeholder: '可以不填' }), date = startDate(take ? t.plan.slice(0, 10) : later(0)), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  if (take) { name.value = t.title.slice(0, 90); note.value = t.now.slice(0, 500); }
  save.addEventListener('click', function () {
    sendTodo(save, warn, function () { return server('addTodo', { name: name.value.trim() && (take && t.mark ? '[' + t.mark + '] ' : '') + name.value.trim(), note: note.value, date: date.value(), under: t.id, take: take ? t.stamp : '' }); }, '加好了：' + name.value.trim());
  });
  return el('div', { class: 'todoform' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', { class: 'grow' }, '要做什麼', name), el('label', { class: 'grow' }, '現在的狀況', note)), el('div', { class: 'lab', text: '哪天處理' }), date.node, el('div', { class: 'actions', style: 'margin-top:12px' }, save, link('取消', close)));
}
/* 底下還有沒做完的，母項目要整件完成時先講清楚。 */
function closeAll(t, warn, close) {
  var n = t.kids.filter(function (k) { return k.open; }).length, yes = el('button', { type: 'button', class: 'go', text: '整件完成', on: { click: function () { finish(t, yes, warn); } } });
  return el('div', { class: 'todoform' }, el('p', { text: '底下還有 ' + n + ' 項沒做完。整件完成後，那 ' + n + ' 項會變成單獨的待辦。' }), el('div', { class: 'actions' }, yes, link('取消', close)));
}
/* 下一步哪天做 */
function askNext(t) {
  var pick = nextDate(1), warn = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  function on() { var left = ASK.next.slice(1); return left.length ? { job: ASK.job, next: left, date: ASK.date } : null; }
  save.addEventListener('click', function () {
    var date = pick.value(), left = on();
    if (!date) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: '請選日期。' })); return; }
    sendTodo(save, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'plan', date: date }); }, '排好了，' + shortDate(date) + '：' + t.title, null, false, function () { setAsk(left); });
  });
  return el('div', { class: 'asknext' }, el('b', { text: '下一步：' + t.title }), el('div', { class: 'lab', text: '什麼時候做？' }), pick.node, warn, el('div', { class: 'actions' }, save, link('先不排', function () { if (busy) return; setAsk(on()); view.scroll = window.scrollY; draw(); })));
}
function askClose(j) {
  var warn = el('div', {}), yes = el('button', { type: 'button', class: 'go', text: '一起完成', on: { click: function () { finish(j.root, yes, warn); } } });
  return el('div', { class: 'asknext' }, el('b', { text: '步驟都做完了，「' + j.title + '」要一起完成嗎？' }), warn, el('div', { class: 'actions', style: 'margin-top:12px' }, yes, link('還沒', function () { if (busy) return; setAsk(null); view.scroll = window.scrollY; draw(); })));
}
/* 一筆的內容：現在的狀況、按鈕，其他收在「明細」。 */
function panel(t, opt, step) {
  var warn = el('div', {}), form = el('div', {}), acts = el('div', { class: 'actions acts' }), more = '';
  function shut() { form.textContent = warn.textContent = ''; acts.hidden = false; }
  function show(node) { shut(); acts.hidden = true; form.append(node); var f = form.querySelector('textarea, input'); if (f) f.focus(); }
  if (!t.open) {
    var back = link('改回未完成', function () { sendTodo(back, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'reopen' }); }, '改回未完成：' + t.title, null, false, function () { setAsk(null); }); });
    acts.append(back);
  } else if (t.wait.length) acts.append(link('改字', function () { show(noteForm(t, warn, shut)); }));
  else if (t.head) acts.append(link('加一項', function () { show(addUnder(t, warn, shut)); }), link('改字', function () { show(noteForm(t, warn, shut)); }), link('整件完成', function () { show(closeAll(t, warn, shut)); }));   // 日期照底下的，不在這裡改
  else {
    var off = link('改天', function () { show(offForm(t, warn, shut, t === t.job.cur ? opt.person : null)); });
    off.className = 'link off';
    acts.append(el('button', { type: 'button', class: 'go', text: '記錄', on: { click: function () { show(todoForm(t, warn, shut, t === t.job.cur ? opt.person : null)); } } }), off);
  }
  return [t.head && t.plan && t !== t.job.root ? ownDate(t) : '', t.visit ? visitLine(t) : '', t.wait.length && !step ? el('p', { class: 'small', text: '要先等：' + t.wait.map(function (x) { return x.title; }).join('、') }) : '', t.now ? el('p', { class: 'now', text: t.now }) : '', form, warn, acts,
    fold('明細', '', function () { return detail(t, opt, show, warn, shut); }, { free: true })];
}
function detail(t, opt, show, warn, shut) {
  var p = t.pids.map(function (id) { return DB.project[id]; }).filter(Boolean), facts = [];
  if (!opt.project) facts.push(p.length ? p.map(function (x, i) { return [i ? '、' : '', link(x.title, function () { go({ name: 'project', id: x.id }); })]; }) : t.group || '沒有歸專案');
  if (t.open && t.due) facts.push(el('span', { class: daysTo(t.due) < 0 ? 'late' : null, text: '截止 ' + shortDate(t.due) }));
  if (/～/.test(t.plan)) facts.push('排定 ' + slash(t.plan));
  if (t.rank === '很重要') facts.push('很重要');
  if (t.up) facts.push('屬於：' + t.up.title);
  return [el('p', { class: 'small facts' }, facts.map(function (f, i) { return [i ? '　' : '', f]; })),
    t.open ? el('div', { class: 'actions' }, CALENDAR_ON && DB.can.owner && !t.visit ? link('我要親自到', function () { show(visitForm(t, warn, '', shut)); }) : '',
      t.head ? '' : link('加下一步', function () { show(nextStep(t, warn, shut)); }), link('改要先等哪一筆', function () { show(waitForm(t, warn, shut)); })) : '',
    t.story || t.notion ? el('div', {}, storyBlock(t.story, 'story' + t.id, '舊說明'), t.notion ? el('p', {}, el('a', { href: t.notion, target: '_blank', rel: 'noopener noreferrer', text: '在 Notion 看原本這筆' })) : '') : ''];
}
/* 「經過」拆成一筆一筆，格式見 todo.gs 的 addStory_。rest 是最早的整段說明。 */
function readStory(text) {
  var list = [], rest = [];
  text.split(/\n\n(?=\d{4}-\d\d-\d\d (?:記錄|更新前)：)/).forEach(function (s) {
    var m = /^(\d{4}-\d\d-\d\d) (記錄|更新前)：([\s\S]*)$/.exec(s);
    if (m) list.push({ day: m[1], old: m[2] === '更新前', text: m[3], n: list.length }); else if (s.trim()) rest.push(s);
  });
  list.sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : b.n - a.n; });
  return { list: list, rest: rest.join('\n\n') };
}
/* 新的在最上面，一頁 6 筆；舊說明收在下面。 */
function storyBlock(text, key, label) {
  var s = readStory(text);
  return [s.list.length ? [el('div', { class: 'lab', text: '經過' }), paged(s.list, key, function (x) { return el('div', { class: 'past' }, el('span', { class: 'small', text: shortDate(x.day) + (x.old ? ' 以前' : '') }), words(x.text)); }, 'pasts')] : '',
    s.rest ? fold(label, '', function () { return words(s.rest); }, { free: true }) : ''];
}
function noteForm(t, warn, close) {
  var note = el('textarea', { rows: 3, maxlength: 500 }), save = el('button', { type: 'button', class: 'go', text: '存起來', on: { click: function () { sendTodo(save, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'note', note: note.value }); }, '存好了：' + t.title); } } });
  note.value = t.now;
  return el('div', { class: 'todoform' }, el('label', {}, '現在的狀況', note), el('div', { class: 'actions', style: 'margin-top:12px' }, save, link('取消', close)));
}
function nextStep(t, warn, close) {
  var name = el('input', { type: 'text', maxlength: 100, placeholder: '例如：送件' }), save = el('button', { type: 'button', class: 'go', text: '存起來' }), root = t.job.root;
  save.addEventListener('click', function () {
    sendTodo(save, warn, function () { return server('addTodo', { name: name.value, after: t.id, under: t === root || !t.up ? t.id : t.up.id }); }, '加好了：' + name.value.trim());
  });
  return el('div', { class: 'todoform' }, el('label', {}, '下一步要做什麼', name), el('p', { class: 'small', text: '「' + t.title + '」做完才會輪到它，到時再問你哪天做。' }), el('div', { class: 'actions' }, save, link('取消', close)));
}
/* 要先等哪幾筆：同專案未完成的，不能選自己，也不能選本來就在等這筆的。 */
function waitForm(t, warn, close) {
  function behind(x, seen) { return x === t || !seen[x.id] && (seen[x.id] = true, x.wait.some(function (w) { return behind(w, seen); })); }
  var on = {}, find = el('input', { type: 'search', placeholder: '找字' }), box = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  t.wait.forEach(function (w) { on[w.id] = true; });
  var all = DB.todos.filter(function (x) { return x.open && (x.group === t.group || x.job === t.job || on[x.id]) && !behind(x, {}) && (x !== t.job.root || x.step || on[x.id]); }).sort(function (a, b) { return !!on[b.id] - !!on[a.id] || (b.job === t.job) - (a.job === t.job) || byDate(a, b); });
  function paint() {
    var word = norm(find.value).trim(), some = all.filter(function (x) { return norm(x.name).indexOf(word) >= 0; });
    box.textContent = ''; delete seen().shown.wait;
    box.append(some.length ? paged(some, 'wait', function (x) {
      var tick = el('input', { type: 'checkbox', checked: !!on[x.id] }); tick.addEventListener('change', function () { on[x.id] = tick.checked; });
      return el('label', { class: 'tick' }, tick, el('span', { text: x.title }));
    }, 'ticks') : el('p', { text: all.length ? '找不到，換個字試試。' : '這個專案沒有其他未完成的。' }));
  }
  find.addEventListener('input', paint); paint();
  save.addEventListener('click', function () { var ids = Object.keys(on).filter(function (k) { return on[k]; }); sendTodo(save, warn, function () { return server('saveTodo', t.id, t.stamp, { act: 'block', wait: ids }); }, ids.length ? '排好先後了：' + t.title : '不用等了：' + t.title); });
  return el('div', { class: 'todoform' }, el('label', {}, '「' + t.title + '」要先等哪一筆做完？都不勾就是不用等', find), box, el('div', { class: 'actions', style: 'margin-top:12px' }, save, link('取消', close)));
}
/* 做完的一筆 */
function doneCard(t, opt) {
  return card(t.id, [el('span', { class: 'tickmark', text: '✓ ' }), el('s', { text: t.title })], [opt.inside ? '' : t.group, when(t)].filter(Boolean).map(function (x) { return el('span', { text: x }); }), function () { return panel(t, opt); }, { done: true });
}
/* 到場時間。打開時另外問日曆：他在日曆改過時間，這裡就跟著改。 */
function visitLine(t) {
  var text = el('p', {}, el('b', { text: '到場 ' + slash(t.visit) })), note = el('p', { class: 'small', role: 'status' }), form = el('div', {}), warn = el('div', {}), acts = el('div', { class: 'actions' }), place = '';
  if (!DB.can.owner) return text;
  function buttons(made) {
    var drop = link('不用到了', function () { sendTodo(drop, warn, function () { return server('dropVisit', t.id, t.stamp); }, '取消到場：' + t.title); });
    acts.textContent = '';
    acts.append(made ? link('改到場時間', function () { acts.hidden = true; form.append(visitForm(t, warn, place, function () { form.textContent = warn.textContent = ''; acts.hidden = false; })); }) : '', drop);
  }
  if (t.open) buttons(true);
  note.textContent = '核對日曆…';
  server('readVisit', t.id).then(function (r) {
    note.textContent = r.gone ? '日曆上找不到這筆，可能被刪了，或上次沒寫進去。按「改到場時間」再存一次就會補上。' : r.place ? '地點：' + r.place : '';
    if (r.gone) return;
    place = r.place;
    if (!r.made && t.open && !form.firstChild) { buttons(false); note.textContent += (note.textContent ? '。' : '') + '連到日曆原有的行程，要改時間請在日曆改。'; }
    if (r.row) {
      var now = readTodo(r.row); ['visit', 'stamp', 'own', 'go'].forEach(function (k) { t[k] = now[k]; }); linkTodos(DB);
      text.textContent = ''; text.append(el('b', { text: '到場 ' + slash(t.visit) }), '（日曆改過，已跟著改）');
    }
  }, function (e) { note.textContent = reason(e); });
  return el('div', {}, text, note, form, warn, acts);
}
function visitForm(t, warn, place, close) {
  var day = el('input', { type: 'date' }), time = el('input', { type: 'time' }), where = el('input', { type: 'text', maxlength: 200, placeholder: '可以不填' }), save = el('button', { type: 'button', class: 'go', text: '存起來' }), pick = el('div', {});
  day.value = (t.visit || t.date).slice(0, 10); time.value = t.visit.slice(11); where.value = place || '';
  function send(btn, to) {
    var at = { date: day.value, time: time.value, place: where.value, link: to || '' };
    sendTodo(btn, warn, function () { return server('saveVisit', t.id, t.stamp, at); }, '放進日曆了，' + visitText(at.date + ' ' + at.time) + '：' + t.title);
  }
  [day, time].forEach(function (x) { x.addEventListener('input', function () { pick.textContent = ''; save.hidden = false; }); });
  save.addEventListener('click', async function () {
    if (busy) return;
    warn.textContent = '';
    if (!day.value || !time.value) { warn.append(el('p', { class: 'warn', role: 'alert', text: '請選哪一天、幾點要到。' })); return; }
    if (t.visit) { send(save); return; }
    var near = [], asked = day.value + time.value; busy = save.disabled = true;
    try { near = await server('nearVisits', t.id, { date: day.value, time: time.value }); } catch (e) { near = []; }   // 日曆讀不到也照存，存的時候會講
    busy = save.disabled = false;
    if (asked !== day.value + time.value) return;
    if (!near.length) { send(save); return; }
    save.hidden = true; pick.textContent = '';
    pick.append(el('p', { text: '日曆那天已經有這些，是同一件事嗎？' }), el('div', { class: 'rows' }, near.map(function (n) {
      var b = link('連到這筆', function () { send(b, n[0]); });
      return el('div', { class: 'inside near' }, el('span', { text: n[2] + '　' + n[1] }), b);
    })), el('div', { class: 'actions' }, el('button', { type: 'button', class: 'go', text: '都不是，另外新增', on: { click: function (e) { send(e.currentTarget); } } })));
  });
  return el('div', { class: 'todoform' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', {}, '哪一天', day), el('label', {}, '幾點', time), el('label', { class: 'grow' }, '地點', where)), pick, el('div', { class: 'actions' }, save, link('取消', close)),
    el('p', { class: 'small', text: '會放進你的「工作」日曆，預設 1 小時。日曆有分享給別人的話，他們也看得到標題。' }));
}
/* 記錄：結果、哪天的事、接下來三選一。待辦名稱裡有人脈的名字，或和人併成一張卡的，順便更新那個人。 */
function todoForm(t, warn, close, person) {
  var note = el('textarea', { rows: 3, maxlength: 500, placeholder: '例如：已塗銷' }), day = pastDate(paint), then = 'again', bar = el('div', {}), box = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  var again = nextDate(7), soon = nextDate(1), name = el('input', { type: 'text', maxlength: 100, placeholder: '例如：領 601、602 新謄本' }), ready = followers(t).filter(function (x) { return x.job === t.job; })[0] || null;
  var people = DB.contacts.filter(function (c) { return c === person || c.name.length > 1 && (t.name.indexOf(c.name) >= 0 || t.job.root.name.indexOf(c.name) >= 0); }).slice(0, 5), ticks = people.map(function () { return el('input', { type: 'checkbox', checked: true }); });
  function paint() {
    bar.textContent = box.textContent = '';
    bar.append(el('div', { class: 'tabs', role: 'group', 'aria-label': '接下來' }, [['again', '還要再追'], ['done', '做完了'], ['next', '換下一步']].map(function (o) {
      return el('button', { type: 'button', 'aria-pressed': String(then === o[0]), text: o[1], on: { click: function () { then = o[0]; warn.textContent = ''; paint(); if (then === 'next' && !ready) name.focus(); } } });
    })));
    if (then === 'again') box.append(el('div', { class: 'lab', text: '哪天再追' }), again.node);
    else if (then === 'done') box.append(el('p', { class: 'small', text: day.value() ? '完成日期記成 ' + shortDate(day.value()) + '。' : '' }));
    else box.append(ready ? el('p', {}, '這步完成，換：', el('b', { text: ready.title })) : el('label', {}, '這步完成，下一步要做什麼', name), el('div', { class: 'lab', text: '下一步哪天做' }), soon.node);
  }
  function fail(text) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: text })); }
  save.addEventListener('click', function () {
    var on = day.value(), date = then === 'again' ? again.value() : then === 'next' ? soon.value() : '', next = then === 'next' && !ready ? name.value.trim() : '', step = then === 'next' && ready ? ready.id : '';
    if (!on) return fail('請選是哪天的事。');
    if (on > later(0)) return fail('「哪天的事」不能選還沒到的日期。');
    if (then === 'next' && !ready && !next) return fail('請寫下一步要做什麼。');
    if (then !== 'done' && !date) return fail(then === 'again' ? '請選哪天再追。' : '請選下一步哪天做。');
    if (date && date < later(0)) return fail('下次的日期要選今天或以後。');
    var input = { note: note.value, day: on, then: then, date: date, next: next, step: step, people: people.filter(function (c, i) { return ticks[i].checked; }).map(function (c) { return [c.id, contactStamp(c)]; }) };
    var say = then === 'again' ? '記好了，' + shortDate(date) + ' 再追：' + t.title : then === 'done' ? '完成了：' + t.title + (on === later(0) ? '' : '（' + shortDate(on) + '）') : '這步完成了，下一步 ' + shortDate(date) + '：' + (next || ready.title);
    sendTodo(save, warn, function () { return server('recordTodo', t.id, t.stamp, input); }, say, undoRecord(t), false, then === 'again' ? null : askAfter(t, step));
  });
  paint();
  return el('div', { class: 'todoform' }, el('label', {}, '結果（寫一句，可以不填）', note), el('div', { class: 'lab', text: '哪天的事' }), day.node, el('div', { class: 'lab', text: '接下來' }), bar, box,
    people.map(function (c, i) { return el('label', { class: 'tick' }, ticks[i], el('span', { text: '有聯絡到「' + c.name + '」，上次聯絡一起更新' })); }), el('div', { class: 'actions', style: 'margin-top:12px' }, save, link('取消', close)));
}
/* 一排日期按鈕，最後一個是自己選。list 是 [日期, 名稱, 按鈕上的字]，第三個沒給就寫「名稱（日期）」。start 不在 list 裡就直接打開「選日期」。 */
function dateBar(list, start, change, max) {
  var value = start, date = el('input', { type: 'date', 'aria-label': '選日期', hidden: true, max: max || null }), row = el('div', { class: 'tabs', role: 'group' }), other = !list.some(function (o) { return o[0] === start; });
  if (other) { date.value = start; date.hidden = false; }
  function paint() {
    row.textContent = '';
    list.concat([['', '選日期']]).forEach(function (o) {
      var on = o[0] ? !other && value === o[0] : other;
      row.append(el('button', { type: 'button', 'aria-pressed': String(on), text: o[2] || o[1] + (o[0] ? '（' + shortDate(o[0]) + '）' : ''), on: { click: function () { other = !o[0]; value = o[0]; date.hidden = !other; date.value = ''; paint(); if (other) date.focus(); if (change) change(); } } }));
    });
    row.append(date);
  }
  date.addEventListener('input', function () { value = date.value; if (change) change(); });
  paint();
  return { node: row, value: function () { return value; } };
}
/* 追蹤日：下個工作日、下週一、一週後、選日期。days 是一開始選幾天後（推到上班日）；before、after 是另外加在前後的選項，一樣推到上班日。 */
function nextDate(days, before, after) {
  var list = [], today = later(0);
  (before || []).map(function (o) { return workLabel(workday(later(o[0])), o[1]); }).concat(workdays(today), (after || []).map(function (o) { return workLabel(workday(later(o[0])), o[1]); })).forEach(function (o) { if (!list.some(function (x) { return x[0] === o[0]; })) list.push(o); });
  return holidayNote(list, dateBar(list, workday(later(days))));
}
/* 新的一件事哪天處理：多了今天和不排 */
function startDate(start) {
  var list = [[later(0), '今天']].concat(workdays(later(0)), [['none', '不排', '不排']]), bar = holidayNote(list, dateBar(list, start));
  return { node: bar.node, value: function () { var v = bar.value(); return v === 'none' ? '' : v; } };
}
/* 算到還沒放假日表的年份，要講清楚 */
function holidayNote(list, bar) {
  var miss = list.map(function (o) { return o[0].slice(0, 4); }).filter(function (y) { return /^\d/.test(y) && !DAYS_OFF[y]; })[0];
  return miss ? { node: el('div', {}, bar.node, el('p', { class: 'small', text: miss + ' 年的國定假日還沒放進來，只避開週末。' })), value: bar.value } : bar;
}
/* 已經發生的事：今天、昨天、選日期 */
function pastDate(change) { return dateBar([[later(0), '今天'], [later(-1), '昨天']], later(0), change, later(0)); }
/* 一次最多 6 筆，用上一頁、下一頁換，不往下接長。whole 是把這一頁整個畫出來的方式，沒給就一筆一筆畫。 */
var PAGE = 6;
function paged(items, key, row, cls) {
  var whole = typeof cls === 'function' ? cls : function (some) { return el('div', { class: cls || 'rows' }, some.map(row)); }, mem = seen().shown, box = el('div', {}), last = Math.max(1, Math.ceil(items.length / PAGE));
  function show(n) {
    n = mem[key] = Math.min(Math.max(n, 1), last); box.textContent = '';
    box.append(whole(items.slice((n - 1) * PAGE, n * PAGE)));
    if (last < 2) return;
    var prev = el('button', { type: 'button', class: 'go line', text: '上一頁', disabled: n === 1, on: { click: function () { show(n - 1); } } }), next = el('button', { type: 'button', class: 'go line', text: '下一頁', disabled: n === last, on: { click: function () { show(n + 1); } } });
    box.append(el('div', { class: 'pager' }, prev, el('span', { role: 'status', text: '第 ' + n + ' 頁，共 ' + last + ' 頁' }), next));
  }
  show(mem[key] || 1);
  return box;
}
/* 照「專案／分類」分：同一個專案編號底下可以有好幾類，例如停車場和建案；沒有編號的分類也算。 */
function todoProjects() {
  var by = {}, known = {};
  function nums(name) { var m = /^(\d\d)(?:-(\d\d))? /.exec(name); return m ? [m[1], m[2]].filter(Boolean) : []; }
  function names(t) { return t.group ? t.group.split(/、(?![^（]*）)/) : ['']; }
  DB.todos.forEach(function (t) { if (!/^web/.test(t.id)) names(t).forEach(function (n) { known[n] = true; }); });
  DB.todos.forEach(function (t) {
    names(t).forEach(function (n) {
      // 在這裡新增的用 Access 的專案名稱，和原本的分類寫法不同時併回去
      if (!known[n]) { var same = Object.keys(known).filter(function (k) { return nums(n)[0] && nums(k).indexOf(nums(n)[0]) >= 0; }); if (same.length === 1) n = same[0]; }
      var g = by[n] = by[n] || { key: n || '-', title: n || '沒有歸專案', group: n, items: [], jobs: [], pids: [] };
      g.items.push(t);
      if (t.group === n) { g.pids = t.pids; g.exact = true; }
      if (t.open && g.jobs.indexOf(t.job) < 0) g.jobs.push(t.job);
    });
  });
  return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return !a.group - !b.group || (a.title < b.title ? -1 : 1); });
}
/* ---------- 今天 6 件 ---------- */
/* 2 位該聯絡的仲介、3 件兩分鐘的、1 件要專心的，不夠就用其他到期的補。今天處理過的先算進去，所以換一台裝置看也一樣；裝置上只記按過幾次「再給我 6 件」。 */
var TODAY = 6, QUOTA = { person: 2, quick: 3, focus: 1 };
function kindOf(t) { return t.effort === '2 min' || t.mark === '等待' || t.mark === '確認' ? 'quick' : t.effort === '30 min' || t.effort === '1 hour' ? 'focus' : 'other'; }
function moreRounds(add) {
  var n = 0, day = later(0);
  try { var m = (localStorage.getItem('todayRounds') || '').split('|'); if (m[0] === day) n = Number(m[1]) || 0; if (add) localStorage.setItem('todayRounds', day + '|' + (n + 1)); } catch (e) { n = moreRounds.kept || 0; if (add) moreRounds.kept = n + 1; }
  return n;
}
function urgent(a, b) { return b.top - a.top || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0); }
/* 母項目標了很重要，底下的也算。 */
function topJob(j) { return !!j.cur && j.cur.rank === '很重要' || j.root.head && j.root.rank === '很重要'; }
function todayItems() {
  var day = later(0), list = [], taken = {};
  // 名字已經寫在某筆待辦裡的人，和那件事算同一件
  DB.contacts.forEach(function (c) {
    var due = !!c.next && daysTo(c.next) <= 0, did = c.last === day && !due, j = null;
    if (!due && !did) return;
    if (c.role.indexOf('仲介') >= 0 && c.name.length > 1) j = DB.jobs.filter(function (x) { return x.open && !taken[x.id] && x.all.some(function (t) { return t.open && t.name.indexOf(c.name) >= 0; }); })[0] || null;
    if (j) taken[j.id] = true;
    list.push({ id: j ? j.id : c.id, person: c, job: j, kind: c.role.indexOf('仲介') >= 0 ? 'person' : 'other', date: c.next, top: !!j && topJob(j), did: did, stamp: day });
  });
  DB.jobs.forEach(function (j) {
    if (taken[j.id]) return;
    var last = j.all.filter(function (t) { return !t.head && t.stamp.slice(0, 10) === day && (t.open ? !(/^web/.test(t.id) && t.state === '未開始') : t.done === day || readStory(t.story).list.some(function (x) { return !x.old && x.day === t.done; })); }).map(function (t) { return t.stamp; }).sort().pop() || '';
    var asked = ASK && ASK.job === j.id, did = !!last && (asked || !j.due);
    if (j.due || did) list.push({ id: j.id, job: j, kind: kindOf(j.cur || j.root), date: j.date, top: topJob(j), did: did, stamp: last });
  });
  list.sort(urgent);
  var did = list.filter(function (x) { return x.did; }).sort(function (a, b) { return a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : 0; }), left = list.filter(function (x) { return !x.did; });
  did = did.slice(moreRounds() * TODAY); did = did.slice(0, TODAY);
  var pick = [], room = TODAY - did.length;
  Object.keys(QUOTA).forEach(function (k) { var n = QUOTA[k] - did.filter(function (x) { return x.kind === k; }).length; left.forEach(function (x) { if (x.kind === k && n > 0 && pick.length < room) { pick.push(x); n--; } }); });
  left.forEach(function (x) { if (pick.length < room && pick.indexOf(x) < 0) pick.push(x); });
  return { todo: left.filter(function (x) { return pick.indexOf(x) >= 0; }), done: did, more: left.length > pick.length };
}
function todayCard(x, opt) {
  if (!x.job) return contactRow(x.person, opt);
  if (!x.job.open) return doneCard(x.job.root, opt);
  return jobCard(x.job, opt, x.person);
}
/* ---------- 從 Notion 搬來的說明和工作日誌：只給看 ---------- */
var NOTE_COLS = ['id', 'from', 'on', 'to', 'pid', 'group', 'title', 'date', 'text', 'urls', 'pics', 'stamp', 'notion'];
var LOG_COLS = ['id', 'date', 'text', 'kind', 'pid', 'group', 'todo', 'money', 'cost', 'firm', 'booked', 'stamp', 'notion'];
var NOTE_NAMES = { '專案': '專案頁', '施工進度': '進度' };
function readNotes(notes, logs) {
  function read(cols, part) { return (part ? part.rows : []).map(function (row) { var n = {}; cols.forEach(function (c, i) { n[c] = String(row[i]); }); n.pids = n.pid.split('、').filter(Boolean); return n; }); }
  return read(NOTE_COLS, notes).concat(read(LOG_COLS, logs).map(function (n) {
    n.from = '工作日誌'; n.on = '專案'; n.title = n.text.length > 32 ? n.text.slice(0, 32) + '…' : n.text; n.urls = n.pics = '';
    return n;
  }));
}
/* 先照「專案／分類」的名稱找，停車場和建案才不會混在一起；一筆都沒有才看專案編號。 */
function groupNotes(g) {
  var all = DB.notes.filter(function (n) { return n.on === '專案'; }), same = all.filter(function (n) { return g.group && n.group === g.group; });
  return same.length ? same : all.filter(function (n) { return n.pids.some(function (id) { return g.pids.indexOf(Number(id)) >= 0; }); });
}
/* 「筆記」：本來就沒有專案的，加上在專案頁和待辦的專案裡都點不到的，才不會有哪一筆找不到。 */
function looseNotes(live) {
  var shown = {};
  live.forEach(function (g) { groupNotes(g).forEach(function (n) { shown[n.id] = true; }); });
  return DB.notes.filter(function (n) { return n.on === '筆記' || n.on === '專案' && !shown[n.id] && !n.pids.some(function (id) { return DB.project[Number(id)]; }); }).sort(function (a, b) { return (b.on === '筆記') - (a.on === '筆記'); });
}
function noteRow(n, opt) {
  return fold(n.title || '沒有標題', n.date ? el('span', { text: shortDate(n.date) }) : '', function () { return noteBody(n, opt); }, { free: true, one: true });
}
function noteBody(n, opt) {
  var urls = n.urls.split(/\s+/).filter(function (u) { return /^https?:\/\//.test(u); }), ids = photoIds(n.urls + ' ' + n.pics), dirs = urls.map(function (u) { return (/\/folders\/([\w-]{20,})/.exec(u) || [])[1]; }).filter(Boolean);
  var rest = urls.filter(function (u) { return !photoIds(u).length && n.text.indexOf(u) < 0; }), more = el('div', {});
  if (dirs.length && opt.pid && DB.can.build) folderPics(dirs, opt.pid, more, n.id);
  return [opt.group && n.group && n.group !== n.title ? el('p', { class: 'small', text: n.group }) : '', n.text ? words(n.text) : el('p', { class: 'small', text: '沒有內容。' }),
    n.kind ? fact('類別', n.kind) : '', n.money ? fact('金額', [fmt(n.money, 0) + ' 元', n.cost, n.firm, n.booked === '是' ? '已入帳' : '還沒入帳'].filter(Boolean).join('，')) : '',
    rest.length ? el('div', {}, rest.map(function (u) { return el('p', {}, words(u)); })) : '',
    ids.length ? gallery(ids, 'n' + n.id) : '', more,
    n.notion ? el('p', { class: 'small' }, el('a', { href: n.notion, target: '_blank', rel: 'noopener noreferrer', text: '在 Notion 看原本這筆' })) : ''];
}
/* 連結是雲端資料夾時，把裡面的照片列出來。 */
function folderPics(dirs, pid, box, id) {
  function draw() {
    var ids = ALL_PHOTOS[pid].filter(function (p) { return dirs.indexOf(p[3]) >= 0; }).map(function (p) { return p[0]; });
    box.textContent = ''; box.append(ids.length ? gallery(ids, 'n' + id) : el('p', { class: 'small', text: '資料夾裡沒有照片。' }));
  }
  if (ALL_PHOTOS[pid]) { draw(); return; }
  box.append(el('p', { class: 'small', role: 'status', text: '正在找資料夾裡的照片…' }));
  server('listPhotos', pid).then(function (list) { ALL_PHOTOS[pid] = list; draw(); }, function (e) { box.textContent = ''; box.append(el('p', { class: 'warn', role: 'alert', text: '沒讀到：' + reason(e) })); });
}
/* 上排選來源，下面列表，新的在前。 */
function noteBlock(items, key, opt) {
  var box = el('div', {}), mem = seen(), froms = items.map(function (n) { return n.from; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
  function count(f) { return items.filter(function (n) { return n.from === f; }).length; }
  function paint() {
    var now = froms.indexOf(mem[key]) >= 0 ? mem[key] : froms[0], some = items.filter(function (n) { return n.from === now; }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    box.textContent = '';
    if (froms.length > 1) box.append(pickBar('tabs', '哪一種', froms.map(function (f) { return [f, NOTE_NAMES[f] || f, count(f)]; }), now, function (f) { mem[key] = f; delete mem.shown[key + 'list']; paint(); }));
    box.append(some.length ? paged(some, key + 'list', function (n) { return noteRow(n, opt || {}); }) : el('p', { text: '還沒有。' }));
  }
  if (DB.noteError) box.append(el('p', { class: 'warn', text: 'Notion 說明讀不出來：' + DB.noteError }));
  if (!DB.noteError || items.length) paint();
  return box;
}
function noteFold(items, key, opt) {
  if (!items.length && !DB.noteError) return '';
  return fold('Notion 說明', DB.noteError ? '讀不出來' : items.length + ' 筆', function () { return noteBlock(items, key, opt); }, opt);
}
function projectNotes(p) {
  if (!DB.can.note) return '';
  var mine = DB.notes.filter(function (n) { return n.on === '專案' && n.pids.indexOf(String(p.id)) >= 0; });
  return noteFold(mine, 'notes', { group: mine.some(function (n) { return n.group !== mine[0].group; }) });
}
function byJob(a, b) { return (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : byRank(a.cur || a.root, b.cur || b.root); }
function showTodos() {
  var body = el('div', { class: 'todobody' }), top = el('div', {}), box = el('input', { type: 'search', autocomplete: 'off', placeholder: '例如：塗銷' }), finder = el('div', { class: 'filters', hidden: query.t === undefined }, el('label', {}, '找待辦（含已完成）', box));
  var home = SEEN['todos||'] = SEEN['todos||'] || { open: null, shown: {} }, groups = todoProjects(), inside = groups.filter(function (g) { return g.key === view.id; })[0] || null;
  var where = inside ? view.id : ['all', 'people', 'notes'].indexOf(view.id) >= 0 && (view.id !== 'notes' || DB.can.note) ? view.id : 'today';
  box.value = query.t || '';
  if (ASK && ASK.at !== undefined && ASK.at !== where) setAsk(null);
  if (ASK) ASK.at = where;
  var search = el('button', { type: 'button', class: 'go line', text: '找', 'aria-expanded': String(!finder.hidden) }), add = el('button', { type: 'button', class: 'go', text: '新增', 'aria-expanded': 'false' });
  search.addEventListener('click', function () { finder.hidden = !finder.hidden; search.setAttribute('aria-expanded', String(!finder.hidden)); query.t = finder.hidden ? undefined : ''; box.value = ''; paint(); if (!finder.hidden) box.focus(); });
  add.addEventListener('click', function () { var on = !top.firstChild; top.textContent = ''; add.setAttribute('aria-expanded', String(on)); if (on) { top.append(newTodo(function () { add.click(); }, null, inside && inside.exact && inside.group ? inside.group : '')); top.querySelector('input').focus(); } });
  box.addEventListener('input', function () { query.t = box.value; delete seen().shown.hit; paint(); });
  main.append(el('div', { class: 'headline' }, el('h1', { text: '待辦' }), el('div', { class: 'actions' }, search, add)), top, finder);
  if (DB.todoError) { main.append(el('p', { class: 'warn', text: '待辦讀不出來：' + DB.todoError })); search.hidden = add.hidden = true; return; }
  var open = DB.jobs.filter(function (j) { return j.open; }), people = contactGroup(), today = todayItems();
  main.append(el('div', { class: 'todos2' }, sideList(), body));

  /* 左欄：今天、全部、人脈、有未完成待辦的專案；沒有號碼的和都做完的收在「其他分類」。手機收成一個選單。 */
  function sideList() {
    var numbered = groups.filter(function (g) { return g.jobs.length && /^\d\d[ -]/.test(g.title); }), rest = groups.filter(function (g) { return numbered.indexOf(g) < 0; }).sort(function (a, b) { return !a.jobs.length - !b.jobs.length; });
    var names = { today: '今天', all: '全部', people: '人脈', notes: '筆記' }, notes = DB.can.note ? looseNotes(groups.filter(function (g) { return g.jobs.length; })) : [];
    function item(key, title, count) { return el('button', { type: 'button', 'aria-pressed': String(key === where), on: { click: function () { if (busy) return; query.t = undefined; go({ name: 'todos', id: key === 'today' ? undefined : key }); } } }, el('span', { text: title }), el('span', { class: 'count', text: String(count) })); }
    var others = el('div', { hidden: !(home.others || where === 'notes' || rest.some(function (g) { return g.key === where; })) }, rest.map(function (g) { return item(g.key, g.title, g.jobs.length || '都完成'); }), DB.can.note ? item('notes', names.notes, notes.length) : '');
    var more = el('button', { type: 'button', class: 'others', 'aria-expanded': String(!others.hidden), on: { click: function () { others.hidden = !others.hidden; home.others = !others.hidden; more.setAttribute('aria-expanded', String(!others.hidden)); } } }, el('span', { text: '其他分類' }), el('span', { class: 'count', text: rest.length + (DB.can.note ? 1 : 0) + ' 個' }));
    var nav = el('div', { class: 'side', role: 'group', 'aria-label': '看哪一個' }, item('today', names.today, today.todo.length), item('all', names.all, open.length), item('people', names.people, people.due), el('hr'), numbered.map(function (g) { return item(g.key, g.title, g.jobs.length); }), more, others);
    var pick = el('button', { type: 'button', class: 'sidepick', 'aria-expanded': 'false', on: { click: function () { var on = nav.classList.toggle('on'); pick.setAttribute('aria-expanded', String(on)); } } }, el('b', { text: inside ? inside.title : names[where] }));
    return el('div', {}, pick, nav);
  }
  function tabs(options) {
    var now = options.some(function (o) { return o[0] === home.tab; }) ? home.tab : options[0][0];
    body.append(pickBar('picks', '要看哪一種', options, now, function (k) { if (busy) return; home.tab = k; setAsk(null); seen().shown = {}; seen().card = ''; draw(); }));
    return now;
  }
  function none(text) { body.append(el('p', { text: text })); }
  function paint() {
    body.textContent = '';
    var word = norm(query.t || '').trim();
    if (word) {
      var hit = DB.todos.filter(function (t) { var hay = norm([t.name, t.group, t.now, t.story].join(' ')); return word.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; }); }).sort(function (a, b) { return b.open - a.open || (a.open ? byDate(a, b) : byDone(a, b)); });
      // 同一件事找到好幾步，只列一張卡
      hit = hit.map(function (t) { return t.open ? t.job : { id: t.id, one: t }; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      body.append(el('p', { role: 'status', text: hit.length ? '找到 ' + hit.length + ' 件' : '找不到，換個字試試。' }));
      if (hit.length) body.append(cards('hit', hit, function (x) { return x.one ? doneCard(x.one, {}) : jobCard(x, {}); }));
      return;
    }
    if (where === 'today') return paintToday();
    if (where === 'people') return paintPeople();
    if (where === 'notes') { var notes = looseNotes(groups.filter(function (g) { return g.jobs.length; })); body.append(notes.length || DB.noteError ? el('div', { class: 'job', style: 'margin:0' }, noteBlock(notes, 'loosenote', { group: true })) : el('p', { text: '還沒有筆記。' })); return; }
    var jobs = (inside ? inside.jobs : open).slice().sort(byJob), due = jobs.filter(function (j) { return j.due; }), next = jobs.filter(function (j) { return !j.due; }), done = (inside ? inside.items : DB.todos).filter(function (t) { return !t.open; }).sort(byDone), opt = { inside: !!inside };
    if (inside && inside.pids.length === 1 && DB.project[inside.pids[0]]) var land = link('看地號和謄本', function () { go({ name: 'project', id: inside.pids[0], tab: 'land' }); });
    var now = tabs([['now', '該處理', due.length], ['next', '之後', next.length], ['done', '已完成', done.length]]);
    if (now === 'done') { if (done.length) body.append(cards('done', done, function (t) { return doneCard(t, opt); })); else none('還沒有。'); }
    else { var some = now === 'now' ? due : next; if (some.length) body.append(cards(now, some, function (j) { return jobCard(j, { inside: opt.inside, first: j === some[0] }); })); else none(now === 'now' ? '沒有到期的，看「之後」。' : '沒有排在之後的。'); }
    if (inside) body.append(el('div', { class: 'below' }, land || '', noteFold(groupNotes(inside), 'innote', { free: true })));
  }
  function paintToday() {
    var n = today.done.length, all = n + today.todo.length, asking = today.done.filter(function (x) { return x.job && ASK && ASK.job === x.job.id; }), now = tabs([['now', '該處理', today.todo.length], ['done', '已完成', n]]), list = now === 'done' ? today.done : asking.concat(today.todo).sort(urgent);
    body.append(el('div', { class: 'inside' }, el('h2', { text: now === 'done' ? '今天做完的' : all ? '今天先做這 ' + all + ' 件' : '今天' }), all ? el('span', { class: 'small', role: 'status', text: '做完 ' + n + '／' + all }) : ''));
    if (list.length) body.append(cards('today' + now, list, function (x) { return todayCard(x, { first: now === 'now' && x === list[0] }); }));
    else if (now === 'done') none('還沒有。');
    else { none(all ? '這幾件都處理完了。' : '今天沒有到期的。'); if (today.more) body.append(el('button', { type: 'button', class: 'go', text: '再給我 6 件', on: { click: function () { if (busy) return; moreRounds(true); draw(); } } })); }
  }
  function paintPeople() {
    if (DB.contactError) { body.append(el('p', { class: 'warn', text: '人脈讀不出來：' + DB.contactError })); return; }
    var due = people.all.slice(0, people.due), next = people.all.slice(people.due), now = tabs([['now', '該聯絡', due.length], ['next', '之後', next.length], ['all', '全部', people.all.length]]), list = now === 'now' ? due : now === 'next' ? next : people.all;
    if (list.length) body.append(cards('people' + now, list, function (c) { return contactRow(c, { first: now === 'now' && c === list[0] }); })); else none(now === 'now' ? '沒有該聯絡的。' : '還沒有。');
  }
  paint();
}
function newTodo(close, pid, group) {
  var name = el('input', { type: 'text', maxlength: 100, placeholder: '例如：問余經理會簽進度' }), note = el('input', { type: 'text', maxlength: 500, placeholder: '可以不填' }), date = startDate(later(0));
  var project = el('select', {}, el('option', { value: '', text: '不歸專案' }), DB.projects.map(function (p) { return el('option', { value: String(p.id), selected: p.id === pid, text: p.title }); }));
  var save = el('button', { type: 'button', class: 'go', text: '存起來' }), warn = el('div', {});
  save.addEventListener('click', function () { sendTodo(save, warn, function () { return server('addTodo', { name: name.value, note: note.value, date: date.value(), project: group ? '' : project.value, group: group || '' }); }, '加好了：' + name.value.trim()); });
  return el('div', { class: 'job', style: 'margin:0 0 16px' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', { class: 'grow' }, '要做什麼', name), group ? el('div', { class: 'small', style: 'align-self:end;padding-bottom:12px', text: '專案：' + group }) : el('label', {}, '專案', project), el('label', { class: 'grow' }, '現在的狀況', note)), el('div', { class: 'lab', text: '哪天處理' }), date.node, warn, el('div', { class: 'actions' }, save, link('取消', close)));
}
/* ---------- 人脈 ---------- */
var CONTACT_COLS = ['id', 'name', 'role', 'org', 'phone', 'area', 'projects', 'group', 'target', 'need', 'now', 'last', 'next', 'often', 'gap', 'story', 'notion'];
function readContact(row) { var c = {}; CONTACT_COLS.forEach(function (k, i) { c[k] = row[i]; }); return c; }
/* 該聯絡的排最前面，沒排日期的在最後。 */
function contactGroup() {
  var all = DB.contacts.slice().sort(function (a, b) { return (a.next || '9999') < (b.next || '9999') ? -1 : (a.next || '9999') > (b.next || '9999') ? 1 : 0; });
  return { all: all, due: all.filter(function (c) { return c.next && daysTo(c.next) <= 0; }).length };
}
function contactRow(c, opt) {
  var n = c.next ? daysTo(c.next) : null;
  return card(c.id, el('b', { text: c.name }), [c.role, el('span', { class: n !== null && n < 0 ? 'late' : null, text: n === null ? '沒排日期' : n < 0 ? '晚 ' + -n + ' 天' : n === 0 ? '今天' : shortDate(c.next) }), short(c.now || c.need || '', 24)].filter(Boolean).map(function (x) { return el('span', {}, x); }), function () { return contactBody(c); }, opt || {});
}
function contactStamp(c) { return [c.last, c.next, c.now].join('|'); }
/* shared：和待辦併成一張卡，用待辦的「記錄」就好 */
function contactBody(c, shared) {
  var warn = el('div', {}), form = el('div', {}), btn = el('button', { type: 'button', class: 'go', text: '記錄' });
  btn.addEventListener('click', function () { if (form.firstChild) return; btn.hidden = true; form.append(contactForm(c, warn, function () { form.textContent = warn.textContent = ''; btn.hidden = false; })); form.querySelector('textarea').focus(); });
  var about = [c.name, c.org, c.area, c.group].filter(Boolean).join('，'), dial = c.phone.replace(/[^\d+#,]/g, '');
  return [el('p', { class: 'small', text: about }),
    c.phone ? el('p', {}, '電話：', /^[+\d][\d+#,]{6,20}$/.test(dial) ? el('a', { href: 'tel:' + dial.replace('#', ','), text: c.phone }) : c.phone) : '',
    c.need ? el('p', { text: '需求：' + c.need }) : '', c.target ? el('p', { text: '目標物件：' + c.target }) : '', c.now ? el('p', { text: '最新狀況：' + c.now }) : '',
    el('p', { class: 'small', text: '上次聯絡 ' + (c.last ? shortDate(c.last) : '沒有記錄') + (c.often ? '，' + c.often : '') }), form, warn, shared ? '' : el('div', { class: 'actions' }, btn),
    c.story || c.notion ? fold('備註', '', function () { return [storyBlock(c.story, 'story' + c.id, '舊備註'), c.notion ? el('p', {}, el('a', { href: c.notion, target: '_blank', rel: 'noopener noreferrer', text: '在 Notion 看原本這筆' })) : '']; }, { free: true }) : '',
    noteFold(DB.notes.filter(function (n) { return n.on === '人脈' && n.to === c.id; }), 'person' + c.id, { free: true })];
}
function contactForm(c, warn, close) {
  var gap = Number(c.gap) > 0 ? Number(c.gap) : 0, note = el('textarea', { rows: 3, maxlength: 500, placeholder: '例如：有興趣，等報價' }), day = pastDate(), then = gap ? 'again' : 'none', bar = el('div', {}), box = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  var next = nextDate(gap || 7, gap ? [[gap, c.often || gap + ' 天後']] : [], [[30, '30 天後']]);
  function paint() {
    bar.textContent = box.textContent = '';
    bar.append(el('div', { class: 'tabs', role: 'group', 'aria-label': '接下來' }, [['again', '還要再聯絡'], ['none', '先不排']].map(function (o) { return el('button', { type: 'button', 'aria-pressed': String(then === o[0]), text: o[1], on: { click: function () { then = o[0]; warn.textContent = ''; paint(); } } }); })));
    if (then === 'again') box.append(el('div', { class: 'lab', text: gap ? '下次聯絡（平常' + c.often + '）' : '下次聯絡' }), next.node);
  }
  function fail(text) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: text })); }
  save.addEventListener('click', function () {
    var on = day.value(), date = then === 'again' ? next.value() : '';
    if (!on) return fail('請選是哪天的事。');
    if (on > later(0)) return fail('「哪天的事」不能選還沒到的日期。');
    if (then === 'again' && !date) return fail('請選下次聯絡的日期。');
    sendTodo(save, warn, function () { return server('saveContact', c.id, contactStamp(c), { note: note.value, day: on, date: date }); }, '記好了：' + c.name + (date ? '，下次 ' + shortDate(date) : '，沒排下次'), null, true);
  });
  paint();
  return el('div', { class: 'todoform' }, el('label', {}, '結果（寫一句，可以不填）', note), el('div', { class: 'lab', text: '哪天的事' }), day.node, el('div', { class: 'lab', text: '接下來' }), bar, box, el('div', { class: 'actions' }, save, link('取消', close)));
}

/* ---------- 建案（只有主人看得到，後端也會擋） ---------- */
var CHECK_COLS = ['id', 'pid', 'stage', 'name', 'should', 'kind', 'basis', 'state', 'date', 'now', 'term', 'photo', 'plan'];
var FAULT_COLS = ['id', 'pid', 'check', 'place', 'problem', 'state', 'found', 'plan', 'again', 'photo', 'from', 'note'];
var PAY_COLS = ['id', 'pid', 'term', 'stage', 'rate', 'labor', 'stuff', 'total', 'need', 'state', 'note'];
var CHECK_ORDER = { '有缺失': 0, '待查': 1, '未到': 2, '已確認': 3, '已取消': 4 };
function readCols(cols) { return function (row) { var o = { stamp: row.join('|') }; cols.forEach(function (c, i) { o[c] = String(row[i]); }); return o; }; }
var readCheck = readCols(CHECK_COLS), readFault = readCols(FAULT_COLS), readPay = readCols(PAY_COLS);
function readBuilding(b) {
  return { checks: b.checks.rows.map(readCheck), faults: b.faults.rows.map(readFault), pays: b.pays.rows.map(readPay), each: readEach({}, b.each || []), eachOf: b.eachOf || {}, docs: b.docs || {}, soon: b.soon || {}, work: b.work || {}, error: b.checks.error || b.faults.error || b.pays.error || '' };
}
function readEach(to, rows) { rows.forEach(function (r) { to[String(r[0])] = { state: String(r[4]), day: String(r[5]), who: String(r[6]) }; }); return to; }
/* 後端回傳有變的列，直接改在原本那筆上，已經打開的那一項才會拿到新的內容。 */
function putBuild(out) {
  [['checks', readCheck], ['faults', readFault], ['pays', readPay]].forEach(function (k) {
    (out[k[0]] || []).map(k[1]).forEach(function (x) { var all = DB.building[k[0]], old = all.filter(function (y) { return y.id === x.id; })[0]; if (old) Object.assign(old, x); else all.push(x); });
  });
  (out.gone || []).forEach(function (id) { ['checks', 'faults'].forEach(function (k) { DB.building[k] = DB.building[k].filter(function (x) { return x.id !== id; }); }); });
}
/* ---------- 剛才做了什麼：上面一條，可以一鍵復原。留最近 5 筆，重新整理就清掉 ----------
   PAST 是還沒退的（新的在前），UNDONE 是退掉的（最近退的在前）。復原只往前退；取消復原照反的順序放回去；有新的修改 UNDONE 就清掉。
   LAST 是上面那條現在寫的：did 剛做完、undid 剛復原、redid 剛放回去。 */
var PAST = [], UNDONE = [], LAST = null, PAST_NO = 0, PAST_OPEN = false;
function remember(what, name, out, shot) {
  if (!out.undo || !out.undo.length) return;
  UNDONE = [];
  // 同一項連拍的算一筆
  if (shot && PAST[0] && PAST[0].shot === shot) { PAST[0].steps[0].after = out.undo[0].after; PAST[0].name = name.replace(/1 張$/, ++PAST[0].n + ' 張'); PAST[0].at = new Date(); }
  else { PAST.unshift({ no: ++PAST_NO, what: what, name: name, steps: out.undo, shot: shot || '', n: 1, at: new Date() }); PAST.length = Math.min(PAST.length, 5); }
  LAST = { how: 'did', e: PAST[0] };
}
function pastText(e) { return [el('span', { text: e.what + '　' }), el('b', { text: e.name })]; }
/* 這筆之後那一列又改過，就先說，不用等後端擋。照片另外算，後來拍的會留著。 */
function pastStale(e) {
  return e.steps.some(function (s) {
    var fault = s.kind === 'fault', now = s.after && DB.building[s.kind === 'pay' ? 'pays' : fault ? 'faults' : 'checks'].filter(function (x) { return x.id === String(s.after[0]); })[0], cols = s.kind === 'pay' ? PAY_COLS : fault ? FAULT_COLS : CHECK_COLS;
    if (!s.after) return false;
    if (!now) return true;
    function same(a) { return cols.every(function (c, i) { return c === 'photo' || String(a[i]) === now[c]; }); }
    return s.before && cols.every(function (c, i) { return c === 'photo' || s.before[i] === s.after[i]; }) ? false : !same(s.after);
  });
}
/* again：把退掉的放回去。兩個方向都走 undoBuild，它回傳的 undo 就是反方向要用的。 */
function undoPast(e, button, warn, again) {
  function no(text) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: text })); }
  if (busy) return;
  if (pastStale(e)) { no(again ? '這筆後來又改過，不能放回去。' : '這筆後來又改過，請先復原較新的那一筆。'); return; }
  if (e.steps.some(function (s) { return !s.before && SHOTS.some(function (x) { return x.kind === s.kind && x.item === String(s.after[0]); }); })) { no('這一項的照片還在傳，等傳完再復原。'); return; }
  sendBuild(button, warn, function () { return e.steps[0].kind === 'pay' ? server('undoPay', e.steps[0], !!again) : server('undoBuild', e.steps, e.what, !!again); }, null, function (out) {
    var from = again ? UNDONE : PAST, at = from.indexOf(e); if (at >= 0) from.splice(at, 1);
    e.steps = out.undo;
    // 放回原本的順序：從「前幾筆」挑中間一筆退掉再放回，還是在中間
    if (again) { PAST.push(e); PAST.sort(function (a, b) { return b.no - a.no; }); } else UNDONE.unshift(e);
    LAST = { how: again ? 'redid' : 'undid', e: e };
  });
}
function pastBar() { var n = el('div', { class: 'lastdone', 'data-past': '' }); fillPast(n); return n; }
function fillPast(n) {
  var next = PAST[0], warn = el('div', {}); n.textContent = ''; n.hidden = !LAST;
  if (!LAST) return;
  function button(e, cls, again) { var b = el('button', { type: 'button', class: cls, text: again ? '取消復原' : '↶ 復原', 'aria-label': (again ? '取消復原：' : '復原：') + e.what + ' ' + e.name, on: { click: function () { undoPast(e, b, warn, again); } } }); return b; }
  var list = el('div', { class: 'pastlist', hidden: !PAST_OPEN || PAST.length < 2 }, PAST.slice(1).map(function (e) { return el('div', {}, el('span', {}, el('span', { class: 'small', text: ('0' + e.at.getHours()).slice(-2) + ':' + ('0' + e.at.getMinutes()).slice(-2) + '　' }), pastText(e)), button(e, 'go line')); }));
  var more = PAST.length > 1 ? link('前幾筆', function () { PAST_OPEN = list.hidden; list.hidden = !PAST_OPEN; more.setAttribute('aria-expanded', String(PAST_OPEN)); }) : '';
  if (more) more.setAttribute('aria-expanded', String(!list.hidden));
  // 「復原」固定在最前面：連按時位置不會變，不會按到旁邊的「取消復原」
  n.append(el('div', { class: 'pastnow' }, el('div', { class: 'actions' }, next ? button(next, 'go') : el('button', { type: 'button', class: 'go', disabled: true, text: '↶ 復原' }), UNDONE[0] ? button(UNDONE[0], 'go line', true) : '', more),
    el('div', { class: 'pasttext', role: 'status' }, el('div', {}, { did: '剛才：', undid: '已復原：', redid: '已放回：' }[LAST.how], pastText(LAST.e)),
      !next ? el('div', { class: 'small', text: '沒有可以復原的了' }) : next !== LAST.e ? el('div', { class: 'small' }, '再按復原會退：', next.what + '　' + next.name) : '')), warn, list);
}
function paintPast() { document.querySelectorAll('[data-past]').forEach(fillPast); }
/* ---------- 預計施作：2026-12-28、2027-01 上旬、2027-01（整個月），空白＝還沒填 ---------- */
var PLAN_PART = { '上旬': [1, 10], '中旬': [11, 20], '下旬': [21, 0], '': [1, 0] }, PLAN_SOON = 7;
/* from 看快到了沒，to 看過了沒。確切日期兩個一樣。 */
function planOf(v) {
  var m = /^(\d{4})-(\d\d)(?:-(\d\d)| ([上中下]旬))?$/.exec(v || ''); if (!m) return null;
  var p = PLAN_PART[m[4] || ''], y = Number(m[1]), n = Number(m[2]), now = new Date(), far = Math.abs((y - now.getFullYear()) * 12 + n - 1 - now.getMonth()) > 6;
  if (m[3]) return { day: true, from: v, to: v, text: (far ? y + '/' : '') + n + '/' + Number(m[3]) + '（' + '日一二三四五六'.charAt(new Date(y, n - 1, Number(m[3])).getDay()) + '）' };
  return { day: false, from: iso(new Date(y, n - 1, p[0])), to: iso(p[1] ? new Date(y, n - 1, p[1]) : new Date(y, n, 0)), text: (far ? y + ' 年 ' : '') + n + ' 月' + (m[4] || '') };
}
/* 確認了、取消了就不排。late 過了還沒確認、soon 7 天內、then 之後；沒填是空的。 */
function planState(c) {
  var p = planOf(c.plan); if (!p || c.state === '已確認' || isGone(c)) return '';
  return daysTo(p.to) < 0 ? 'late' : daysTo(p.from) <= PLAN_SOON ? 'soon' : 'then';
}
function planSort(a, b) {
  var x = planOf(a.plan), y = planOf(b.plan), k = planState(a) === 'late' && planState(b) === 'late' ? 'to' : 'from';
  return x[k] < y[k] ? -1 : x[k] > y[k] ? 1 : y.day - x.day || (x.to < y.to ? -1 : x.to > y.to ? 1 : 0);
}
/* 排程：快到了（過了的在最上面）、之後、還沒填。待查的多半做了，還沒填裡不催。 */
function planLists(checks) {
  function of(s) { return checks.filter(function (c) { return planState(c) === s; }).sort(planSort); }
  return { soon: of('late').concat(of('soon')), then: of('then'), none: checks.filter(function (c) { return !planOf(c.plan) && !isGone(c) && c.state !== '已確認' && (c.state === '未到' || c.kind === '自己加的'); }) };
}
/* 未到的項目快到了或過了，就列在該處理。只是顯示，狀態不改。 */
function tabOf(c) { var s = c.state === '未到' && planState(c); return s === 'late' || s === 'soon' ? 'now' : BUILD_TABS[c.state] || 'now'; }
function planTag(c) { return planState(c) === 'late' ? el('span', { class: 'late', text: '過了還沒確認' }) : el('span', { class: 'soon', text: planOf(c.plan).text }); }
/* 選時間。回傳 value()：存進去的寫法；bad()：還缺什麼。 */
function planPick(value, blank, changed) {
  var DAY = '哪一天', ABOUT = '大概', NONE = '還不知道', ALL = '整個月', old = planOf(value), mode = new Set([old ? old.day ? DAY : ABOUT : blank ? NONE : DAY]), month = new Set(), part = new Set([ALL]), quick = new Set(), months = {}, t = new Date();
  for (var i = 0; i < 6; i++) { var d = new Date(t.getFullYear(), t.getMonth() + i, 1); months[(d.getMonth() + 1) + ' 月'] = iso(d).slice(0, 7); }
  if (old && !old.day) {
    var at = value.slice(0, 7), label = Object.keys(months).filter(function (k) { return months[k] === at; })[0];
    // 原本填的不在這 6 個月裡，也要看得到
    if (!label) { label = at.replace('-', ' 年 ').replace(' 0', ' ') + ' 月'; months[label] = at; }
    month.add(label); part = new Set([value.slice(8) || ALL]);
  }
  var date = el('input', { type: 'date', 'aria-label': '選日期' }), week = el('span', { class: 'small' }), tip = el('p', { class: 'small' }), days = { '明天': later(1), '2 天後': later(2), '7 天後': later(7) };
  if (old && old.day) date.value = value;
  var row = chips('選日期', Object.keys(days), quick, false, function () { date.value = days[Array.from(quick)[0]] || ''; redo(); });
  date.addEventListener('input', function () { quick.clear(); [].forEach.call(row.children, function (b) { b.setAttribute('aria-pressed', 'false'); }); redo(); });
  var one = el('div', {}, el('div', { class: 'lab', text: '選日期' }), row, el('div', { class: 'planday' }, date, week));
  var about = el('div', {}, el('div', { class: 'lab', text: '哪個月' }), chips('哪個月', Object.keys(months), month, false, redo, true), el('div', { class: 'lab', text: '月初、月中、月底' }), chips('月初、月中、月底', ['上旬', '中旬', '下旬', ALL], part, false, redo, true));
  function get() {
    var p = Array.from(part)[0], m = months[Array.from(month)[0]];
    return mode.has(DAY) ? date.value : mode.has(ABOUT) && m && p ? m + (p === ALL ? '' : ' ' + p) : '';
  }
  function redo() {
    if (changed) changed();
    var p = planOf(get()); one.hidden = !mode.has(DAY); about.hidden = !mode.has(ABOUT);
    week.textContent = p && p.day ? p.text : '';
    tip.textContent = p && daysTo(p.to) < 0 ? '這個時間已經過了，存了會列在「過了還沒確認」。' : mode.has(NONE) && old ? '存起來會清掉原本填的 ' + old.text + '。' : ''; tip.hidden = !tip.textContent;
  }
  redo();
  return { node: el('div', { class: 'planpick' }, chips('預計什麼時候施作', [DAY, ABOUT, NONE], mode, false, redo, true), one, about, tip), value: get, bad: function () {
    return mode.has(DAY) && !date.value ? '請選日期。' : mode.has(ABOUT) && !month.size ? '請選哪個月。' : '';
  } };
}
function planForm(c, warn, close) {
  var pick = planPick(c.plan, false, function () { warn.textContent = ''; }), how = el('input', { type: 'text', maxlength: 200, placeholder: '例如：先測平整度，兩房灰、三房木紋' }), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  save.addEventListener('click', function () {
    var v = pick.value(), bad = pick.bad() || (v === c.plan && !how.value.trim() ? v ? '時間沒有變。' : '還沒填過，不用清。' : '');
    if (bad) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: bad })); return; }
    sendBuild(save, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'plan', plan: v, how: how.value }); }, [v === c.plan ? '記做法' : v ? '預計施作 ' + planOf(v).text : '清掉預計施作', c.name]);
  });
  return el('div', { class: 'todoform cutform' }, el('div', { class: 'lab', text: '預計什麼時候施作' }), pick.node, el('label', {}, '怎麼做、要注意什麼（可以不填）', how), el('div', { class: 'actions' }, save, link('先不要', close)));
}
function planButton(c, open) { return el('button', { type: 'button', class: 'go line', text: planOf(c.plan) ? '改時間' : '填時間', 'aria-label': (planOf(c.plan) ? '改時間：' : '填時間：') + c.name, on: { click: open } }); }
/* 排程「還沒填」的一列：直接填，點名稱看整項。 */
function planLine(c) {
  var warn = el('div', {}), form = el('div', {}), btn = planButton(c, function () { btn.hidden = true; form.append(planForm(c, warn, function () { form.textContent = warn.textContent = ''; btn.hidden = false; })); });
  return el('div', { class: 'job planline' }, el('div', { class: 'bline' }, el('div', { class: 'blinein' }, el('button', { type: 'button', class: 'stepname', on: { click: function () { openCheck(c); } } }, el('b', { text: c.name })), el('p', { class: 'small plansub' }, oneLine([c.stage, noteOf(c)]))), el('div', { class: 'lineacts' }, btn), el('div', { class: 'blinemore' }, form, warn)));
}
/* ---------- 取消：寫在「目前紀錄」，格式和後台 building.gs 的 CUT_LINE 一樣 ---------- */
var CUT_LINE = /^(\d{4}-\d\d-\d\d) (決議不做|取消|部分取消)(.*?)（(?:原本：([^；）]*)；)?(只報過價|合約內)）(?:：(.*?))?((?: → \d{4}-\d\d-\d\d (?:恢復|扣好了|不用扣))*)$/;
var LEAD = /^((?:[1-9][A-EG-Z]|公設|整棟)(?:、(?:[1-9][A-EG-Z]|公設|整棟))*)(?:：|$)/;
function cutsOf(c) {
  return c.now.split('\n').map(function (line) {
    var m = CUT_LINE.exec(line); if (!m) return null;
    var why = (m[6] || '').split('；'), money = m[5] === '合約內' ? why.pop() : '';
    return { id: line, line: line, date: m[1], word: m[2], part: m[2] === '部分取消', what: m[3].trim(), signed: m[5] === '合約內', why: why.join('；'), money: money, back: m[7].indexOf('恢復') >= 0, paid: /扣好了|不用扣/.test(m[7]) };
  }).filter(Boolean);
}
function partCuts(c) { return cutsOf(c).filter(function (k) { return k.part && !k.back; }); }
function noteOf(c) { return c.now.split('\n').filter(function (l) { return !CUT_LINE.test(l); }).join('\n'); }
function isGone(c) { return c.state === '已取消'; }
function leadOf(c) { var m = LEAD.exec(c.should); return m ? m[1].split('、') : []; }
/* 還沒扣錢的取消：要扣或還不確定，而且還沒按扣好了。 */
function unpaid(checks) {
  var out = []; checks.forEach(function (c) { cutsOf(c).forEach(function (k) { if (!k.back && !k.paid && (k.money === '要扣錢' || k.money === '還不確定') && (k.part || isGone(c))) out.push({ c: c, k: k }); }); });
  return out;
}
/* 送出一次修改，換掉有變的列再重畫。did：[做了什麼, 哪一項]，記在上面那一條；沒有就由 after 自己記。 */
async function sendBuild(button, warn, job, did, after) {
  if (busy) return;
  busy = true; if (button) button.disabled = true;
  if (warn) warn.textContent = '';
  try {
    var out = await inLine(job);
    putBuild(out);
    if (did) remember(did[0], did[1], out);
    busy = false; view.scroll = window.scrollY;
    if (!after || !after(out)) draw();
  } catch (e) {
    busy = false; if (button) button.disabled = false;
    if (warn) warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); else toast('沒有存成功：' + reason(e));
  }
}
function faultsOf(id) { return DB.building.faults.filter(function (f) { return f.check === id; }); }
function badFaults(list) { return list.filter(function (f) { return f.state === '待改善'; }); }
function fact(label, value) { return value ? el('p', { class: 'fact' }, el('span', { text: label }), value) : ''; }
/* 雲端照片：打開項目才跟後端要小圖，一次最多 6 張；點小圖再要大圖。看過的留在記憶體，最多 48 張。 */
var PICS = new Map(), ALL_PHOTOS = {};
function photoIds(text) { return (text.match(/drive\.google\.com\/file\/d\/[\w-]{20,}/g) || []).map(function (u) { return u.split('/d/')[1]; }); }
function fetchPics(ids) {
  var need = ids.filter(function (id) { return !PICS.has(id); });
  if (need.length) {
    // 分兩批同時要，先到的先出來
    var half = need.length > 3 ? Math.ceil(need.length / 2) : need.length, jobs = [need.slice(0, half), need.slice(half)].map(function (some) { return some.length ? server('getPhotos', some, false) : null; });
    need.forEach(function (id, i) {
      var one = jobs[i < half ? 0 : 1].then(function (list) { return list[i < half ? i : i - half]; });
      PICS.set(id, one);
      // 沒讀到的不留，下次打開再試
      one.then(function (p) { if (p.error) PICS.delete(id); }, function () { PICS.delete(id); });
    });
    Array.from(PICS.keys()).slice(0, Math.max(0, PICS.size - 48)).forEach(function (id) { if (ids.indexOf(id) < 0) PICS.delete(id); });
  }
  return ids.map(function (id) { return PICS.get(id); });
}
function picSrc(p) { return 'data:' + p.type + ';base64,' + p.base64; }
/* own：{ kind, item }，照片已經歸在哪裡；pick：未分類時，勾選的照片。 */
function gallery(ids, key, own, pick) {
  var box = el('div', {}), mem = seen().shown, last = Math.ceil(ids.length / PAGE);
  function show(n) {
    n = mem[key] = Math.min(Math.max(n, 1), last); box.textContent = '';
    var some = ids.slice((n - 1) * PAGE, n * PAGE), jobs = fetchPics(some);
    box.append(el('div', { class: 'pics' }, some.map(function (id, i) {
      var btn = el('button', { type: 'button', class: 'pic', 'aria-label': '放大第 ' + ((n - 1) * PAGE + i + 1) + ' 張照片', on: { click: function () { bigPhoto(ids, ids.indexOf(id), own); } } }, el('span', { text: '讀取中…' })), name = el('span', { class: 'picname' });
      jobs[i].then(function (p) {
        btn.textContent = '';
        btn.append(p.error ? el('span', { text: p.error }) : el('img', { src: picSrc(p), alt: p.name || '照片' }));
        name.textContent = p.name;
      }, function (e) { btn.textContent = ''; btn.append(el('span', { text: '沒讀到：' + reason(e) })); });
      var tick = pick ? el('input', { type: 'checkbox', checked: pick.has(id), 'aria-label': '選第 ' + ((n - 1) * PAGE + i + 1) + ' 張' }) : null;
      if (tick) tick.addEventListener('change', function () { if (tick.checked) pick.add(id); else pick.delete(id); pick.changed(); });
      return el('div', {}, btn, tick ? el('label', { class: 'picname' }, tick, name) : name);
    })));
    if (last > 1) box.append(el('div', { class: 'pager' }, el('button', { type: 'button', class: 'go line', text: '上一頁', disabled: n === 1, on: { click: function () { show(n - 1); } } }), el('span', { role: 'status', text: '第 ' + n + ' 頁，共 ' + last + ' 頁' }), el('button', { type: 'button', class: 'go line', text: '下一頁', disabled: n === last, on: { click: function () { show(n + 1); } } })));
  }
  show(mem[key] || 1);
  return box;
}
function bigPhoto(ids, at, own) {
  var pic = el('div', { class: 'bigpic' }), name = el('p', { class: 'small', role: 'status' }), warn = el('div', {}), ask = 0;
  var prev = el('button', { type: 'button', class: 'go line', text: '上一張' }), next = el('button', { type: 'button', class: 'go line', text: '下一張' }), close = el('button', { type: 'button', class: 'go', text: '關閉' }), open = el('a', { target: '_blank', rel: 'noopener noreferrer', text: '在雲端打開' });
  var drop = own ? link('從這項拿掉', function () {
    var id = ids[at];
    box.close(); ALL_PHOTOS = {};
    sendBuild(null, null, function () { return server('dropPhoto', own.kind, own.item.id, own.item.stamp, id); }, ['拿掉照片（在「未分類照片」可以改歸別項）', own.item.name || own.item.place || own.item.problem]);
  }) : '';
  var box = el('dialog', { class: 'photobox', 'aria-label': '照片' }, pic, name, warn, el('div', { class: 'actions' }, ids.length > 1 ? [prev, next] : '', open, drop, close));
  function show(n) {
    var id = ids[at = n], mine = ++ask;
    prev.disabled = n === 0; next.disabled = n === ids.length - 1; open.href = 'https://drive.google.com/file/d/' + id + '/view';
    pic.textContent = ''; warn.textContent = ''; name.textContent = '讀取大圖中…';
    // 先放小圖，大圖到了再換
    if (PICS.has(id)) PICS.get(id).then(function (p) { if (mine === ask && !p.error && !pic.firstChild) pic.append(el('img', { src: picSrc(p), alt: p.name })); }, function () {});
    server('getPhotos', [id], true).then(function (list) {
      if (mine !== ask) return;
      var p = list[0]; name.textContent = p.name + (ids.length > 1 ? '（第 ' + (n + 1) + ' 張，共 ' + ids.length + ' 張）' : '');
      if (p.error) { warn.append(el('p', { class: 'warn', text: p.error })); return; }
      pic.textContent = ''; pic.append(el('img', { src: picSrc(p), alt: p.name }));
    }, function (e) { if (mine === ask) { name.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: '沒讀到：' + reason(e) })); } });
  }
  prev.addEventListener('click', function () { show(at - 1); }); next.addEventListener('click', function () { show(at + 1); });
  close.addEventListener('click', function () { box.close(); });
  box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
  box.addEventListener('close', function () { ask++; box.remove(); });
  document.body.append(box); box.showModal(); show(at);
}
/* 查核和缺失裡的照片、文件：照片直接看，其他的給連結。 */
function photos(text, kind, item) {
  var ids = photoIds(text), urls = (text.match(/https:\/\/\S+/g) || []).filter(function (u) { return !photoIds(u).length; });
  if (!urls.length && !ids.length) return '';
  return el('div', {}, urls.length ? fact('文件', urls.map(function (u, i) { return [i ? '　' : '', el('a', { href: u, target: '_blank', rel: 'noopener noreferrer', text: /\/folders\//.test(u) ? '打開雲端資料夾' : urls.length > 1 ? '第 ' + (i + 1) + ' 個' : '打開' })]; })) : '',
    ids.length ? el('div', {}, el('div', { class: 'lab', text: '照片 ' + ids.length + ' 張，點了放大' }), gallery(ids, 'g' + item.id, { kind: kind, item: item })) : '');
}
/* 還沒歸到任何項目的雲端照片，照雲端資料夾分組。 */
function looseList(pid) {
  var used = {}; DB.building.checks.concat(DB.building.faults).forEach(function (x) { photoIds(x.photo).forEach(function (id) { used[id] = true; }); });
  var by = new Map(); ALL_PHOTOS[pid].forEach(function (p) { if (used[p[0]]) return; if (!by.has(p[2])) by.set(p[2], []); by.get(p[2]).push(p[0]); });
  return Array.from(by, function (g) { return { name: g[0], ids: g[1] }; });
}
function showLoose(pid, box) {
  function draw() {
    if (!box.isConnected) return;
    var groups = looseList(pid), n = groups.reduce(function (m, g) { return m + g.ids.length; }, 0); box.textContent = '';
    box.append(el('p', { class: 'small', text: n ? '雲端有 ' + n + ' 張看不出是哪一項。打開資料夾、勾照片，再選要歸到哪一項。歸了照片，項目的狀態不會自動變。' : '雲端的照片都歸好了。' }), groups.length ? paged(groups, 'loose', function (g) { return looseRow(g, pid); }) : '');
  }
  if (ALL_PHOTOS[pid]) { draw(); return; }
  box.append(el('p', { role: 'status', text: '正在看雲端有哪些照片…' }));
  server('listPhotos', pid).then(function (list) { ALL_PHOTOS[pid] = list; draw(); }, function (e) { box.textContent = ''; box.append(el('p', { class: 'warn', role: 'alert', text: '沒讀到：' + reason(e) })); });
}
function looseRow(g, pid) {
  return fold(g.name || '沒有資料夾名稱', el('span', { text: g.ids.length + ' 張' }), function () {
    var pick = new Set(), warn = el('div', {}), save = el('button', { type: 'button', class: 'go', disabled: true, text: '歸過去' }), all = link('全選', function () { var on = pick.size < g.ids.length; g.ids.forEach(function (id) { if (on) pick.add(id); else pick.delete(id); }); redo(); });
    var checks = DB.building.checks.filter(function (c) { return c.pid === pid && !isGone(c); }), stages = checks.map(function (c) { return c.stage; }).filter(function (v, i, a) { return a.indexOf(v) === i; }), pics = el('div', {});
    var item = el('select', {}, el('option', { value: '', text: '請選' }), stages.map(function (s) { return el('optgroup', { label: s }, checks.filter(function (c) { return c.stage === s; }).map(function (c) { return el('option', { value: c.id, text: c.name }); })); })), spot = el('select', {}), where = el('label', { hidden: true }, '哪一處缺失', spot);
    pick.changed = function () { save.disabled = !pick.size || pick.size > PAGE || !item.value; save.textContent = pick.size ? '把 ' + pick.size + ' 張歸過去' : '歸過去'; warn.textContent = ''; if (pick.size > PAGE) warn.append(el('p', { class: 'warn', text: '一次最多 ' + PAGE + ' 張，請少勾幾張。' })); };
    function redo() { pics.textContent = ''; pics.append(gallery(g.ids, 'l' + g.name, null, pick)); pick.changed(); }
    item.addEventListener('change', function () {
      var bad = badFaults(faultsOf(item.value)); spot.textContent = ''; where.hidden = !item.value || !bad.length;
      spot.append(el('option', { value: '', text: '不分，歸到整項' })); bad.forEach(function (f) { spot.append(el('option', { value: f.id, text: (f.place + ' ' + f.problem).trim().slice(0, 40) })); });
      pick.changed();
    });
    save.addEventListener('click', function () {
      var fault = spot.value && DB.building.faults.filter(function (f) { return f.id === spot.value; })[0], to = fault || checks.filter(function (c) { return c.id === item.value; })[0], ids = Array.from(pick);
      sendBuild(save, warn, function () { return server('linkPhotos', fault ? 'fault' : 'check', to.id, to.stamp, ids); }, ['歸照片 ' + ids.length + ' 張', fault ? fault.place || fault.problem : to.name]);
    });
    redo();
    return [pics, el('div', { class: 'form' }, el('label', {}, '歸到哪一項', item), where), warn, el('div', { class: 'actions' }, save, g.ids.length > 1 && g.ids.length <= PAGE ? all : '')];
  }, { free: true, one: true });
}
/* 手機照片先縮小再傳。用完馬上放掉，不然連拍幾張手機記憶體會不夠。 */
async function shrink(file) {
  var img;
  try { img = await createImageBitmap(file); } catch (e) { throw new Error('有一張照片讀不出來，請重拍，或換 JPG、PNG。'); }
  function paint(max) {
    var k = Math.min(1, max / Math.max(img.width, img.height)), c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) }), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  try {
    var big = paint(1800), blob = await new Promise(function (ok) { big.toBlob(ok, 'image/jpeg', 0.82); }); big.width = big.height = 0;
    if (!blob) throw new Error('這張照片處理不了，請重拍。');
    var small = paint(400), thumb = small.toDataURL('image/jpeg', 0.7).split(',')[1]; small.width = small.height = 0;
    return { blob: blob, thumb: thumb };
  } finally { img.close(); }
}
function stateTag(s) { return el('span', { class: s === '有缺失' ? 'late' : s === '已確認' ? 'tag green' : null, text: s }); }

/* 照片先只寫幾張，點了才跟後端要。剛拍好的會直接打開。 */
function picsLine(kind, item) {
  var box = el('div', { 'data-pics': kind + ':' + item.id }), n = photoIds(item.photo).length, mem = seen().shown, key = 'see' + item.id;
  if (n && !mem[key]) box.append(link('看照片 ' + n + ' 張', function () { mem[key] = 1; box.textContent = ''; box.append(photos(item.photo, kind, item)); }));
  else box.append(photos(item.photo, kind, item));
  return box;
}
function shotTo_(kind, item, label) { return { kind: kind, item: item.id, label: label }; }
/* 問題的說法太長時，卡片上先寫重點，原文在明細。 */
function plain(f) { return f.problem.replace(/（[^）]*）— 問題待確認$/, ''); }
function planText(f) {
  if (f.state !== '待改善') return el('span', { text: f.again ? shortDate(f.again) + ' 改好' : '已改善' });
  var n = f.plan ? daysTo(f.plan) : null;
  return el('span', { class: n !== null && n < 0 ? 'late' : null, text: n === null ? '沒排日期' : shortDate(f.plan) + ' 要改好' + (n < 0 ? '，已過期' : '') });
}
function openBad(c) { return badFaults(faultsOf(c.id)); }
function checkOf(f) { return f.check ? DB.building.checks.filter(function (c) { return c.id === f.check; })[0] : null; }

/* ---------- 戶別：只認紀錄裡有寫的，不猜 ---------- */
var FLAT_NONE = '沒標戶別', FLAT_PUB = '公設';
/* 一處缺失在哪一戶。F 是樓層，不當戶別。 */
function flatOf(f) {
  var p = f.place.normalize('NFKC').toUpperCase(), m = /^([1-9]\d?)([A-EG-Z])(?![A-Z0-9])/.exec(p), only = /^([A-Z]) ?戶/.exec(p);
  if (m) return { side: m[2], unit: m[0], rest: f.place.slice(m[0].length).trim() };
  if (only) return { side: only[1], unit: only[1] + ' 戶（沒寫樓層）', rest: f.place };
  return { side: /樓梯|電梯|屋頂|RF/.test(p) ? FLAT_PUB : FLAT_NONE, unit: f.place || '沒寫位置', rest: '' };
}
/* 查核項目寫到哪幾戶：看名稱、應做到、目前紀錄。之後補的做法不算，免得提到一戶就變成只有那戶。 */
function flatsOf(c, sides) {
  var text = [c.name, c.should, noteOf(c).split('\n').filter(function (l) { return !/^\d{4}-\d\d-\d\d 做法：/.test(l); }).join('\n')].join('｜'), out = {}, m, one = /(?:^|[^A-Za-z0-9])([1-9])([A-Z])(?![A-Za-z0-9])/g, floors = /([A-Z]) ?戶 ?((?:[1-9]F[、， ]*)+)/g;
  while ((m = one.exec(text))) if (sides.indexOf(m[2]) >= 0) out[m[1] + m[2]] = true;
  while ((m = floors.exec(text))) if (sides.indexOf(m[1]) >= 0) m[2].match(/[1-9]/g).forEach(function (n) { out[n + m[1]] = true; });
  partCuts(c).forEach(function (k) { (k.what.match(/[1-9][A-Z](?![A-Za-z0-9])/g) || []).forEach(function (u) { delete out[u]; }); });
  return Object.keys(out).sort();
}
function isPub(c) { return c.stage === '屋頂' || c.stage === '電梯公設' || c.name.indexOf('公設') === 0 || leadOf(c).indexOf(FLAT_PUB) >= 0; }
var BUILD_TABS = { '有缺失': 'now', '待查': 'now', '未到': 'next', '已確認': 'done' };
function lists() { return { now: [], next: [], done: [] }; }
function sidesOf(checks, faults) {
  var sides = []; function add(s) { if (sides.indexOf(s) < 0) sides.push(s); }
  faults.forEach(function (f) { var s = flatOf(f).side; if (s.length === 1) add(s); });
  checks.forEach(function (c) { var m = /([A-EG-Z]) ?戶/.exec(c.name); if (m) add(m[1]); });
  return sides.sort();
}
/* 這個建案有哪幾戶，照樓層排。給新增和改內容選。 */
function unitsOf(pid) {
  var checks = DB.building.checks.filter(function (c) { return c.pid === pid; }), faults = DB.building.faults.filter(function (f) { return f.pid === pid; }), sides = sidesOf(checks, faults), out = {};
  checks.forEach(function (c) { flatsOf(c, sides).concat(leadOf(c)).forEach(function (u) { out[u] = true; }); });
  faults.forEach(function (f) { out[flatOf(f).unit] = true; });
  return Object.keys(out).filter(function (u) { return /^[1-9][A-Z]$/.test(u); }).sort();
}
/* 左欄每一格要列什麼。已取消的都不算。一筆是 { id, c: 查核項目 } 或 { id, f: 缺失 }；戶別裡一樓一筆 { id, unit, rows }。 */
function sortBuild(checks, faults) {
  var sides = sidesOf(checks, faults), flats = {}, all = lists(), pub = lists(), extra = lists(), stages = {}, order = [];
  sides.concat(FLAT_NONE).forEach(function (s) { flats[s] = { now: {}, next: {}, done: {} }; });
  function put(side, tab, unit, x) { var g = flats[side][tab]; (g[unit] = g[unit] || { id: unit, unit: unit, rows: [] }).rows.push(x); }
  checks.forEach(function (c) {
    var x = { id: c.id, c: c }, tab = tabOf(c);
    if (!stages[c.stage]) { stages[c.stage] = lists(); order.push(c.stage); }
    if (isGone(c)) return;
    if (c.term === '追加') extra[tab].push(x);
    all[tab].push(x); stages[c.stage][tab].push(x);
    if (isPub(c)) { pub[tab].push(x); if (leadOf(c).length < 2) return; }
    // 已經有缺失的，戶別裡只列缺失，不重複列項目
    if (c.state !== '有缺失') flatsOf(c, sides).forEach(function (u) { put(u.slice(-1), tab, u, x); });
  });
  faults.forEach(function (f) {
    var x = { id: f.id, f: f }, bad = f.state === '待改善', tab = bad ? 'now' : 'done', c = checkOf(f), at = flatOf(f);
    if (c && isGone(c)) return;
    // 沒改好的缺失列在它的項目裡；沒對到項目的才自己一張卡，免得找不到
    if (!bad || !c) { all[tab].push(x); if (c) stages[c.stage][tab].push(x); }
    if (at.side === FLAT_PUB) { if (!bad || !c || !isPub(c)) pub[tab].push(x); } else put(at.side, tab, at.unit, x);
  });
  // 該處理：有缺失、過了的、快到的、其他；之後：照原本的順序
  function rank(x) { var s = x.f || x.c.state === '有缺失' ? '' : planState(x.c); return x.f || x.c.state === '有缺失' ? 0 : s === 'late' ? 1 : s === 'soon' ? 2 : 3; }
  function when(x) { return x.f ? x.f.again || x.f.found : x.c.date; }
  [all, pub, extra].concat(order.map(function (s) { return stages[s]; })).forEach(function (g) {
    g.now.sort(function (a, b) { var r = rank(a); return r - rank(b) || (r === 1 || r === 2 ? planSort(a.c, b.c) : 0); });
    g.done.sort(function (a, b) { return when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0; });
  });
  function cardsOf(s) {
    var out = lists();
    Object.keys(out).forEach(function (t) {
      var g = flats[s][t]; out[t] = Object.keys(g).map(function (u) { return g[u]; }).sort(function (a, b) { return !/^\d/.test(a.unit) - !/^\d/.test(b.unit) || (a.unit < b.unit ? -1 : 1); });
      out[t].forEach(function (u) { u.rows.sort(function (a, b) { return !a.f - !b.f; }); });
    });
    return out;
  }
  var by = {}; Object.keys(flats).forEach(function (s) { by[s] = cardsOf(s); });
  return { all: all, pub: pub, extra: extra, stages: stages, order: order, sides: sides, flats: by };
}
function sizeOf(items) { return items.reduce(function (n, x) { return n + (x.rows ? x.rows.length : 1); }, 0); }
/* 先處理的 6 項：以後就難查的、預計施作過了還沒確認的、有過期缺失的、其他有缺失的，不夠再補最近一期請款要看的。 */
function firstSix(checks, faults, pays) {
  var out = [], soon = DB.building.soon, bad = badFaults(faults), groups = {};
  function add(x) { if (out.length < PAGE && !out.some(function (y) { return y.id === x.id; })) out.push(x); }
  Object.keys(soon).forEach(function (id) { var c = checks.filter(function (x) { return x.id === id && x.state !== '已確認' && !isGone(x); })[0]; if (c) add({ id: id, c: c, why: soon[id] }); });
  checks.filter(function (c) { return planState(c) === 'late'; }).sort(planSort).forEach(function (c) { add({ id: c.id, c: c }); });
  bad.forEach(function (f) {
    if (checkOf(f) && isGone(checkOf(f))) return;
    var c = checkOf(f), k = c ? c.id : f.id, g = groups[k] = groups[k] || { x: c ? { id: k, c: c } : { id: k, f: f }, late: 0, date: '9999' };
    if (f.plan && f.plan < g.date) g.date = f.plan;
    if (f.plan && daysTo(f.plan) < 0) g.late++;
  });
  Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return !a.late - !b.late || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || b.late - a.late; }).forEach(function (g) { add(g.x); });
  pays.forEach(function (p) {
    var need = p.need.split('、');
    checks.filter(function (c) { return need.indexOf(c.id) >= 0 && c.state !== '已確認' && !isGone(c); }).sort(function (a, b) { return CHECK_ORDER[a.state] - CHECK_ORDER[b.state]; }).forEach(function (c) { add({ id: c.id, c: c }); });
  });
  return out;
}

/* ---------- 卡片 ---------- */
/* 最後一處缺失剛改好，問整項要不要確認。換畫面就不問了。 */
var CHECK_ASK = null;
function confirmCheck(c, button, warn) {
  sendBuild(button, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'confirm' }); }, ['確認做到', c.name]);
}
function askCheck(c) {
  var warn = el('div', {}), yes = el('button', { type: 'button', class: 'go', text: '確認做到', on: { click: function () { confirmCheck(c, yes, warn); } } });
  return el('div', { class: 'job askcheck', role: 'status' }, el('b', { text: '「' + c.name + '」的缺失都改好了，整項要確認做到嗎？' }), warn, el('div', { class: 'actions', style: 'margin-top:12px' }, yes, link('先不要，留在待查', function () { if (busy) return; CHECK_ASK = null; view.scroll = window.scrollY; draw(); })));
}
function checkTag(c) { var n = openBad(c).length; return n ? el('span', { class: 'late', text: n + ' 處沒改好' }) : /late|soon/.test(planState(c)) ? planTag(c) : el('span', { text: c.state }); }
/* x：一筆；opt.stage：已經在這個階段裡，不用再寫。 */
function buildCard(x, opt) {
  if (x.rows) return flatCard(x, opt);
  if (x.f) return card(x.id, el('b', { text: x.f.place || plain(x.f) }), oneLine([x.f.place ? plain(x.f) : '', (checkOf(x.f) || {}).name]), function () { return faultMore(x.f); }, { first: opt.first, done: opt.done, tag: planText(x.f) });
  var c = x.c;
  return card(c.id, el('b', { text: c.name }), oneLine([opt.stage ? '' : c.stage, partCuts(c).map(function (k) { return '已取消 ' + k.what; }).join('；'), x.why || noteOf(c)]), function () {
    var bad = openBad(c);
    return bad.length ? [el('div', { class: 'blines' }, bad.map(function (f) { return faultLine(f, f.place || plain(f), f.place ? plain(f) : ''); })), fold('整項明細', '', function () { return checkBody(c); }, { free: true })] : checkBody(c);
  }, { first: opt.first, done: opt.done, tag: opt.plan ? planTag(c) : checkTag(c) });
}
function oneLine(parts) { return parts.filter(Boolean).map(function (t) { return el('span', { text: t }); }); }
function flatCard(u, opt) {
  var bad = u.rows.filter(function (x) { return x.f; }).length, tab = opt.tab, on = function (s) { return tab === 'now' ? u.rows.filter(function (x) { return x.c && x.c.state === '未到' && planState(x.c) === s; }).length : 0; }, late = on('late'), soon = on('soon'), rest = u.rows.length - bad - late - soon;
  var names = u.rows.map(function (x) { return x.f ? flatOf(x.f).rest || plain(x.f) : x.c.name; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
  var tag = [bad ? el('span', { class: tab === 'now' ? 'late' : null, text: bad + (tab === 'now' ? ' 處沒改好' : ' 處改好') }) : '', late ? el('span', { class: 'late', text: late + ' 項過了還沒確認' }) : '', soon ? el('span', { class: 'soon', text: soon + ' 項快到了' }) : '', rest ? el('span', { text: rest + (tab === 'now' ? ' 項待查' : tab === 'next' ? ' 項未到' : ' 項確認') }) : ''];
  return card(u.id, el('b', { text: u.unit }), oneLine([names.join('、')]), function () {
    return el('div', { class: 'blines' }, u.rows.map(function (x) { var r = x.f && flatOf(x.f).rest; return x.f ? faultLine(x.f, (r ? r + '：' : '') + plain(x.f), '') : checkLine(x.c, u.unit, opt.sides); }));
  }, { first: opt.first, done: opt.done, tag: tag });
}
/* 一處缺失一列：拍照、改好了直接按，點名稱才有備註和還沒好。 */
function faultLine(f, title, sub) {
  var more = el('div', { hidden: true }), warn = el('div', {}), bad = f.state === '待改善', n = photoIds(f.photo).length;
  function open(pics) { if (!more.firstChild) { if (pics) seen().shown['see' + f.id] = 1; more.append.apply(more, faultMore(f, true).filter(Boolean)); more.hidden = false; } else more.hidden = !more.hidden; name.setAttribute('aria-expanded', String(!more.hidden)); }
  var name = el('button', { type: 'button', class: 'stepname', 'aria-expanded': 'false', on: { click: function () { open(); } } }, el('b', { text: title }));
  return el('div', { class: 'bline' }, el('div', { class: 'blinein' }, name, el('p', { class: 'small' }, sub ? sub + '　' : '', planText(f), n ? ['　', link('照片 ' + n + ' 張', function () { open(true); })] : '')),
    el('div', { class: 'lineacts' }, bad ? [shotButton(shotTo_('fault', f, f.place || f.problem), true), fixButton(f, warn)] : backButton(f, warn)), el('div', { class: 'blinemore' }, shotNote('fault:' + f.id, true), warn, more));
}
function reopenFault(f, warn) { sendBuild(null, warn && warn.isConnected ? warn : null, function () { return server('saveFault', f.id, f.stamp, { act: 'reopen' }); }, ['改回待改善', f.place || f.problem]); }
function backButton(f, warn) { return link('改回待改善', function () { reopenFault(f, warn); }); }
function fixButton(f, warn) {
  var btn = el('button', { type: 'button', class: 'go line', text: '改好了', on: { click: function () {
    sendBuild(btn, warn, function () { return server('saveFault', f.id, f.stamp, { act: 'fixed' }); }, ['改好了', f.place || f.problem], function (out) {
      if (out.checks.length) { CHECK_ASK = String(out.checks[0][0]); draw(); var a = main.querySelector('.askcheck'); if (a) a.scrollIntoView({ block: 'center' }); return true; }
    });
  } } });
  return btn;
}
/* 缺失的明細。inline：在列裡打開，改好了和拍照已經在上面。 */
function faultMore(f, inline) {
  var bad = f.state === '待改善', c = checkOf(f), form = el('div', {}), warn = el('div', {}), to = shotTo_('fault', f, f.place || f.problem), acts = el('div', { class: 'actions acts' });
  var wait = el('button', { type: 'button', class: inline ? 'link' : 'go line', text: '還沒好', on: { click: function () {
    var note = el('textarea', { rows: 2, maxlength: 300, placeholder: '可以不填' }), pick = nextDate(7), save = el('button', { type: 'button', class: 'go', text: '存起來' });
    save.addEventListener('click', function () { sendBuild(save, warn, function () { return server('saveFault', f.id, f.stamp, { act: 'wait', note: note.value, date: pick.value() }); }, ['還沒好', f.place || f.problem]); });
    acts.hidden = true;
    form.append(el('div', { class: 'todoform' }, el('label', {}, '現在的狀況', note), el('div', { class: 'lab', text: '改成什麼時候要好' }), pick.node, el('div', { class: 'actions' }, save, link('取消', function () { form.textContent = ''; acts.hidden = false; }))));
    note.focus();
  } } });
  acts.append.apply(acts, (bad ? (inline ? [] : [fixButton(f, warn), shotButton(to, true)]).concat(wait, shotButton(to, false)) : (inline ? [] : [backButton(f, warn)]).concat(shotButton(to, false))));
  return [fact('問題', f.problem), fact('項目', c ? link(c.name, function () { openCheck(c); }) : '沒對到查核項目'), fact('發現', f.found ? shortDate(f.found) : ''), fact('來源', f.from), f.note ? el('div', { class: 'story', text: f.note }) : '',
    picsLine('fault', f), form, warn, acts, inline ? '' : shotNote('fault:' + f.id, true)];
}
/* 戶別裡的查核項目：可能好幾戶一起，不能在單一戶確認。 */
function checkLine(c, unit, sides) {
  var others = flatsOf(c, sides).filter(function (u) { return u !== unit; });
  return el('div', { class: 'bline' }, el('div', { class: 'blinein' }, el('b', { text: c.name }), el('p', { class: 'small', text: c.state + (planState(c) ? '　預計 ' + planOf(c.plan).text : '') + (noteOf(c) ? '　' + noteOf(c) : '') }), others.length ? el('p', { class: 'small', text: '這項和 ' + others.join('、') + ' 一起確認' }) : ''),
    el('div', { class: 'lineacts' }, c.state === '已確認' ? '' : shotButton(shotTo_('check', c, c.name), true), el('button', { type: 'button', class: 'go line', text: '看整項', on: { click: function () { openCheck(c); } } })), el('div', { class: 'blinemore' }, shotNote('check:' + c.id, true)));
}
function buildHome(pid) { var k = 'building|' + pid + '|home'; return SEEN[k] = SEEN[k] || { tab: 'now' }; }
/* 到它的施工階段，翻到那一頁、打開那張卡。 */
function openCheck(c) {
  if (busy) return;
  var tab = tabOf(c), at = 's:' + c.stage, g = sortBuild(DB.building.checks.filter(function (x) { return x.pid === c.pid; }), DB.building.faults.filter(function (x) { return x.pid === c.pid; })).stages[c.stage][tab];
  buildHome(c.pid).tab = tab; SEEN[['building', c.pid, at].join('|')] = { open: null, card: c.id, shown: {} };
  SEEN[['building', c.pid, at].join('|')].shown[tab] = Math.floor(g.map(function (x) { return x.id; }).indexOf(c.id) / PAGE) + 1;
  go({ name: 'building', id: c.pid, tab: at });
  var d = main.querySelector('.taskcard[open]'); if (d) d.scrollIntoView({ block: 'center' });
}
function checkBody(c) {
  var warn = el('div', {}), form = el('div', {}), bad = openBad(c), done = faultsOf(c.id).filter(function (f) { return f.state !== '待改善'; }), to = shotTo_('check', c, c.name), acts = el('div', { class: 'actions acts' }), basis = el('div', { hidden: true }, fact('依據', c.basis), fact('請款', c.term));
  var yes = el('button', { type: 'button', class: 'go', text: '確認做到', on: { click: function () { confirmCheck(c, yes, warn); } } });
  var fault = el('button', { type: 'button', class: 'go line', text: bad.length ? '再加一處缺失' : '有缺失', on: { click: function () { acts.hidden = true; form.append(faultForm(c, warn, function () { form.textContent = warn.textContent = ''; acts.hidden = false; })); form.querySelector('input').focus(); } } });
  var why = c.basis || c.term ? link('依據', function () { basis.hidden = !basis.hidden; why.setAttribute('aria-expanded', String(!basis.hidden)); }) : '';
  var plan = c.state === '已確認' ? '' : el('div', { class: 'planbox' }, el('span', { class: 'small', text: '預計施作' }), el('span', { class: 'planat', text: planOf(c.plan) ? planOf(c.plan).text : '還沒填' }), planButton(c, function () { plan.hidden = true; show(planForm)(); }));
  function show(make) { return function () { acts.hidden = true; form.append(make(c, warn, function () { form.textContent = warn.textContent = ''; acts.hidden = false; if (plan) plan.hidden = false; })); }; }
  var drop = c.state !== '已確認' ? link('取消不做', show(cutForm)) : '', edit = c.kind === '自己加的' ? link('改內容', show(function (c, w, close) { return checkForm({ item: c, pid: c.pid, warn: w, close: close }); })) : '';
  if (drop) drop.classList.add('late');
  if (why) { why.className = 'link off'; why.setAttribute('aria-expanded', 'false'); }
  acts.append.apply(acts, [c.state !== '已確認' && !bad.length ? yes : '', fault, shotButton(to, true), shotButton(to, false), edit, drop, why].filter(Boolean));
  return [fact('應做到', c.should), fact('目前', noteOf(c)), el('div', {}, partCuts(c).map(function (k) { return cutPart(c, k, warn); })), c.date ? fact('確認日期', slash(c.date)) : '', picsLine('check', c), bad.length ? el('p', { class: 'late', text: '還有 ' + bad.length + ' 處缺失沒改好，改好才能確認。' }) : '',
    plan || (planOf(c.plan) ? fact('預計施作', planOf(c.plan).text) : ''), form, warn, acts, basis, shotNote('check:' + c.id, true),
    c.state === '已確認' ? link('改回待查', function () { sendBuild(null, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'reopen' }); }, ['改回待查', c.name]); }) : '',
    done.length ? fold('已改善的缺失', done.length + ' 處', function () { return paged(done, 'ok' + c.id, function (f) { return faultLine(f, f.place || plain(f), f.place ? plain(f) : ''); }, 'blines'); }, { free: true }) : ''];
}
/* unit：從那一戶按的，戶別自動帶，只要寫戶內的哪裡。 */
function faultForm(c, warn, close, unit) {
  // 存之前拍的先放著，存好就跟著歸到這處缺失
  var shots = [], count = el('span', { class: 'small', role: 'status' }), to = { label: '這處缺失', take: function (files) { shots = shots.concat(files); count.textContent = '拍了 ' + shots.length + ' 張，存好就會上傳'; } };
  var place = el('input', { type: 'text', maxlength: unit ? 50 : 60, placeholder: unit ? '可以不填，例如：主臥靠窗' : '例如：3A 陽台' }), problem = el('textarea', { rows: 2, maxlength: 300, placeholder: '例如：磁磚邊緣破損' }), pick = nextDate(7), save = el('button', { type: 'button', class: 'go', text: '登記缺失' });
  function at() { return unit ? (unit + ' ' + place.value.trim()).trim() : place.value; }
  save.addEventListener('click', function () { sendBuild(save, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'fault', place: at(), problem: problem.value, date: pick.value() }).then(function (out) { takeShots({ kind: 'fault', item: String(out.faults[0][0]), label: at() || problem.value }, shots); return out; }); }, ['登記缺失', c.name]); });
  return el('div', { class: 'todoform' }, el('label', {}, unit ? unit + ' 的哪裡' : '戶別或位置', el('br'), place), el('label', { style: 'margin-top:12px' }, '哪裡有問題', problem), el('div', { class: 'actions', style: 'margin-top:12px' }, shotButton(to, true), shotButton(to, false), count), el('div', { class: 'lab', text: '什麼時候要改好' }), pick.node, el('div', { class: 'actions' }, save, link('取消', close)));
}
/* 部分取消的一筆，可以恢復。 */
function cutPart(c, k, warn) {
  return el('p', { class: 'fact cutpart' }, el('span', { text: '已取消' }), el('b', { text: k.what }), '　' + cutText(k) + '　', link('恢復這部分', function () { sendBuild(null, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'restore', line: k.line }); }, ['恢復 ' + k.what, c.name]); }));
}
function cutText(k) { return [shortDate(k.date) + (k.part ? '' : ' ' + k.word), k.why, k.signed ? k.paid ? '錢處理好了' : k.money : '只報過價'].filter(Boolean).join('　'); }
/* 一排可以點的選項。many：可以選好幾個，picked 是選到的。keep：再點一次不會取消。 */
function chips(label, options, picked, many, changed, keep) {
  return el('div', { class: 'tabs', role: 'group', 'aria-label': label }, options.map(function (o) {
    var b = el('button', { type: 'button', 'aria-pressed': String(picked.has(o)), text: o, on: { click: function () {
      var on = keep || !picked.has(o); if (!many) picked.clear();
      if (on) picked.add(o); else picked.delete(o);
      [].forEach.call(b.parentNode.children, function (x) { x.setAttribute('aria-pressed', String(picked.has(x.textContent))); });
      if (changed) changed();
    } } });
    return b;
  }));
}
function cutForm(c, warn, close) {
  var ALL = '整項不做', PART = '只取消一部分', ASKED = '只有問過、報過價', SIGNED = '合約有，或已經叫他做', MONEY = { '要扣': '要扣錢', '不用扣': '不用扣', '還不確定': '還不確定' };
  var much = new Set([ALL]), step = new Set(), money = new Set(), flats = new Set(), bad = openBad(c).length;
  var units = flatsOf(c, sidesOf(DB.building.checks.filter(function (x) { return x.pid === c.pid; }), DB.building.faults.filter(function (f) { return f.pid === c.pid; })));
  var part = el('input', { type: 'text', maxlength: 100, placeholder: '例如：只取消次浴，主浴照做' }), why = el('input', { type: 'text', maxlength: 200, placeholder: '可以不填' }), save = el('button', { type: 'button', class: 'go', text: '確定取消' });
  var some = el('div', { hidden: true }, units.length ? [el('div', { class: 'lab', text: '取消哪幾戶（可以多選）' }), chips('取消哪幾戶', units, flats, true)] : '', el('label', {}, units.length ? '或寫取消哪一部分' : '取消哪一部分', part));
  var pay = el('div', { hidden: true }, el('div', { class: 'lab', text: '要跟營造扣錢嗎' }), chips('要跟營造扣錢嗎', Object.keys(MONEY), money)), tip = el('p', { class: 'small' }), hide = el('p', { class: 'late', text: bad ? '還有 ' + bad + ' 處缺失沒改好，會一起收起來；恢復時一起回來。' : '' });
  function redo() {
    some.hidden = !much.has(PART); pay.hidden = !step.has(SIGNED); hide.hidden = !bad || !much.has(ALL); warn.textContent = '';
    tip.textContent = step.has(ASKED) ? (c.basis ? '報價會留著：' + c.basis + '。' : '') + '沒叫他做，所以不問扣錢。' : '';
  }
  function no(text) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: text })); }
  save.addEventListener('click', function () {
    var all = much.has(ALL), list = Array.from(flats).sort();
    if (!much.size) { no('請選要取消多少。'); return; }
    if (!all && !list.length && !part.value.trim()) { no('請選哪幾戶，或寫取消哪一部分。'); return; }
    if (!all && units.length && list.length === units.length && !part.value.trim()) { no('每一戶都選了。整項都不做，請選「整項不做」。'); return; }
    if (!step.size) { no('請選本來到哪一步。'); return; }
    if (step.has(SIGNED) && !money.size) { no('請選要不要扣錢。'); return; }
    sendBuild(save, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'cancel', all: all, flats: all ? [] : list, part: all ? '' : part.value, step: step.has(SIGNED) ? 'signed' : 'asked', money: MONEY[Array.from(money)[0]] || '', why: why.value }); }, [all ? '取消不做' : '取消一部分', c.name]);
  });
  redo();
  return el('div', { class: 'todoform cutform' }, el('div', { class: 'lab', text: '要取消多少' }), chips('要取消多少', [ALL, PART], much, false, redo), some, el('div', { class: 'lab', text: '本來到哪一步' }), chips('本來到哪一步', [ASKED, SIGNED], step, false, redo), pay, el('label', {}, '為什麼不做', why), tip, hide, el('div', { class: 'actions' }, save, link('先不要', close)));
}
/* 每個清單最下面的「已取消」。原本的依據和金額留著，點名稱看。 */
function goneFold(list, home) {
  if (!list.length) return '';
  return el('div', { class: 'gone' }, fold('已取消 ' + list.length + ' 項', '', function () { return paged(list, 'gone', function (c) { return goneLine(c, home); }, 'blines'); }, { free: true, open: !!home.gone }));
}
function goneLine(c, home) {
  var warn = el('div', {}), more = el('div', { hidden: true }), k = cutsOf(c).filter(function (x) { return !x.part && !x.back; }).pop(), bad = openBad(c).length;
  var name = el('button', { type: 'button', class: 'stepname', 'aria-expanded': 'false', on: { click: function () {
    if (!more.firstChild) more.append.apply(more, [fact('應做到', c.should), fact('目前', noteOf(c)), fact('階段', c.stage), fact('依據', c.basis), fact('請款', c.term), bad ? fact('缺失', bad + ' 處沒改好，先收著') : '', picsLine('check', c)].filter(Boolean));
    more.hidden = !more.hidden; name.setAttribute('aria-expanded', String(!more.hidden));
  } } }, el('s', { text: c.name }));
  var back = el('button', { type: 'button', class: 'go line', text: '恢復', 'aria-label': '恢復：' + c.name, on: { click: function () { home.gone = true; sendBuild(back, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'restore' }); }, ['恢復', c.name]); } } });
  return el('div', { class: 'bline' }, el('div', { class: 'blinein' }, name, el('p', { class: 'small', text: k ? cutText(k) : '' })), el('div', { class: 'lineacts' }, back), el('div', { class: 'blinemore' }, warn, more));
}
/* 請款最上面：取消了、還沒扣錢的。只提醒。 */
function unpaidLine(x) {
  var warn = el('div', {}), c = x.c;
  function done(b, no) { buildHome(c.pid).owe = true; sendBuild(b, warn, function () { return server('saveCheck', c.id, c.stamp, { act: 'paid', line: x.k.line, no: no }); }, [no ? '不用扣錢' : '扣好了', c.name]); }
  var yes = el('button', { type: 'button', class: 'go line', text: '扣好了', on: { click: function () { done(yes, false); } } });
  return el('div', { class: 'bline' }, el('div', { class: 'blinein' }, el('b', { text: c.name + (x.k.part ? '：' + x.k.what : '') }), el('p', { class: 'small', text: cutText(x.k) })), el('div', { class: 'lineacts' }, yes, x.k.money === '還不確定' ? link('不用扣', function () { done(null, true); }) : ''), el('div', { class: 'blinemore' }, warn));
}
/* 占合約總價的幾 %，最多兩位小數；加總一律用金額算，不用表上的 % 加。 */
function pct(n, all) { return all ? String(Math.round(n / all * 1e4) / 100) + '%' : ''; }
function payRate(p, all) { var r = parseFloat(p.rate); return isFinite(r) ? String(Math.round(r * 100) / 100) + '%' : pct(Number(p.total), all); }
/* 請款：全部期別。沒付的排前面，付過的收起來。狀態和日期有「建案」權限的都能改，金額和 % 不能改。
   付款日寫在備註最前面：付款日 2026-01-30、預計付款日 2027-01-05，格式和後台 building.gs 的 PAY_LEAD 一樣。 */
var PAY_STATES = ['已付', '預計', '未付', '待確認'];
function payState(p) { return { '未到': '未付', '推估已付': '待確認' }[p.state] || p.state; }
function payIso(p) { var m = /^(?:預計)?付款日 (\d{4}-\d\d-\d\d)/.exec(p.note); return m ? m[1] : ''; }
function payDay(p) { var d = payIso(p).split('-'); return d.length === 3 ? d[0] + '/' + Number(d[1]) + '/' + Number(d[2]) : ''; }
function payPage(box, all, checks) {
  function sum(list) { return list.reduce(function (n, p) { return n + (Number(p.total) || 0); }, 0); }
  function no(p) { var m = /\d+/.exec(p.term); return m ? Number(m[0]) : 0; }
  if (!all.length) { box.append(el('p', { text: '還沒有付款表。' })); return; }
  all = all.slice().sort(function (a, b) { return no(a) - no(b); });
  var total = sum(all), of = function (k) { return all.filter(function (p) { return k.indexOf(payState(p)) >= 0; }); }, paid = of(['已付']), wait = of(['預計', '未付']), ask = of(['待確認']), nums = all.map(no), gap = [];
  for (var i = 1; i < nums[nums.length - 1]; i++) if (nums.indexOf(i) < 0) gap.push(i);
  function cell(label, list) { return el('div', {}, el('span', { text: label }), el('b', { text: pct(sum(list), total) }), el('span', { text: fmt(sum(list), 0) + ' 元' })); }
  function rows(list) { return el('div', { class: 'rows' }, list.map(function (x) { return payRow(x, checks, total); })); }
  box.append(el('div', { class: 'paysum' + (ask.length ? ' four' : '') }, cell('已付', paid), ask.length ? cell('待確認', ask) : '', cell('還沒付', wait), cell('合約總價', all)));
  if (ask.length) box.append(el('p', { class: 'small', text: '已付只算確定付過的。待確認的 ' + ask.length + ' 期還不知道付了沒，沒有算進去。' }));
  if (wait.length) box.append(el('h3', { text: '還沒付 ' + wait.length + ' 期' }), rows(wait));
  if (ask.length) box.append(el('h3', { text: '待確認 ' + ask.length + ' 期' }), rows(ask));
  if (gap.length) {
    var rates = all.reduce(function (n, p) { return n + (parseFloat(p.rate) || 0); }, 0), whole = Math.abs(rates - 100) < 0.01;
    box.append(el('p', { class: whole ? 'small' : 'warn', text: whole ? '合約沒有第 ' + gap.join('、') + ' 期，其他期加起來就是 100%。' : '付款表少了第 ' + gap.join('、') + ' 期，要對合約。' }));
  }
  if (paid.length) box.append(el('div', { class: 'gone paid' }, fold('已付 ' + paid.length + ' 期', '', function () { var home = buildHome(paid[0].pid); home.paid = true; return rows(paid); }, { free: true, open: !!buildHome(paid[0].pid).paid })));
}
function payRow(p, checks, total) {
  var need = p.need.split('、').filter(Boolean).map(function (id) { return checks.filter(function (c) { return c.id === id && !isGone(c); })[0]; }).filter(Boolean), left = need.filter(function (c) { return c.state !== '已確認'; }).sort(function (a, b) { return CHECK_ORDER[a.state] - CHECK_ORDER[b.state]; });
  var state = payState(p), day = payDay(p), when = state === '預計' ? '預計 ' + day : state === '已付' ? day ? day + ' 付' : '已付，沒有日期' : state;
  return fold(p.term + '　' + p.stage, [el('span', { class: 'what', text: fmt(p.total, 0) + ' 元　' + payRate(p, total) }), el('span', { class: state === '預計' && daysTo(payIso(p)) < 0 ? 'late' : null, text: when }), left.length && state !== '已付' ? el('span', { text: '還有 ' + left.length + ' 項沒確認' }) : ''], function () {
    var warn = el('div', {}), form = el('div', {}), btn = el('button', { type: 'button', class: 'go line', text: '改狀態或日期', on: { click: function () { btn.hidden = true; form.append(payForm(p, warn, function () { form.textContent = warn.textContent = ''; btn.hidden = false; })); form.querySelector('select').focus(); } } });
    return [p.note ? el('p', { class: 'small', text: p.note }) : '', el('div', { class: 'actions' }, btn), form, warn, left.length ? [el('p', { text: '這一期要看的還有 ' + left.length + ' 項沒確認：' }), slim(left, function (c) { return buildCard({ id: c.id, c: c }, {}); })] : need.length ? el('p', { class: 'small', text: '這一期要看的 ' + need.length + ' 項都確認了。' }) : ''].reduce(function (a, x) { return a.concat(x); }, []);
  });
}
function payForm(p, warn, close) {
  var day = el('input', { type: 'date', value: payIso(p) }), at = el('label', { class: 'leadday' }, el('span', {}), day), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  var kind = dropDown('狀態', PAY_STATES.map(function (s) { return [s, s]; }), payState(p), redo); day.value = payIso(p);
  function redo() { at.hidden = kind.value !== '已付' && kind.value !== '預計'; at.firstChild.textContent = kind.value === '預計' ? '預計哪天付' : '哪天付的（不知道可以先空著）'; warn.textContent = ''; if (kind.value === '已付') day.max = iso(new Date()); else day.removeAttribute('max'); }
  redo();
  save.addEventListener('click', function () {
    var d = at.hidden ? '' : day.value, bad = kind.value === '預計' && !d ? '請選預計哪天付。' : kind.value === '已付' && d > iso(new Date()) ? '付款日還沒到，請選「預計」。' : kind.value === p.state && d === payIso(p) ? '沒有改。' : '';
    if (bad) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: bad })); return; }
    sendBuild(save, warn, function () { return server('savePay', p.id, p.stamp, { state: kind.value, day: d }); }, ['請款改成' + kind.value, p.term]);
  });
  return el('div', { class: 'todoform cutform' }, el('label', {}, '狀態', kind), at, el('div', { class: 'actions' }, save, link('先不要', close)));
}
/* 工程的清單不換頁：一筆一行，點了才展開。超過 6 筆又跨階段的，先照施工階段收合，一次開一個階段。 */
function slim(items, make) { return el('div', { class: 'cards2 slim' }, items.map(make)); }
function stageOf(x) { var c = x.c || (x.f ? checkOf(x.f) : null); return c ? c.stage : '沒對到項目'; }
function workList(items, make, order) {
  var by = {}, names = []; items.forEach(function (x) { var s = stageOf(x); if (!by[s]) { by[s] = []; names.push(s); } by[s].push(x); });
  if (items.length <= PAGE || names.length < 2) return slim(items, make);
  names.sort(function (a, b) { return (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99); });
  return el('div', { class: 'stagelist' }, names.map(function (s) {
    var bad = by[s].filter(function (x) { return x.f ? x.f.state === '待改善' : openBad(x.c).length; }).length;
    return fold(s, [bad ? el('span', { class: 'late', text: bad + ' 項有缺失' }) : '', el('span', { text: by[s].length + ' 項' })], function () { return slim(by[s], make); });
  }));
}
/* ---------- 照樓層查：現場一層一層、一戶一戶看。只認紀錄裡寫的戶別，看不出來的放「沒標戶別」。 ---------- */
var FLOOR_NAMES = { RF: '頂樓', PUB: FLAT_PUB, ALL: '整棟', NONE: FLAT_NONE };
/* 一筆要列在哪幾格：3A、3*（3 樓的樓梯、電梯、沒寫戶別的）、RF、PUB、ALL、NONE。 */
function spotsOf(x, sides) {
  if (x.f) {
    var at = flatOf(x.f), p = x.f.place.normalize('NFKC').toUpperCase(), n = /^([1-9])F/.exec(p);
    return [/^[1-9][A-Z]$/.test(at.unit) ? at.unit : n ? n[1] + '*' : /屋頂|頂樓|女兒牆|^RF/.test(p) ? 'RF' : at.side === FLAT_PUB ? 'PUB' : 'NONE'];
  }
  var c = x.c, units = flatsOf(c, sides), named = flatsOf(Object.assign({}, c, { now: '' }), sides);
  if (isPub(c)) return [c.stage === '屋頂' ? 'RF' : 'PUB'].concat(leadOf(c).filter(function (u) { return /^\d/.test(u); }));
  // 名稱或應做到有寫戶別的，只列那幾戶；只在紀錄裡提到的，整棟也要看得到
  return named.length ? units : units.concat('ALL');
}
function floorMap(checks, faults, sides, units) {
  var map = {}; function at(k) { return map[k] = map[k] || lists(); }
  units.forEach(at); ['RF', 'PUB', 'ALL', 'NONE'].forEach(at);
  faults.forEach(function (f) { var c = checkOf(f), x = { id: f.id, f: f }; if (!(c && isGone(c))) spotsOf(x, sides).forEach(function (k) { at(k)[f.state === '待改善' ? 'now' : 'done'].push(x); }); });
  // 有缺失的項目，缺失已經一處一處列了，不重複列項目
  checks.forEach(function (c) { if (!isGone(c) && !openBad(c).length) spotsOf({ c: c }, sides).forEach(function (k) { at(k)[tabOf(c)].push({ id: c.id, c: c }); }); });
  return map;
}
/* ---------- 每一戶各自打勾 ----------
   按了馬上換畫面，存檔在後面自己送。收訊不好就先留在這台手機，之後自動再送，網頁關掉也不會不見。 */
var TICKS = null, TICK_BAD = '', ticking = false, tickWait = 0, TICK_KEY = 'landquery-test-each';
function ticks() {
  if (TICKS) return TICKS;
  try { var kept = JSON.parse(localStorage.getItem(TICK_KEY) || 'null'); TICKS = kept && kept.who === shotOwner() ? kept.list : {}; } catch (e) { TICKS = {}; }
  if (Object.keys(TICKS).length) sendTicks(0);
  return TICKS;
}
function keepTicks() { try { localStorage.setItem(TICK_KEY, JSON.stringify({ who: shotOwner(), list: TICKS })); } catch (e) { /* 無痕視窗存不進去，就只留在這一頁 */ } }
function sendTicks(delay) { clearTimeout(tickWait); tickWait = setTimeout(flushTicks, delay); }
function flushTicks() {
  var ids = Object.keys(ticks()).slice(0, 60); if (ticking || !ids.length || !DB) return;
  var sent = ids.map(function (id) { return TICKS[id]; }); ticking = true; paintTicks();
  inLine(function () { return server('setUnits', sent); }).then(function (out) {
    TICK_BAD = ''; readEach(DB.building.each, out.each);
    // 送出去以後又改過的，留著等下一次送
    ids.forEach(function (id, i) { if (TICKS[id] === sent[i]) delete TICKS[id]; });
    if (out.skip.length) toast('有 ' + out.skip.length + ' 項沒有存，重新整理再看一次。');
    ticking = false; keepTicks(); paintTicks(); if (Object.keys(TICKS).length) sendTicks(300);
  }, function (e) { ticking = false; TICK_BAD = reason(e); paintTicks(); });
}
window.addEventListener('online', function () { if (DB && TICKS && Object.keys(TICKS).length) sendTicks(500); });
function tickNote() { var n = el('div', { class: 'shotnote', role: 'status', 'data-ticks': '' }); fillTicks(n); return n; }
function fillTicks(n) {
  var left = Object.keys(ticks()).length; n.textContent = '';
  if (left && TICK_BAD) n.append(el('span', { class: 'late', text: left + ' 項還沒存到，先留在這台裝置：' + TICK_BAD }), link('再試一次', function () { TICK_BAD = ''; sendTicks(0); }));
  else if (left) n.append(el('span', { text: '正在存 ' + left + ' 項…' }));
  n.hidden = !left;
}
function paintTicks() { document.querySelectorAll('[data-ticks]').forEach(fillTicks); }
function unitBad(c, unit) { return openBad(c).filter(function (f) { return flatOf(f).unit === unit; }); }
/* 這一戶這一項看過了沒：bad 有缺失、all 整項確認了、yes 可以、none 沒有這項、空的＝還沒看。缺失改好以後要重新看過才算。 */
function unitState(c, unit) {
  if (unitBad(c, unit).length) return 'bad';
  if (c.state === '已確認') return 'all';
  var id = c.id + '-' + unit, t = ticks()[id] || DB.building.each[id];
  if (!t || !t.state) return '';
  if (t.state === '沒有') return 'none';
  return faultsOf(c.id).some(function (f) { return f.again > t.day && flatOf(f).unit === unit; }) ? '' : 'yes';
}
function eachDef(pid) { var d = DB.building.eachOf[pid]; return d ? { units: d.units, groups: d.groups.map(function (g) { return [g[0], g[1].map(function (id) { return DB.building.checks.filter(function (c) { return c.id === id && !isGone(c); })[0]; }).filter(Boolean)]; }) } : null; }
function unitDone(list, unit) { return list.filter(function (c) { return /all|yes|none/.test(unitState(c, unit)); }).length; }
function unitsOk(c, units) { return c.state !== '已確認' && !openBad(c).length && units.every(function (u) { return /yes|none/.test(unitState(c, u)); }) && units.some(function (u) { return unitState(c, u) === 'yes'; }); }
/* 一戶裡的一項：可以、有問題。點名稱看要做到什麼，也在那裡改。 */
function unitRow(c, unit, units, changed) {
  var now = unitState(c, unit), bad = unitBad(c, unit), id = c.id + '-' + unit, saved = ticks()[id] || DB.building.each[id] || {}, warn = el('div', {}), form = el('div', {}), more = el('div', { hidden: true }), side = el('div', { class: 'lineacts' }), row;
  function set(state) { ticks()[id] = { check: c.id, unit: unit, state: state, day: iso(new Date()) }; TICK_BAD = ''; keepTicks(); sendTicks(900); paintTicks(); var next = unitRow(c, unit, units, changed); row.replaceWith(next); changed(); var b = next.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
  function wrong() { side.hidden = true; more.hidden = true; form.textContent = ''; form.append(faultForm(c, warn, function () { form.textContent = warn.textContent = ''; side.hidden = false; }, unit)); form.querySelector('input,textarea').focus(); }
  function yes() { return el('button', { type: 'button', class: 'go', text: '可以', 'aria-label': c.name + '：可以', on: { click: function () { set('可以'); } } }); }
  function no() { return el('button', { type: 'button', class: 'go line wrong', text: '有問題', 'aria-label': c.name + '：有問題', on: { click: wrong } }); }
  var later = !now && c.state === '未到';
  side.append.apply(side, now === 'bad' ? [el('span', { class: 'late', text: bad.length + ' 處缺失' })] : now === 'all' ? [el('span', { class: 'okay', text: '✓ 整項確認了' })] : now === 'yes' ? [el('span', { class: 'okay', text: '✓ ' + shortDate(saved.day) + (saved.who ? ' ' + saved.who : '') })] : now === 'none' ? [el('span', { class: 'small', text: '這戶沒有' })] : later ? [el('span', { class: 'small', text: '還沒施作' })] : [yes(), no()]);
  var name = el('button', { type: 'button', class: 'stepname', 'aria-expanded': 'false', on: { click: function () {
    if (!more.firstChild) more.append.apply(more, [fact('應做到', c.should), fact('目前', noteOf(c))].concat(bad.map(function (f) { return faultLine(f, flatOf(f).rest || plain(f), flatOf(f).rest ? plain(f) : ''); }), el('div', { class: 'actions' }, later ? [yes(), no()] : now === 'bad' || now === 'yes' || now === 'none' || now === 'all' ? el('button', { type: 'button', class: 'go line', text: now === 'bad' ? '再加一處缺失' : '有問題', on: { click: wrong } }) : '', now === 'yes' || now === 'none' ? link('改回還沒看', function () { set(''); }) : !now ? link('這一戶沒有這項', function () { set('沒有'); }) : '', link('看整項', function () { openCheck(c); }))).filter(Boolean));
    more.hidden = !more.hidden; name.setAttribute('aria-expanded', String(!more.hidden));
  } } }, el('b', { text: c.name }));
  row = el('div', { class: 'unitrow' + (later ? ' later' : '') }, name, side, el('div', { class: 'blinemore' }, more, form, warn, unitsOk(c, units) ? allOk(c, units.length) : ''));
  return row;
}
function allOk(c, n) {
  var warn = el('div', {}), yes = el('button', { type: 'button', class: 'go', text: '確認做到', on: { click: function () { confirmCheck(c, yes, warn); } } });
  return el('div', { class: 'allok', role: 'status' }, el('b', { text: n + ' 戶都看過了，「' + c.name + '」整項要確認做到嗎？' }), warn, el('div', { class: 'actions' }, yes));
}
/* 各戶總覽；點一戶進去看。spot 是空的就是總覽。 */
function showFloors(body, pid, checks, faults, g, spot, open) {
  var def = eachDef(pid), units = def ? def.units : unitsOf(pid), map = floorMap(checks, faults, g.sides, units), mine = def ? [].concat.apply([], def.groups.map(function (x) { return x[1]; })) : [], ids = mine.map(function (c) { return c.id; });
  // 已經在 4 組裡的，下面不重複列
  if (def) Object.keys(map).forEach(function (k) { var one = units.indexOf(k) >= 0; ['now', 'next', 'done'].forEach(function (t) { map[k][t] = map[k][t].filter(function (x) { return x.c ? ids.indexOf(x.c.id) < 0 : !(one && t === 'now' && ids.indexOf(x.f.check) >= 0); }); }); });
  function name(k) { return FLOOR_NAMES[k] || (k.charAt(1) === '*' ? k.charAt(0) + 'F 其他' : k); }
  function bads(u) { return badFaults(faults).filter(function (f) { return flatOf(f).unit === u && !(checkOf(f) && isGone(checkOf(f))); }).length; }
  var flats = Object.keys(map).filter(function (k) { return /^\d[A-Z]$/.test(k); }).sort(), rest = Object.keys(map).filter(function (k) { return /^\d\*$/.test(k); }).sort().concat(['RF', 'PUB', 'ALL', 'NONE']), walk = flats.concat(rest);
  body.append(tickNote());
  if (walk.indexOf(spot) < 0) {
    var letters = flats.map(function (u) { return u.charAt(1); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(), nums = flats.map(function (u) { return u.charAt(0); }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    body.append(el('div', { class: 'inside' }, el('h2', { text: '照樓層查' }), el('span', { class: 'small', text: def ? '每戶 ' + mine.length + ' 項' : '' })));
    body.append(el('div', { class: 'flats', style: '--n:' + letters.length }, [].concat.apply([], nums.map(function (n) {
      return [el('b', { text: n + 'F' })].concat(letters.map(function (l) {
        var u = n + l; if (flats.indexOf(u) < 0) return el('span', {});
        var done = unitDone(mine, u), bad = bads(u), all = def && done === mine.length;
        return el('button', { type: 'button', class: 'flat', on: { click: function () { open('f:' + u); } } }, el('b', { text: u }), def ? el('span', { class: all ? 'okay' : null, text: all ? '看完了' : done + '／' + mine.length }) : el('span', { text: map[u].now.length + ' 項' }), bad ? el('span', { class: 'late', text: '缺 ' + bad }) : '', def ? el('i', {}, el('i', { style: 'width:' + Math.round(done / mine.length * 100) + '%' })) : '');
      }));
    }))));
    body.append(el('h3', { text: '不在戶別裡的' }), el('div', { class: 'spots' }, rest.map(function (k) { return el('button', { type: 'button', on: { click: function () { open('f:' + k); } } }, el('span', { text: name(k) }), ' ', el('span', { class: 'count', text: String(map[k].now.length) })); })));
    return;
  }
  var here = map[spot], one = def && units.indexOf(spot) >= 0, count = el('span', { class: 'small' }), hints = [];
  function redo() {
    var bad = bads(spot); count.textContent = '';
    if (one) count.append('看過 ' + unitDone(mine, spot) + '／' + mine.length, bad ? '　' : '', bad ? el('b', { class: 'late', text: bad + ' 處缺失' }) : '');
    else count.append(here.now.length ? '該處理 ' + here.now.length + ' 項' : '沒有要處理的');
    hints.forEach(function (h) { h(); });
  }
  body.append(el('div', { class: 'actions back' }, link('‹ 各戶', function () { open('floor'); })), el('div', { class: 'inside' }, el('h2', { text: name(spot) }), count));
  if (one) {
    // 先開還沒看完的那一組
    var first = def.groups.filter(function (x) { return unitDone(x[1], spot) < x[1].length; })[0];
    body.append(el('div', { class: 'stagelist' }, def.groups.filter(function (x) { return x[1].length; }).map(function (x) {
      var done = el('span', {}), late = el('span', { class: 'late' });
      hints.push(function () { var n = x[1].filter(function (c) { return unitState(c, spot) === 'bad'; }).length; done.textContent = '看過 ' + unitDone(x[1], spot) + '／' + x[1].length; late.textContent = n ? n + ' 項有缺失' : ''; });
      return fold(x[0], [late, done], function () { return el('div', { class: 'unitrows' }, x[1].map(function (c) { return unitRow(c, spot, units, redo); })); }, { open: x === first });
    })));
  }
  function row(done) {
    return function (x) {
      if (x.f) { var r = flatOf(x.f).rest || (/^\d[A-Z]$/.test(spot) ? '' : x.f.place); return card(x.id, el('b', { text: r || plain(x.f) }), oneLine([r ? plain(x.f) : (checkOf(x.f) || {}).name]), function () { return faultMore(x.f); }, { done: done, tag: planText(x.f) }); }
      var others = /^\d/.test(spot) ? spotsOf(x, g.sides).filter(function (k) { return k !== spot; }) : [];
      return others.length ? card(x.id, el('b', { text: x.c.name }), oneLine([noteOf(x.c)]), function () { return sharedBody(x.c, others.map(name)); }, { done: done, tag: checkTag(x.c) }) : buildCard(x, { done: done });
    };
  }
  if (here.now.length) body.append(one ? el('h3', { text: '這一戶還有' }) : '', workList(here.now, row(false), g.order));
  body.append(el('div', { class: 'stagelist rest' }, [['next', '之後'], ['done', '已完成']].map(function (t) { return here[t[0]].length ? fold(t[1], here[t[0]].length + ' 項', function () { return slim(here[t[0]], row(t[0] === 'done')); }) : ''; })));
  var next = walk[walk.indexOf(spot) + 1];
  if (next) body.append(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'go line', text: (flats.indexOf(next) >= 0 ? '下一戶：' : '下一個：') + name(next), on: { click: function () { open('f:' + next); window.scrollTo(0, 0); } } })));
  redo();
}
/* 好幾戶一起的項目：在一戶裡只能看和拍照，確認要到整項。 */
function sharedBody(c, others) {
  return [fact('應做到', c.should), fact('目前', noteOf(c)), el('p', { class: 'small', text: '這項和 ' + others.join('、') + ' 一起確認' }), shotNote('check:' + c.id, true), el('div', { class: 'actions acts' }, c.state === '已確認' ? '' : shotButton(shotTo_('check', c, c.name), true), el('button', { type: 'button', class: 'go line', text: '看整項', on: { click: function () { openCheck(c); } } }))];
}
function pickBar(cls, label, options, now, pick) {
  return el('div', { class: cls, role: 'group', 'aria-label': label }, options.map(function (o) { return el('button', { type: 'button', 'aria-pressed': String(o[0] === now), on: { click: function () { pick(o[0]); } } }, el('span', { text: o[1] }), o[2] === undefined ? '' : [' ', el('span', { class: 'count', text: String(o[2]) })]); }));
}
/* 下拉選單。options：[值, 顯示的字]，或 [組名, [[值, 字]…], true]。名單的表單也用這個。 */
function dropDown(label, options, now, changed, cls) {
  function one(o) { return o[2] === true ? el('optgroup', { label: o[0] }, o[1].map(one)) : el('option', { value: o[0], text: o[1] }); }
  var s = el('select', { class: 'dropdown' + (cls ? ' ' + cls : ''), 'aria-label': label }, options.map(one));
  s.value = now || ''; if (changed) s.addEventListener('change', function () { changed(s.value); });
  return s;
}
/* 標題旁邊的下拉：一次只看一部分，左欄只列那一部分的。 */
var BUILD_PARTS = [['work', '工程', ['six', 'floor', 'all', 'extra', 'plan', 'chart']], ['sales', '銷售', ['sales']], ['leads', '名單', ['leads']], ['pay', '請款', ['pay']], ['files', '文件', ['doc', 'loose', 'note']]];
function partOf(where) { return BUILD_PARTS.filter(function (x) { return x[2].indexOf(where) >= 0; })[0] || BUILD_PARTS[0]; }
function showBuilding() {
  var B = DB.building, ids = B.checks.map(function (c) { return c.pid; }).filter(function (v, i, a) { return a.indexOf(v) === i; }), pid = ids.indexOf(view.id) >= 0 ? view.id : ids[0];
  var p = DB.project[Number(pid)], name = p ? p.title.replace(/^\d+ /, '') : '建案', body = el('div', { class: 'todobody' }), top = el('div', {});
  if (B.error || !pid) { main.append(el('h1', { text: '建案' }), el('p', { class: 'warn', text: B.error ? '建案讀不出來：' + B.error : '還沒有建案資料。' })); return; }
  var checks = B.checks.filter(function (c) { return c.pid === pid; }), faults = B.faults.filter(function (f) { return f.pid === pid; }), allPays = B.pays.filter(function (x) { return x.pid === pid; }), pays = allPays.filter(function (x) { return payState(x) !== '已付'; }), docs = B.docs[pid] || [], notes = DB.notes.filter(function (n) { return n.on === '建案' && n.pids.indexOf(pid) >= 0; });
  var g = sortBuild(checks, faults), six = firstSix(checks, faults, pays), plans = planLists(checks), home = buildHome(pid), spot = /^f:/.test(view.tab || '') ? view.tab.slice(2) : '', where = spot ? 'floor' : view.tab || 'six', names = { six: '先處理', floor: '照樓層查', all: '全部', chart: '進度圖', extra: '追加', plan: '排程', pub: FLAT_PUB, none: FLAT_NONE, pay: '請款', leads: '客人名單', sales: '銷售', doc: '合約文件', loose: '未分類照片', note: 'Notion 說明' };
  var title = /^s:/.test(where) ? where.slice(2) : /^u:/.test(where) ? where.slice(2) + ' 戶' : names[where];
  var add = el('button', { type: 'button', class: 'go', text: '新增／追加', 'aria-expanded': 'false' }), lead = typeof showLeads === 'function' && hasLeads(pid);   // 客人名單在 leads.js，沒有那個檔就不出現
  if (where === 'leads' && !lead) { where = 'six'; title = names.six; }
  var sale = typeof showSales === 'function' && hasSales(pid);   // 銷售在 sales.js
  if (where === 'sales' && !sale) { where = 'six'; title = names.six; }
  if (lead) loadLeads();
  if (where === 'leads') add.textContent = '新增來客';
  var part = partOf(where), sub = part[0] === 'work' && part[2].indexOf(where) < 0;   // sub＝在「全部」裡選了某一戶或某個階段
  function open(key) { if (busy) return; CHECK_ASK = null; go({ name: 'building', id: pid, tab: key === 'six' ? undefined : key }); }
  var parts = dropDown('看哪一部分', BUILD_PARTS.filter(function (x) { return x[0] === 'leads' ? lead : x[0] === 'sales' ? sale : true; }).map(function (x) { return [x[0], x[1]]; }), part[0], function (k) { if (busy) { parts.value = part[0]; return; } open(BUILD_PARTS.filter(function (x) { return x[0] === k; })[0][2][0]); main.querySelector('.partpick').focus(); }, 'partpick');
  add.addEventListener('click', function () { var on = !top.firstChild; top.textContent = ''; add.setAttribute('aria-expanded', String(on)); if (on && where === 'leads') { if (!LEADS) { add.setAttribute('aria-expanded', 'false'); toast('名單還在讀，等一下再按。'); return; } top.append(visitForm(function () { add.click(); })); top.querySelector('input').focus(); } else if (on) { top.append(checkForm({ pid: pid, stage: /^s:/.test(where) ? title : '', side: /^u:/.test(where) ? where.slice(2) : '', unit: /^\d[A-Z]$/.test(spot) ? spot : '', pub: where === 'pub' || spot === 'PUB', close: function () { add.click(); } })); top.querySelector('input').focus(); } });
  main.append(el('div', { class: 'headline' }, el('div', { class: 'parthead' }, el('h1', { text: name }), parts), part[0] === 'work' || part[0] === 'leads' ? el('div', { class: 'actions' }, add) : ''), pastBar(),
    ids.length > 1 ? pickBar('tabs', '換建案', ids.map(function (i) { return [i, DB.project[Number(i)] ? DB.project[Number(i)].title.replace(/^\d+ /, '') : i]; }), pid, function (i) { go({ name: 'building', id: i }); }) : '', shotNote('all', true), top, el('div', { class: part[2].length > 1 || where === 'leads' ? 'todos2' : 'todos2 one' }, part[2].length > 1 ? sideList() : where === 'leads' ? el('div', { 'data-leadside': '' }) : '', body));
  function left(x) { return sizeOf(x.now) + sizeOf(x.next); }
  function sideList() {
    var counts = { six: six.length, all: left(g.all), extra: left(g.extra), plan: plans.soon.length + plans.then.length, doc: docs.length, note: notes.length };
    var nav = el('div', { class: 'side', role: 'group', 'aria-label': '看哪一個' }, part[2].filter(function (k) { return k !== 'chart' || typeof showChart === 'function'; }).map(function (k) {
      return el('button', { type: 'button', 'aria-pressed': String(k === where || (sub && k === 'all')), on: { click: function () { open(k); } } }, el('span', { text: names[k] }), counts[k] === undefined ? '' : el('span', { class: 'count', text: String(counts[k]) }));
    }));
    var pick = el('button', { type: 'button', class: 'sidepick', 'aria-expanded': 'false', on: { click: function () { var on = nav.classList.toggle('on'); pick.setAttribute('aria-expanded', String(on)); } } }, el('b', { text: sub ? names.all : title }));
    return el('div', {}, pick, nav);
  }
  if (where === 'leads') { showLeads(body, pid); return; }
  if (where === 'sales') { showSales(body); return; }
  function none(text) { body.append(el('p', { text: text })); }
  var asked = CHECK_ASK && checks.filter(function (c) { return c.id === CHECK_ASK && c.state === '待查' && !openBad(c).length; })[0];
  if (asked) body.append(askCheck(asked)); else CHECK_ASK = null;
  if (where === 'six') {
    body.append(el('div', { class: 'inside' }, el('h2', { text: six.length ? '先處理這 ' + six.length + ' 項' : '先處理' }), six.length ? el('span', { class: 'small', text: '確認一項，下一項會補上' }) : ''));
    if (six.length) body.append(cards('six', six, function (x) { return buildCard(x, { first: x === six[0] }); })); else none('沒有要先處理的，看「全部」。');
    body.append(goneFold(checks.filter(isGone), home));
    return;
  }
  if (where === 'floor') { showFloors(body, pid, checks, faults, g, spot, open); return; }
  if (where === 'chart' && typeof showChart === 'function') { showChart(body, pid, checks, g.order, plans, home); return; }
  if (where === 'plan') {
    // 還沒選過就開有東西的那一格
    var tab = home.plan || ['soon', 'then', 'none'].filter(function (k) { return plans[k].length; })[0] || 'soon', list = plans[tab];
    body.append(pickBar('picks', '要看哪一種', [['soon', '快到了', plans.soon.length], ['then', '之後', plans.then.length], ['none', '還沒填', plans.none.length]], tab, function (k) { if (busy) return; home.plan = k; CHECK_ASK = null; seen().shown = {}; seen().card = ''; draw(); }));
    if (!list.length) none(tab === 'none' ? '還沒施作的都填了時間。' : tab === 'then' ? '沒有排在之後的。' : '7 天內沒有要施作的。');
    else if (tab === 'none') body.append(el('div', { class: 'cards2' }, list.map(planLine)));
    else body.append(slim(list.map(function (c) { return { id: c.id, c: c }; }), function (x) { return buildCard(x, { first: tab === 'soon' && x.c === list[0], plan: true }); }));
    return;
  }
  var set = where === 'all' ? g.all : where === 'extra' ? g.extra : where === 'pub' ? g.pub : where === 'none' ? g.flats[FLAT_NONE] : /^s:/.test(where) ? g.stages[title] : /^u:/.test(where) ? g.flats[where.slice(2)] : null;
  if (set) {
    function opt(key, text, x) { return [key, text + '　' + left(x)]; }
    if (where === 'all' || sub) body.append(el('div', { class: 'dropbar' }, dropDown('只看哪一戶或哪個階段', [opt('all', '全部戶別和階段', g.all), ['戶別', g.sides.map(function (s) { return opt('u:' + s, s + ' 戶', g.flats[s]); }).concat([opt('pub', FLAT_PUB, g.pub), opt('none', FLAT_NONE, g.flats[FLAT_NONE])]), true], ['施工階段', g.order.map(function (s) { return opt('s:' + s, s, g.stages[s]); }), true]], where, function (k) { open(k); main.querySelector('.dropbar select').focus(); })));
    var now = home.tab, some = set[now];
    body.append(pickBar('picks', '要看哪一種', [['now', '該處理', sizeOf(set.now)], ['next', '之後', sizeOf(set.next)], ['done', '已完成', sizeOf(set.done)]], now, function (k) { if (busy) return; home.tab = k; CHECK_ASK = null; seen().shown = {}; seen().card = ''; draw(); }));
    if (some.length) body.append(workList(some, function (x) { return buildCard(x, { done: now === 'done', tab: now, sides: g.sides, stage: /^s:/.test(where) }); }, g.order));
    else none(now === 'now' ? '沒有要處理的。' : now === 'next' ? '沒有排在之後的。' : '還沒有。');
    body.append(goneFold(checks.filter(function (c) { return isGone(c) && (where === 'all' || (where === 'extra' ? c.term === '追加' : where === 'pub' ? isPub(c) : /^s:/.test(where) ? c.stage === title : where !== 'none' && flatsOf(c, g.sides).some(function (u) { return u.slice(-1) === where.slice(2); }))); }), home));
    return;
  }
  var owe = where === 'pay' ? unpaid(checks) : [], box = el('div', { class: 'job', style: 'margin:0' }, el('h2', { text: title })); body.append(box);
  if (where === 'pay') { payPage(box, allPays, checks); box.append(owe.length ? el('div', { class: 'gone' }, fold('取消、還沒扣錢 ' + owe.length + ' 項', '', function () { return paged(owe, 'owe', unpaidLine, 'blines'); }, { free: true, open: !!home.owe })) : ''); }
  else if (where === 'doc') box.append(docs.length ? el('div', {}, docs.map(function (d) { return el('p', {}, el('a', { href: d[1], target: '_blank', rel: 'noopener noreferrer', text: d[0] })); })) : el('p', { text: '還沒有文件。' }));
  else if (where === 'note') box.append(noteBlock(notes, 'note', { pid: pid }));
  else if (where === 'loose') { var pics = el('div', {}); box.append(pics); showLoose(pid, pics); }
}
/* 新增，或改自己加的項目（opt.item）。只有「要做什麼」一定要，其他可以之後再補。 */
function checkForm(opt) {
  var old = opt.item, EXTRA = '追加', kind = new Set([EXTRA]), units = unitsOf(opt.pid), had = old ? leadOf(old) : opt.unit ? [opt.unit] : opt.pub ? [FLAT_PUB] : [], flats = new Set(had), stage = new Set(old ? [old.stage] : opt.stage ? [opt.stage] : []);
  var stages = DB.building.checks.filter(function (c) { return c.pid === opt.pid && c.stage !== '還沒分階段'; }).map(function (c) { return c.stage; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
  if (opt.side) units.sort(function (a, b) { return (a.slice(-1) !== opt.side) - (b.slice(-1) !== opt.side) || (a < b ? -1 : 1); });
  var name = el('input', { type: 'text', maxlength: 60, placeholder: '例如：陽台加裝曬衣架' }), note = el('textarea', { rows: 2, maxlength: old ? 1000 : 300, placeholder: '例如：誰報價、多少錢、要做到什麼' }), save = el('button', { type: 'button', class: 'go', text: '存起來' }), warn = opt.warn || el('div', {});
  name.addEventListener('input', function () { warn.textContent = ''; });
  if (old) { name.value = old.name; note.value = noteOf(old); }
  var when = planPick('', true, function () { warn.textContent = ''; });
  // 存之前拍的先放著，存好就跟著歸到這一項
  var shots = [], count = el('span', { class: 'small', role: 'status' }), to = { label: '這一項', take: function (files) { shots = shots.concat(files); count.textContent = '拍了 ' + shots.length + ' 張，存好就會上傳'; } };
  var more = el('div', { class: 'addmore' }, el('div', {}, el('div', { class: 'lab', text: '哪一戶（可以多選）' }), chips('哪一戶', units.concat(FLAT_PUB, '整棟'), flats, true)), el('div', {}, el('div', { class: 'lab', text: '哪個階段' }), chips('哪個階段', stages, stage)), old ? '' : el('div', {}, el('div', { class: 'lab', text: '預計施作' }), when.node), el('label', {}, '備註', note));
  save.addEventListener('click', function () {
    var title = name.value.trim(), input = { name: title, flats: units.concat(FLAT_PUB, '整棟').filter(function (u) { return flats.has(u); }).sort(), stage: Array.from(stage)[0] || '', note: note.value };
    if (!title) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: '請寫要做什麼。' })); name.focus(); return; }
    if (old) { input.act = 'edit'; sendBuild(save, warn, function () { return server('saveCheck', old.id, old.stamp, input); }, ['改內容', title], function (out) { openCheck(readCheck(out.checks[0])); return true; }); return; }
    if (when.bad()) { rest.open = true; warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: '預計施作：' + when.bad() })); return; }
    input.project = opt.pid; input.plan = when.value(); input.extra = kind.has(EXTRA);
    sendBuild(save, warn, function () { return server('addCheck', input); }, [input.extra ? '新增追加' : '新增項目', title], function (out) {
      var c = readCheck(out.checks[0]); if (shots.length) takeShots(shotTo_('check', c, c.name), shots); openCheck(c); return true;
    });
  });
  var wide = old || opt.unit || opt.stage || opt.side || opt.pub || window.matchMedia('(min-width: 1000px)').matches;
  var rest = old ? more : el('details', { class: 'addrest', open: wide }, el('summary', { text: '補戶別、階段、時間、備註（可以之後再填）' }), more);
  return el('div', { class: old ? 'todoform addform' : 'todoform addform job' }, old ? '' : [el('h2', { text: '新增' }), kindBar()], el('label', {}, '要做什麼', name), old ? '' : el('div', { class: 'actions', style: 'margin-top:12px' }, shotButton(to, true), shotButton(to, false), count), rest, opt.warn ? '' : warn, el('div', { class: 'actions', style: 'margin-top:14px' }, save, link(old ? '取消' : '不存了', opt.close)));
  function kindBar() { var bar = chips('哪一種', [EXTRA, '合約內的項目'], kind, false, function () { if (!kind.size) bar.querySelector('button').click(); }); return bar; }
}
/* ---------- 現場拍照：按「拍照」就開相機，拍完自己上傳到那一項 ---------- */
/* 一張一張縮小、一張一張傳，手機才不會記憶體不夠。還沒傳成功的先存在這台手機，網頁關掉或當掉，下次登入會接著傳。 */
var SHOTS = [], SHOT_SAID = {}, SHOT_PREP = Promise.resolve(), LINE = Promise.resolve(), shotting = false, shotTo = null, shotInput = null;
/* 寫進同一批資料的動作排隊做，畫面上的內容才不會被比較舊的回覆蓋掉。 */
function inLine(job) { var p = LINE.then(job); LINE = p.catch(function () {}); return p; }
function shotStore(mode, work) {
  return new Promise(function (ok, no) {
    var ask = indexedDB.open('landquery-test-shots', 1);
    ask.onupgradeneeded = function () { ask.result.createObjectStore('shots', { keyPath: 'id' }); };
    ask.onerror = function () { no(ask.error); };
    ask.onsuccess = function () {
      var db = ask.result, t = db.transaction('shots', mode), r = work(t.objectStore('shots'));
      t.oncomplete = function () { db.close(); ok(r.result); };
      t.onerror = t.onabort = function () { db.close(); no(t.error); };
    };
  });
}
function shotOwner() { return HOST.email ? HOST.email() : ''; }
/* 存不進手機（例如無痕視窗）就只留在這一頁，照樣會傳。 */
function keepShot(s) { return shotStore('readwrite', function (box) { return box.put({ id: s.id, who: shotOwner(), kind: s.kind, item: s.item, label: s.label, blob: s.blob, thumb: s.thumb }); }).catch(function () {}); }
function forgetShot(s) { return shotStore('readwrite', function (box) { return box.delete(s.id); }).catch(function () {}); }
function shotSaid(s) { var k = s.kind + ':' + s.item; return SHOT_SAID[k] = SHOT_SAID[k] || { done: 0, bad: '' }; }
function takeShots(to, files) {
  files.forEach(function (file) {
    var s = { id: 'shot-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12), kind: to.kind, item: to.item, label: to.label, state: 'prep' };
    SHOTS.push(s); shotSaid(s).bad = '';
    SHOT_PREP = SHOT_PREP.then(function () { return shrink(file); }).then(function (p) {
      file = null; s.blob = p.blob; s.thumb = p.thumb;
      return keepShot(s).then(function () { s.state = 'wait'; });
    }).catch(function (e) { SHOTS.splice(SHOTS.indexOf(s), 1); shotSaid(s).bad = reason(e); }).then(function () { paintShots(); sendShots(); });
  });
  paintShots();
}
function blobText(blob) {
  return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result.split(',')[1]); }; r.onerror = function () { no(new Error('這張照片讀不出來，請重拍。')); }; r.readAsDataURL(blob); });
}
async function sendShots() {
  if (shotting) return;
  shotting = true;
  for (var s; (s = SHOTS.filter(function (x) { return x.state === 'wait'; })[0]);) {
    s.state = 'send'; paintShots();
    try {
      var data = await blobText(s.blob), out = await inLine(function () { return server('addPhoto', s.kind, s.item, s.id, data).then(function (o) { putBuild(o); return o; }); });
      data = null; SHOTS.splice(SHOTS.indexOf(s), 1); shotSaid(s).done++; ALL_PHOTOS = {};
      await forgetShot(s);
      showNewPhoto(s, out); remember('照片', s.label + ' 1 張', out, s.kind + ':' + s.item); paintPast();
    } catch (e) {
      s.state = 'fail'; s.why = reason(e);
      if (!document.querySelector('[data-shot]')) toast('有照片沒傳成功，到「建案」可以再試一次。照片還留著。');
    }
    paintShots();
  }
  shotting = false;
}
/* 剛傳好的那張，雲端的預覽圖還沒做好，先用手上的小圖。 */
function showNewPhoto(s, out) {
  var row = out[s.kind === 'fault' ? 'faults' : 'checks'][0], ids = row ? photoIds(String(row[s.kind === 'fault' ? 9 : 11])) : [], id = ids[ids.length - 1];
  if (id) PICS.set(id, Promise.resolve({ id: id, name: '剛拍的', type: 'image/jpeg', base64: s.thumb }));
  var item = DB.building[s.kind === 'fault' ? 'faults' : 'checks'].filter(function (x) { return x.id === s.item; })[0];
  document.querySelectorAll('[data-pics]').forEach(function (n) {
    if (!item || n.dataset.pics !== s.kind + ':' + s.item) return;
    seen().shown['g' + s.item] = Math.ceil(ids.length / PAGE); n.textContent = ''; n.append(photos(item.photo, s.kind, item));
  });
}
function retryShots(list) { list.forEach(function (s) { if (s.state === 'fail') s.state = 'wait'; }); paintShots(); sendShots(); }
function dropShots(list) {
  list = list.filter(function (s) { return s.state === 'fail'; });
  list.forEach(function (s) { SHOTS.splice(SHOTS.indexOf(s), 1); forgetShot(s); }); paintShots();
  toast('不傳了，' + list.length + ' 張', function () { list.forEach(function (s) { s.state = 'wait'; SHOTS.push(s); keepShot(s); }); paintShots(); sendShots(); });
}
/* 每一項右邊的狀態。full：展開後和頁面最上面，多一個「不傳了」和原因。 */
function shotNote(key, full) { var n = el('div', { class: 'shotnote', role: 'status', 'data-shot': key, 'data-full': full ? '1' : null }); fillShots(n); return n; }
function fillShots(n) {
  var key = n.dataset.shot, all = key === 'all', list = SHOTS.filter(function (s) { return all || s.kind + ':' + s.item === key; }), fail = list.filter(function (s) { return s.state === 'fail'; }), left = list.length - fail.length, said = all ? { done: 0, bad: '' } : SHOT_SAID[key] || { done: 0, bad: '' };
  function btn(text, fn) { return el('button', { type: 'button', class: 'link', text: text, on: { click: function (e) { e.preventDefault(); e.stopPropagation(); fn(fail); } } }); }
  n.textContent = '';
  var words = [left ? (all ? '照片還有 ' + left + ' 張在傳，先不要關掉網頁' : '上傳中，還有 ' + left + ' 張') : '', said.done ? '已存 ' + said.done + ' 張' : ''].filter(Boolean).join('，');
  if (words) n.append(el('span', { text: words }));
  if (said.bad) n.append(el('span', { class: 'late', text: said.bad }));
  if (fail.length) n.append(el('span', { class: 'late', text: fail.length + ' 張沒傳成功' + (n.dataset.full ? '：' + fail[0].why : '') }), btn('再試一次', retryShots), n.dataset.full ? btn('不傳了', dropShots) : '');
  n.hidden = !n.firstChild;
}
function paintShots() { document.querySelectorAll('[data-shot]').forEach(fillShots); }
/* 整頁共用一個選檔欄，重畫畫面時不會弄丟正在拍的那張。 */
function askShots(to, camera) {
  if (!shotInput) {
    shotInput = el('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': '照片' });
    shotInput.addEventListener('change', function () { var files = Array.from(shotInput.files), t = shotTo; shotInput.value = ''; if (files.length) { if (t.take) t.take(files); else takeShots(t, files); } });
    document.body.append(shotInput);
  }
  shotTo = to; shotInput.value = '';
  if (camera) { shotInput.setAttribute('capture', 'environment'); shotInput.removeAttribute('multiple'); } else { shotInput.removeAttribute('capture'); shotInput.setAttribute('multiple', ''); }
  shotInput.click();
}
function shotButton(to, camera) {
  return el('button', { type: 'button', class: camera ? 'go line shot' : 'link', text: camera ? '拍照' : '從相簿選', 'aria-label': (camera ? '拍照：' : '從相簿選照片：') + to.label, on: { click: function (e) { e.preventDefault(); e.stopPropagation(); askShots(to, camera); } } });
}
/* 上次沒傳完的接著傳。 */
function resumeShots() {
  if (!DB.building) return;
  shotStore('readonly', function (box) { return box.getAll(); }).then(function (rows) {
    rows = rows.filter(function (r) { return r.who === shotOwner(); });
    if (!rows.length) return;
    rows.forEach(function (r) { r.state = 'wait'; SHOTS.push(r); });
    toast('上次有 ' + rows.length + ' 張照片沒傳完，正在接著傳'); paintShots(); sendShots();
  }).catch(function () {});
}
window.addEventListener('online', function () { retryShots(SHOTS); });
window.addEventListener('beforeunload', function (e) { if (SHOTS.length) { e.preventDefault(); e.returnValue = ''; } });
/* ---------- 專案狀態 ---------- */
var PROJECT_STATES = ['主力開發', '持續收購', '待售', '長期持有', '已售出', '只剩道路'];
/* 分類只看網頁這一欄，不看 Access 的專案狀態。還沒分的，全部是路就算只剩道路。 */
var NO_STATE = '還沒分類';
function stateOf(p) { return p.web || (onlyRoad(p) ? ROAD : NO_STATE); }
/* 存好之後換掉畫面上的資料，重畫，捲動位置留著。 */
async function sendJob(button, warn, job, done, text, undo) {
  if (busy) return;
  busy = true; if (button) button.disabled = true;
  if (warn) warn.textContent = '';
  try {
    done(await job());
    busy = false; view.scroll = window.scrollY; draw();
    toast(text, undo || null);
  } catch (e) {
    busy = false; if (button) button.disabled = false;
    if (warn) warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); else toast('沒有存成功：' + reason(e));
  }
}
function setState(p, state, warn, quiet) {
  var was = p.web;
  sendJob(null, warn, function () { return server('setProjectState', p.id, was, state); }, function (v) { p.web = v; }, p.title + '：' + (state || '改回原本的'), quiet ? null : function () { setState(p, was, null, true); });
}
/* 專案頁標題旁的按鈕：圖示加短字，只有圖示會看不懂。圖是自己畫的線條，不用另外下載。 */
var TOOL_ICON = { print: 'M7 9V3h10v6M7 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-3M7 14h10v7H7z', share: 'M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  state: 'M3 12.5V4a1 1 0 0 1 1-1h8.5L21 11.5a1.5 1.5 0 0 1 0 2L13.5 21a1.5 1.5 0 0 1-2 0zM7.5 7.5h.01', down: 'm6 9 6 6 6-6' };
function toolIcon(name) {
  var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ico i-' + name); p.setAttribute('d', TOOL_ICON[name]); s.append(p);
  return s;
}
function toolBtn(icon, text, fn) { return el('button', { type: 'button', class: 'tool', on: { click: fn } }, toolIcon(icon), el('span', { text: text })); }
/* 狀態按鈕直接寫現在是哪一種，按了下面才列出可以改的。box 放在整排下面。 */
function stateLine(p) {
  var box = el('div', {}), warn = el('div', {}), now = stateOf(p);
  if (!DB.can.edit) return { btn: el('span', { class: 'tool still' }, toolIcon('state'), el('span', { text: now })), box: '' };
  var btn = toolBtn('state', now, function () {
    var on = !box.firstChild; box.textContent = warn.textContent = ''; btn.setAttribute('aria-expanded', String(on));
    if (!on) return;
    box.append(pickBar('tabs', '改成哪一種狀態', PROJECT_STATES.map(function (s) { return [s, s]; }), now, function (s) { if (s === p.web) btn.click(); else setState(p, s, warn); }),
      el('p', { class: 'small' }, '隨時可以改，更新 Access 不會蓋掉。'));
  });
  btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', '狀態：' + now + '，按了可以改'); btn.append(toolIcon('down'));
  return { btn: btn, box: el('div', {}, box, warn) };
}
/* 使用分區：照持有面積由大到小，沒填的要講。mine 是這個專案持有的面積。 */
function zoneText(p, mine) {
  var by = {}, none = 0;
  p.lands.forEach(function (a) { var k = [a.zone, a.use].filter(Boolean).join(' '); if (k) by[k] = (by[k] || 0) + mine(a); else none++; });
  var names = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
  return names.length ? names.slice(0, 2).join('、') + (names.length > 2 ? ' 等 ' + names.length + ' 種' : '') + (none ? '（' + none + ' 筆未填）' : '') : '未填';
}
function perPing(n) { return fmt(Math.round(n / 100) / 100, 2).replace(/\.?0+$/, '') + ' 萬'; }

/* ---------- 專案開價：列印、分享網址、月報都用這個價錢 ---------- */
/* 網頁改的另外存，後端送來的 p.ask 已經是蓋過的；DB.asks.raw 是被蓋掉的 Access 原值。 */
var ASK_COLS = ['id', 'project', 'price', 'was', 'access', 'how', 'by', 'at'];
function canAsk() { return !!(DB.asks && DB.can.edit && DB.can.price); }
function askRows(p) { return DB.asks.rows.filter(function (r) { return r[1] === p.id; }).map(function (r) { var x = {}; ASK_COLS.forEach(function (c, i) { x[c] = r[i]; }); return x; }); }
function askWeb(p) { return Object.prototype.hasOwnProperty.call(DB.asks.raw, p.id); }
function askText(n) { return Number(n) ? perPing4(n) : '未填'; }
/* 改價的地方要看得到零頭，所以到元為止。 */
function perPing4(n) { return String(Math.round(n) / 10000) + ' 萬'; }
function putAsk(v) {
  var p = DB.project[v.row[1]];
  DB.asks.rows.push(v.row);
  if (v.row[2] === '') { p.ask = v.raw; delete DB.asks.raw[p.id]; } else { p.ask = v.row[2]; DB.asks.raw[p.id] = v.raw; }
  DB.fin = null;
}
/* n 空白是改回用 Access 的。before 是重畫前要先記住的東西。 */
function saveAsk(p, n, button, warn, more, before) {
  var seen = p.ask, old = askWeb(p) ? p.ask : '';
  sendJob(button, warn, function () { return server('setAsk', Object.assign({ project: p.id, price: n, seen: seen }, more)); }, function (v) { if (before) before(); putAsk(v); },
    p.title + ' 開價：' + askText(seen) + ' → ' + (n === '' ? 'Access 的 ' + askText(DB.asks.raw[p.id]) : perPing4(n)), more && more.undo ? null : function () { saveAsk(p, old, null, null, { undo: true }, before); });
}
/* 專案頁上面已經寫了開價，這裡只放按鈕；列印那頁有給 before，要連數字一起寫。 */
function askLine(p, before) {
  if (!canAsk() || !p.lands.length) return '';
  var box = el('div', {}), btn = el('button', { type: 'button', class: 'link', text: '改開價', 'aria-expanded': 'false' }), web = askWeb(p), raw = DB.asks.raw[p.id], last = askRows(p).pop();
  btn.addEventListener('click', function () {
    var on = !box.firstChild; box.textContent = ''; btn.setAttribute('aria-expanded', String(on)); btn.hidden = on;
    if (on) { box.append(askForm(p, before, function () { btn.click(); btn.focus(); })); box.querySelector('input').focus(); }
  });
  return el('div', { class: 'askline' }, el('p', { class: before || web ? 'state' : 'state bare' }, before ? ['每坪開價 ', el('b', { text: askText(p.ask) })] : '', web ? (before ? '，' : '開價 ') + shortDate(last.at.slice(0, 10)) + ' 在網頁改的' : '', btn),
    web && raw !== last.access ? el('p', { class: 'warn', text: 'Access 的開價後來改成 ' + askText(raw) + '，現在還是用網頁的。' }) : '', box);
}
/* 自己開過的價。每個對象只看最近一次開的，才知道現在外面有哪些價錢。 */
function myPrices(p) { return livePrices(p).filter(function (x) { return x.from === PRICE_FROM[0]; }); }
function sameWho(a, b) { return a.replace(/\s/g, '') === b.replace(/\s/g, ''); }
function lastPrices(p, skip) {
  var out = [];
  myPrices(p).forEach(function (x) { if (!/^(我|自己|我自己)$/.test(x.who.trim()) && ![].concat(skip || []).some(function (w) { return sameWho(x.who, w); }) && !out.some(function (y) { return sameWho(y.who, x.who); })) out.push(x); });
  return out;
}
/* 和開給別人的價錢比，不一樣就講，不擋。skip 是現在這個對象，不和自己比。 */
function priceDiff(p, n, skip) {
  var all = lastPrices(p, skip), off = all.filter(function (x) { return x.price !== n; }), some = off.slice(0, 3).map(function (x) { return x.who + ' ' + perPing4(x.price); }).join('、');
  if (!(n > 0) || !all.length) return '';
  return off.length ? el('p', { class: 'warn', role: 'status', text: '和你開給別人的不一樣：' + some + (off.length > 3 ? ' 等 ' + off.length + ' 位' : '') + '。確定的話照樣可以存。' }) : el('p', { class: 'small', role: 'status', text: '和你開給別人的價錢一樣。' });
}
/* 直接打在「改開價」存起來的，後端已經記了時間。同樣的價錢只留最近一次，存完馬上復原的不算。 */
function typedPrices(p) {
  var rows = askRows(p), out = [];
  rows.forEach(function (x, i) { if (x.how === '直接改' && !(rows[i + 1] && rows[i + 1].how === '復原')) out.unshift(x); });
  return out.filter(function (x, i) { return out.findIndex(function (y) { return y.price === x.price; }) === i; });
}
/* 記錄當天就填的才寫幾點；事後補記的，存的時間不是開價的時間。 */
function pickTime(date, at) { return shortDate(date) + (at.slice(0, 10) === date ? ' ' + at.slice(11, 16) : ''); }
/* 點一下帶入開過的價。id 空的是直接改的，不是開給誰。 */
function pricePick(p, use) {
  if (DB.priceError) return el('p', { class: 'warn', text: '開價紀錄讀不出來，沒辦法和開過的價比：' + DB.priceError });
  var all = myPrices(p).map(function (x) { return { id: x.id, price: x.price, who: x.who, date: x.date, at: x.stamp }; })
    .concat(typedPrices(p).map(function (x) { return { id: '', price: x.price, who: '自己改的（' + x.by + '）', date: x.at.slice(0, 10), at: x.at }; }))
    .sort(function (a, b) { return a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
  return all.length ? el('div', {}, el('p', { class: 'lab', text: '我開過的價，點一下帶入' }), paged(all, 'mypick', function (x) {
    return el('button', { type: 'button', class: 'prow pickprice', on: { click: function () { use(x); } } }, el('b', { text: perPing4(x.price) }), el('span', { text: x.who }), el('span', { class: 'hint', text: pickTime(x.date, x.at) }));
  })) : el('p', { class: 'small', text: '這個專案還沒有你開過的價。' });
}
function noButton(close) { return el('button', { type: 'button', class: 'askno', text: '取消', on: { click: close } }); }
function askForm(p, before, close) {
  var price = el('input', { type: 'text', inputmode: 'decimal', maxlength: 12, placeholder: '例如：18', value: Number(p.ask) ? String(p.ask / 10000) : '' }), hint = el('p', { class: 'small', role: 'status' }), warn = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '儲存' }), land = printData(p).land, web = askWeb(p), rows = askRows(p).reverse(), diff = el('div', {}), from = null;
  function read() { return Math.round(Number(price.value.replace(/[,萬\s]/g, '')) * 10000); }
  function say() { var n = read(); hint.textContent = n > 0 ? '每坪 ' + fmt(n, 0) + ' 元，待售 ' + fmt(land, 2) + ' 坪，總價 ' + fmt(Math.round(land * n), 0) + ' 元' : ''; diff.textContent = ''; var d = priceDiff(p, n); if (d) diff.append(d); }
  price.addEventListener('input', say); say();
  save.addEventListener('click', function () {
    var n = read(); warn.textContent = '';
    var bad = !(n >= 100 && n <= 1e8) ? '請填每坪多少萬，例如 18。' : n === Number(p.ask) ? '和現在的開價一樣。' : '';
    if (bad) { warn.append(el('p', { class: 'warn', role: 'alert', text: bad })); return; }
    saveAsk(p, n, save, warn, from && from.id && from.price === n ? { from: from.id } : null, before);
  });
  price.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) save.click(); });
  return el('div', { class: 'newprice' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', {}, '每坪（萬）', price)), hint, diff, warn,
    el('div', { class: 'actions' }, save, noButton(close), web ? link('改回 Access 的 ' + askText(DB.asks.raw[p.id]), function () { saveAsk(p, '', null, warn, null, before); }) : ''),
    el('p', { class: 'small', text: '列印、月報和已經給出去的分享網址，都會換成新的價錢。更新 Access 不會蓋掉。' }),
    pricePick(p, function (x) { from = x; price.value = String(x.price / 10000); warn.textContent = ''; say(); save.focus(); }),
    rows.length ? fold('改過的紀錄', rows.length + ' 次', function () { return paged(rows, 'asks', function (x) { return el('p', {}, el('b', { text: askText(x.was) + ' → ' + (x.price === '' ? 'Access 的 ' + askText(x.access) : askText(x.price)) }), el('br'), el('span', { class: 'small', text: slash(x.at.slice(0, 16)) + ' ' + x.by + '，' + x.how })); }); }, { free: true }) : '');
}

/* ---------- 開價紀錄（要有權限才看得到，後端也會擋） ---------- */
var PRICE_COLS = ['id', 'project', 'date', 'from', 'who', 'price', 'note', 'stamp'], PRICE_FROM = ['我開的', '別人開的'];
function readPrice(row) { var x = {}; PRICE_COLS.forEach(function (c, i) { x[c] = row[i]; }); return x; }
function putPrice(row) { var x = readPrice(row), i = DB.prices.findIndex(function (y) { return y.id === x.id; }); if (i < 0) DB.prices.push(x); else DB.prices[i] = x; }
/* 新的在前；同一天照存進去的先後，後存的在前。 */
function livePrices(p) {
  return DB.prices.filter(function (x) { return PRICE_FROM.indexOf(x.from) >= 0 && (!p || x.project === p.id); })
    .sort(function (a, b) { return a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0; });
}
function priceMore(x, p) {
  var warn = el('div', {}), of = DB.project[x.project];
  return [fact('每坪', fmt(x.price, 0) + ' 元，' + x.from), fact('日期', x.date.replace(/-/g, '/')), x.note ? fact('備註', x.note) : '',
    el('div', { class: 'actions' }, p ? link('看這個專案', function () { go({ name: 'project', id: p.id, tab: 'price' }); }) : '',
      canAsk() && of && of.lands.length && x.from === PRICE_FROM[0] && x.price !== Number(of.ask) ? link('設為專案開價', function () { saveAsk(of, x.price, null, warn, { from: x.id }); }) : '',
      link('填錯了，作廢', function () { sendJob(null, warn, function () { return server('voidPrice', x.id, false); }, putPrice, '作廢了：' + x.who + ' ' + perPing(x.price), function () { sendJob(null, null, function () { return server('voidPrice', x.id, true); }, putPrice, '改回來了'); }); })), warn];
}
function priceRow(x) {
  var p = DB.project[x.project];
  return fold(p ? p.title : x.who, [el('span', { class: 'under', text: x.who }), el('b', { text: perPing(x.price) }), ' ' + shortDate(x.date)], function () { return [fact('對象', x.who)].concat(priceMore(x, p)); }, { free: true, one: true });
}
function priceCard(x) {
  return card(x.id, el('b', { text: x.who }), [el('span', { text: shortDate(x.date) }), el('span', {}, el('b', { text: perPing(x.price) })), x.note ? el('span', { text: short(x.note, 30) }) : ''].filter(Boolean), function () { return priceMore(x); }, {});
}
function newPrice(p, from, close) {
  var date = el('input', { type: 'date', max: later(0) }), who = el('input', { type: 'text', maxlength: 50, placeholder: '例如：陳先生（仲介）' }), price = el('input', { type: 'text', inputmode: 'decimal', maxlength: 10, placeholder: '例如：18' }), note = el('input', { type: 'text', maxlength: 300, placeholder: '可以不填' });
  var kind = el('select', {}, PRICE_FROM.map(function (k) { return el('option', { value: k, selected: k === from, text: k }); })), project = p ? null : el('select', {}, el('option', { value: '', text: '請選' }), DB.projects.map(function (x) { return el('option', { value: String(x.id), text: x.title }); }));
  var save = el('button', { type: 'button', class: 'go', text: '儲存' }), warn = el('div', {}), main = el('input', { type: 'checkbox' }), mainText = el('span', {}), mainBox = el('label', { class: 'askmain' }, main, ' ', mainText);
  /* 自己開的價才能設成專案開價；別人開的只是記錄 */
  function mainShow() {
    var q = p || DB.project[Number(project.value)];
    mainBox.hidden = !(canAsk() && kind.value === PRICE_FROM[0] && q && q.lands.length); if (mainBox.hidden) main.checked = false;
    mainText.textContent = '同時設為專案開價，列印就用這個價' + (q ? '（現在 ' + askText(q.ask) + '）' : '');
  }
  var diff = el('div', {});
  function compare() {
    var q = p || DB.project[Number(project.value)], d = q && kind.value === PRICE_FROM[0] && priceDiff(q, Math.round(Number(price.value.replace(/[,萬\s]/g, '')) * 10000), who.value.trim());
    diff.textContent = ''; if (d) diff.append(d);
  }
  [kind, project].forEach(function (x) { if (x) x.addEventListener('change', function () { mainShow(); compare(); }); });
  price.addEventListener('input', compare); who.addEventListener('input', compare); mainShow();
  date.value = later(0);
  save.addEventListener('click', function () {
    var n = Number(price.value.replace(/[,萬\s]/g, '')), id = p ? p.id : Number(project.value);
    warn.textContent = '';
    if (!id || !who.value.trim() || !(n > 0)) { warn.append(el('p', { class: 'warn', role: 'alert', text: !id ? '請選專案。' : !who.value.trim() ? '請填對象。' : '請填每坪多少萬，例如 18。' })); return; }
    var both = main.checked;
    sendJob(save, warn, function () { return server('addPrice', { project: id, date: date.value, from: kind.value, who: who.value, price: Math.round(n * 10000), note: note.value, main: both }); }, function (v) { if (both) { putPrice(v.row); putAsk(v.ask); } else putPrice(v); }, '記好了：' + who.value.trim() + ' ' + perPing(n * 10000) + (both ? '，專案開價也換成這個價' : ''));
  });
  return el('div', { class: 'newprice' }, el('div', { class: 'form', style: 'margin-top:0' }, p ? '' : el('label', {}, '專案', project), el('label', {}, '誰開的', kind), el('label', {}, '日期', date), el('label', {}, '對象', who), el('label', {}, '每坪（萬）', price), el('label', { class: 'grow' }, '備註', note)), diff, mainBox, warn, el('div', { class: 'actions' }, save, noButton(close)));
}
/* 全部專案的開價：可以搜尋，上排選我開的或別人開的。 */
function priceBlock() {
  var mem = seen(), top = el('div', {}), out = el('div', {}), box = el('input', { type: 'search', autocomplete: 'off', placeholder: '例如：東海段、仲介姓名' });
  if (DB.priceError) return el('p', { class: 'warn', text: '開價紀錄讀不出來：' + DB.priceError });
  var add = link('新增一筆開價', function () { var on = !top.firstChild; top.textContent = ''; if (on) { top.append(newPrice(null, mem.from || PRICE_FROM[0], function () { top.textContent = ''; })); top.querySelector('input[type=text]').focus(); } });
  function paint() {
    var words = norm(query.price || '').trim().split(/\s+/).filter(Boolean), all = livePrices().filter(function (x) {
      var q = DB.project[x.project], hay = norm([q ? q.title + ' ' + q.name : '', x.who, x.note, x.date.replace(/-/g, '/'), perPing(x.price)].join(' '));
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    var now = PRICE_FROM.indexOf(mem.from) >= 0 ? mem.from : PRICE_FROM[0], some = all.filter(function (x) { return x.from === now; });
    out.textContent = '';
    out.append(pickBar('tabs', '誰開的價', PRICE_FROM.map(function (k) { return [k, k, all.filter(function (x) { return x.from === k; }).length]; }), now, function (k) { mem.from = k; delete mem.shown.prices; paint(); }),
      some.length ? paged(some, 'prices', priceRow) : el('p', { text: words.length ? '找不到，換個字試試。' : '還沒有紀錄。' }));
  }
  box.value = query.price || ''; box.addEventListener('input', function () { query.price = box.value; delete mem.shown.prices; paint(); });
  paint();
  return el('div', { class: 'job', style: 'margin:0' }, el('div', { class: 'filters', style: 'margin-top:0' }, el('label', {}, '找開價（專案、對象、備註）', box)), add, top, out);
}
/* 一個專案的開價：我開的一筆一張卡，別人開的收在下面。 */
function pricePart(p) {
  var gives = DB.can.share && typeof givesFold === 'function' ? givesFold(p) : '';
  if (DB.priceError) return el('div', {}, el('p', { class: 'warn', text: '開價紀錄讀不出來：' + DB.priceError }), gives);
  var all = livePrices(p), top = el('div', {}), mine = all.filter(function (x) { return x.from === PRICE_FROM[0]; }), other = all.filter(function (x) { return x.from !== PRICE_FROM[0]; });
  var add = el('button', { type: 'button', class: 'go', text: '新增開價', 'aria-expanded': 'false', on: { click: function () { var on = !top.firstChild; top.textContent = ''; add.setAttribute('aria-expanded', String(on)); if (on) { top.append(newPrice(p, PRICE_FROM[0], function () { add.click(); })); top.querySelector('input[type=text]').focus(); } } } });
  return el('div', { class: 'todos' }, el('div', { class: 'inside' }, el('h2', { text: mine.length ? '我開的 ' + mine.length + ' 筆' : '我開的：還沒有紀錄' }), add), top, mine.length ? cards('mine', mine, priceCard) : '',
    other.length ? fold('別人開的', other.length + ' 筆', function () { return cards('other', other, priceCard); }, { free: true, open: !mine.length }) : el('p', { class: 'small', text: '別人開的：還沒有紀錄' }), gives);
}

/* ---------- 專案位置 ---------- */
var PLACE_COLS = ['id', 'project', 'area', 'lat', 'lng', 'state', 'at', 'by', 'lat0', 'lng0', 'spots', 'note'];
function readPlace(row) { var x = {}; PLACE_COLS.forEach(function (c, i) { x[c] = row[i]; }); return x; }
function putPlace(v) { var x = readPlace(v.row); DB.places[DB.places.findIndex(function (y) { return y.id === x.id; })] = x; }
function mapLinks(lat, lng) {
  var at = encodeURIComponent(lat + ',' + lng);
  function a(text, url) { return el('a', { class: 'link', href: url + at, target: '_blank', rel: 'noopener noreferrer', text: text }); }
  return [a('看地圖', 'https://www.google.com/maps/search/?api=1&query='), a('導航', 'https://www.google.com/maps/dir/?api=1&destination=')];
}
function placeSpots(x) {
  return x.spots.split(';').map(function (s) { var m = /^(\d+):([\d.]+),([\d.]+)$/.exec(s), a = m && DB.asset[m[1]]; return a ? { asset: a, lat: m[2], lng: m[3] } : null; }).filter(Boolean);
}
function placeState(x) { return x.state === '系統定位' ? '待確認' : x.state; }
/* 修正位置：貼連結或座標。差太遠先停下來問，改了輸入就要重新問。 */
function placeForm(x, close) {
  var box = el('input', { type: 'text', maxlength: 3000, autocomplete: 'off', placeholder: '貼 Google 地圖連結或座標' }), warn = el('div', {}), sure = false, busyNow = false;
  var save = el('button', { type: 'button', class: 'go', text: '存這個位置' });
  function calm() { sure = false; save.textContent = '存這個位置'; warn.textContent = ''; }
  box.addEventListener('input', calm);
  save.addEventListener('click', async function () {
    if (busyNow) return;
    if (!box.value.trim()) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: '請先貼上連結或座標。' })); return; }
    busyNow = box.disabled = true;
    await sendJob(save, warn, async function () {
      var v = await server('movePlace', x.id, x.at, box.value, sure);
      if (v.ask) { sure = true; save.textContent = '沒錯，照樣存'; throw new Error('這個點離現在的位置 ' + (v.ask >= 1000 ? (v.ask / 1000).toFixed(1) + ' 公里' : v.ask + ' 公尺') + '，確定沒貼錯嗎？'); }
      return v;
    }, putPlace, '位置改好了');
    busyNow = box.disabled = false;
  });
  return el('div', { class: 'newprice' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', { class: 'grow' }, '正確的位置', box)), warn, el('div', { class: 'actions' }, save, link('取消', close)));
}
function placeBody(x) {
  var warn = el('div', {}), form = el('div', {}), spots = placeSpots(x), moved = x.lat !== x.lat0 || x.lng !== x.lng0;
  var out = [fact('狀態', placeState(x) + '，' + x.at.slice(0, 16).replace(/-/g, '/') + (x.by ? '，' + x.by : '')), x.note ? fact('備註', x.note) : '',
    el('div', { class: 'actions' }, mapLinks(x.lat, x.lng))];
  if (DB.can.edit) {
    out.push(el('div', { class: 'actions' },
      x.state === '系統定位' ? link('位置正確', function () { sendJob(this, warn, function () { return server('confirmPlace', x.id, x.at); }, putPlace, '記好了，位置正確'); }) : '',
      link('修正位置', function () { var on = !form.firstChild; form.textContent = ''; if (on) { form.append(placeForm(x, function () { form.textContent = ''; })); form.querySelector('input').focus(); } }),
      moved ? link('改回系統定位', function () { sendJob(this, warn, function () { return server('resetPlace', x.id, x.at); }, putPlace, '改回系統定位了'); }) : ''), form, warn);
  }
  if (spots.length) out.push(fold('各筆的位置', spots.length + ' 筆', function () {
    return [paged(spots, 'spot' + x.id, function (s) { return el('div', { class: 'inside' }, el('span', { text: s.asset.title }), el('span', { class: 'actions' }, mapLinks(s.lat, s.lng))); }),
      el('p', { class: 'small', text: '每筆是地號裡的一個點，不是界線。' })];
  }, { free: true }));
  return out;
}
/* 小地圖：打開專案直接看得到，點了開 Google 地圖。圖由後端向 Google 要，同一次登入看過的留著。 */
var PLACE_PICS = new Map();
function placeMap(all) {
  var spots = all.slice(0, 6).map(function (x) { return [x.lat, x.lng]; }), key = spots.join(';'), pic = el('span', { class: 'small', role: 'status', text: '讀取地圖…' });
  if (!PLACE_PICS.has(key)) {
    var job = server('getPlaceMap', spots); PLACE_PICS.set(key, job);
    job.catch(function () { PLACE_PICS.delete(key); });
    if (PLACE_PICS.size > 20) PLACE_PICS.delete(PLACE_PICS.keys().next().value);
  }
  PLACE_PICS.get(key).then(function (p) { pic.replaceWith(el('img', { src: picSrc(p), alt: '空照圖，紅色圖釘是' + (all.length > 1 ? '各處位置' : '專案位置') })); }, function () { pic.textContent = '地圖這次沒讀到，按這裡用 Google 地圖看'; });
  return el('a', { class: 'mapview place', href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(all[0].lat + ',' + all[0].lng), target: '_blank', rel: 'noopener noreferrer', 'aria-label': '用 Google 地圖打開' }, pic);
}
function placeName(x, i, all) { var s = placeSpots(x)[0]; return (all.length > 1 ? String.fromCharCode(65 + i) + '　' : '') + x.area + (s ? ' ' + s.asset.title : ''); }
/* 寬螢幕直接看得到，手機收成一塊，點開才讀圖。 */
function projectPlace(p) {
  function card(rest) { return el('div', { class: 'job spot' }, el('h2', { text: '位置' }), rest); }
  if (DB.placeError) return card(fold('位置狀態', '讀不出來', function () { return el('p', { class: 'warn', text: '位置讀不出來：' + DB.placeError }); }, { free: true }));
  var all = DB.places.filter(function (x) { return Number(x.project) === p.id; }), wait = all.filter(function (x) { return x.state === '系統定位'; }).length;
  if (!all.length) return '';
  var hint = (all.length > 1 ? all.length + ' 處，' : '') + (wait ? (all.length > 1 ? wait + ' 處' : '') + '待確認' : '已確認');
  function detail() {
    if (all.length === 1) return placeBody(all[0]);
    return [paged(all.map(function (x, i) { return [x, placeName(x, i, all)]; }), 'place', function (r) { return fold(r[1], placeState(r[0]), function () { return placeBody(r[0]); }, { free: true, one: true }); })];
  }
  if (!roomy()) { var one = fold('位置', hint, function () { return [placeMap(all)].concat(detail()); }); one.classList.add('spot'); return one; }
  return card([placeMap(all), fold('位置狀態', hint, detail)]);
}
/* ---------- 權限（只有主人看得到，後端也會擋） ---------- */
var CAN = [['edit', '修改資料', '改專案狀態。上傳謄本要連「一類謄本」一起開，更新 Access 要連「財務後台」一起開'], ['first', '一類謄本', '關掉就看不到第一類，只剩第二類'], ['fin', '財務後台', '另一個網址，和這裡一樣，再加上借款、抵押設定、買進合約、費用、現金流'], ['todo', '待辦與人脈', '看和修改'],
  ['build', '建案', '查核、缺失、請款、照片，看和修改'], ['note', '筆記與說明', 'Notion 說明、工作日誌、個人筆記。個人筆記放在「待辦」裡，要連待辦一起開才看得到'], ['price', '開價紀錄', '看、新增、作廢'], ['share', '對外分享', '產生和停用給仲介、銀行的網址，看登入紀錄']];
/* 各畫面要哪些權限；沒開的選單不出現，網址也進不去。 */
var GATE = { upload: ['edit', 'first'], update: ['edit', 'fin'], shares: ['share'], print: ['share'], finance: ['fin'], loan: ['fin'], todos: ['todo'], building: ['build'], access: ['owner'] };
/* 這幾個畫面只在財務後台，其他兩邊都一樣。 */
var FIN_ONLY = ['finance', 'loan', 'update'];
function allowed(name) { return (FIN || FIN_ONLY.indexOf(name) < 0) && (GATE[name] || []).every(function (k) { return DB.can[k]; }); }
function showAccess() {
  var body = el('div', {}, el('p', { role: 'status', text: '讀取中…' })), top = el('div', {}), mem = seen(), working = false;
  var add = el('button', { type: 'button', class: 'go line', text: '加一個人', 'aria-expanded': 'false' });
  add.addEventListener('click', function () { var on = !top.firstChild; top.textContent = ''; add.setAttribute('aria-expanded', String(on)); if (on) { top.append(form()); top.querySelector('input').focus(); } });
  main.append(el('div', { class: 'headline' }, el('h1', { text: '權限' }), el('div', { class: 'actions' }, add)),
    el('p', { class: 'small', text: '按一下就開或關，馬上生效。對方已經打開的畫面要重新整理才會變，但關掉的功能當下就不能再用。你自己固定全開，不會列在這裡。' }), top, body);
  function form() {
    var email = el('input', { type: 'email', maxlength: 80, autocomplete: 'off', placeholder: '對方的 Gmail' }), name = el('input', { type: 'text', maxlength: 20 }), ok = el('button', { type: 'button', class: 'go', text: '加進名單' }), warn = el('div', {});
    ok.addEventListener('click', function () { send(ok, warn, ['addAccess', email.value, name.value], name.value.trim() + ' 加好了，現在只能查詢。', function () { add.click(); }); });
    return el('div', { class: 'job', style: 'margin:0 0 16px' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', { class: 'grow' }, 'Google 信箱', email), el('label', {}, '姓名', name), ok), warn,
      el('p', {}, el('b', { text: '新帳號還要多做一次：' }), 'Google Auth Platform → 目標對象 → 測試使用者，加同一個信箱，「儲存」要按兩次。沒加的話，對方登入會被 Google 擋下來。'));
  }
  async function send(button, warn, args, text, done) {
    if (working) return;
    working = true; button.disabled = true; warn.textContent = '';
    try { var d = await server.apply(null, args); if (done) done(); draw(d); toast(text); }
    catch (e) { button.disabled = false; warn.append(el('p', { class: 'warn', role: 'alert', text: '沒有改成功：' + reason(e) })); }
    working = false;
  }
  function toggle(p, key, label, hint, on, warn, off) {
    var b = el('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(on), disabled: off }, el('span', { class: 'what' }, el('b', { text: label }), el('span', { class: 'small', text: hint })), el('span', { class: 'knob', text: on ? '開' : '關' }));
    b.addEventListener('click', function () { send(b, warn, ['saveAccess', p.email, key, !on], p.name + '：' + label + (on ? '關掉了' : '打開了')); });
    return b;
  }
  function draw(d) {
    body.textContent = '';
    body.append(d.people.length ? el('div', { class: 'job', style: 'margin:0' }, paged(d.people, 'people', function (p) {
      var n = CAN.filter(function (c) { return p.can[c[0]]; }).length;
      return fold(p.name || p.email, p.on ? n === CAN.length ? '全部打開' : n ? '開了 ' + n + ' 項，共 ' + CAN.length + ' 項' : '只能查詢' : el('span', { class: 'tag red', text: '已停用' }), function () {
        var warn = el('div', {});
        return [el('p', { class: 'small', text: p.email }), warn, el('div', { class: 'switches' }, toggle(p, 'on', '整個帳號', p.on ? '能登入，查詢地號、專案和二類謄本' : '不能登入。下面的設定會留著', p.on, warn), CAN.map(function (c) { return toggle(p, c[0], c[1], c[2], p.can[c[0]], warn, !p.on); }))];
      }, { open: d.people.length === 1 || mem.open === (p.name || p.email) });
    })) : el('p', { text: '名單是空的，現在只有你能進來。' }),
      el('div', { style: 'margin-top:28px' }, fold('修改紀錄', d.log.length ? '最近 ' + slash(d.log[0].at) : '還沒有', function () {
        return d.log.length ? list('accesslog', ['時間', '對象', '改了什麼', '誰改的'], d.log, function (r) { return [slash(r.at), r.who.replace(/（[^（]*@[^）]*）$/, ''), r.what, r.by]; }) : el('p', { text: '還沒有改過。' });
      }, { free: true })));
  }
  /* 財務密碼：只能打開重設，看不到密碼。只有財務後台有這一塊。 */
  function passBox(rows) {
    var says = { open: function (r) { return '重設開著，' + (r.till ? r.till + ' 前有效' : '有效中'); }, none: function () { return '還沒設定'; }, dead: function () { return '已鎖住，錯了 10 次'; }, wait: function (r) { return '錯太多次，' + r.till + ' 以後才能再試'; }, ask: function (r) { return '已設定' + (r.last ? '，上次進來 ' + slash(r.last) : '') + (r.bad ? '，之後錯 ' + r.bad + ' 次' : ''); } };
    pw.textContent = '';
    pw.append(fold('財務密碼', rows.some(function (r) { return r.mode === 'dead'; }) ? '有人被鎖住' : rows.length + ' 人', function () {
      return [el('p', { class: 'small', text: '看不到任何人的密碼，只能讓對方重設。你自己的按右上角「改密碼」。' }), rows.length ? null : el('p', { text: '沒有其他人能進財務後台。' })].concat(rows.map(function (r) {
        var b = el('button', { type: 'button', class: 'go line', text: r.mode === 'none' ? '讓 ' + r.name + ' 設定' : '讓 ' + r.name + ' 重設' }), warn = el('div', {});
        b.addEventListener('click', async function () { b.disabled = true; try { passBox(await server('openPass', r.email)); toast('打開了，請 ' + r.name + ' 30 分鐘內設好'); } catch (e) { b.disabled = false; warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); } });
        return el('div', { class: 'passrow' }, el('div', {}, el('b', { text: r.name }), el('div', { class: 'small', text: says[r.mode](r) })), b, warn);
      }));
    }, { open: true, free: true }));
  }
  var pw = el('div', { style: 'margin-top:28px' });
  if (FIN) { main.append(pw); server('listPass').then(passBox).catch(function (e) { pw.append(el('p', { class: 'warn', text: reason(e) })); }); }
  server('listAccess').then(draw).catch(function (e) { body.textContent = ''; body.append(el('p', { class: 'warn', text: reason(e) })); });
}
/* ---------- 地籍圖 ---------- */
/* 打開專案就讀，最新一張直接看得到。同一次登入讀過的留著，重新整理會再查一次雲端。 */
var MAPS = {}, MAP_PICS = {};
function mapPic(pid, key) {
  var k = pid + '|' + key;
  if (!MAP_PICS[k]) MAP_PICS[k] = server('getMap', pid, key).catch(function (e) { delete MAP_PICS[k]; return { error: reason(e) }; });
  return MAP_PICS[k];
}
function mapName(m) { return m.date ? slash(m.date) : '沒有日期'; }
async function openMap(pid, m, btn, warn) {
  if (btn.disabled) return;
  var tab = window.open('', '_blank'), old = btn.textContent;
  warn.textContent = ''; btn.disabled = true; btn.textContent = '開啟中…';
  try {
    var r = await server('getMap', pid, m.key, true), url = URL.createObjectURL(new File([Uint8Array.from(atob(r.base64), function (c) { return c.charCodeAt(0); })], r.name, { type: r.type }));
    if (tab && !tab.closed) tab.location.href = url;
    else { var a = el('a', { href: url, download: r.name }); document.body.append(a); a.click(); a.remove(); }
  } catch (e) { if (tab) tab.close(); warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); }
  btn.disabled = false; btn.textContent = old;
}
/* 放大：圖用原本大小，框裡可以上下左右移動；要更清楚就開原檔。 */
function bigMap(pid, m, pic) {
  var warn = el('div', {}), open = el('button', { type: 'button', class: 'go line', text: '打開原檔' }), close = el('button', { type: 'button', class: 'go', text: '關閉' });
  var box = el('dialog', { class: 'photobox mapbox', 'aria-label': '地籍圖' }, el('div', { class: 'mapfull', tabindex: '0' }, el('img', { src: picSrc(pic), alt: m.name })), el('p', { class: 'small', text: m.name }), warn, el('div', { class: 'actions' }, open, close));
  open.addEventListener('click', function () { openMap(pid, m, open, warn); });
  close.addEventListener('click', function () { box.close(); });
  box.addEventListener('click', function (e) { if (e.target === box) box.close(); });
  box.addEventListener('close', function () { box.remove(); });
  document.body.append(box); box.showModal();
}
function mapShow(pid, m, box, given) {
  box.textContent = ''; box.append(el('p', { class: 'small', role: 'status', text: '讀取地籍圖…' }));
  (given ? Promise.resolve(given) : mapPic(pid, m.key)).then(function (pic) {
    var warn = el('div', {}), open = link('打開原檔', function () { openMap(pid, m, open, warn); });
    box.textContent = '';
    if (pic.error) box.append(el('p', { class: 'warn', text: pic.error }));
    else box.append(el('button', { type: 'button', class: 'mapview', 'aria-label': '放大 ' + m.name, on: { click: function () { bigMap(pid, m, pic); } } }, el('img', { src: picSrc(pic), alt: m.name })));
    box.append(el('p', { class: 'small' }, m.name, '　', open), warn);
  });
}
/* 有登記地號的圖才比得出來；有一張沒登記，就不能說哪筆不在圖上。 */
function offMap(p, maps) {
  var on = {}, sure = maps.length > 0;
  maps.forEach(function (m) { var d = m.doc && DB.docs.filter(function (x) { return x.id === m.doc; })[0]; if (!d || !d.targets.length) { sure = false; return; } d.targets.forEach(function (t) { on[t.asset] = true; }); });
  return sure ? p.lands.filter(function (a) { return !on[a.id]; }) : [];
}
function mapsOf(p) {
  if (!MAPS[p.id]) { MAPS[p.id] = server('listMaps', p.id); MAPS[p.id].catch(function () { delete MAPS[p.id]; }); }
  return MAPS[p.id];
}
function projectMap(p) {
  if (!p.lands.length) return '';
  var body = el('div', {}, el('p', { class: 'small', role: 'status', text: '讀取地籍圖…' })), box = el('div', { class: 'job map' }, el('h2', { text: '地籍圖' }), body);
  function draw(d) {
    body.textContent = '';
    if (d.warn) body.append(el('p', { class: 'warn', text: d.warn }));
    var cad = d.cads.length ? fold('CAD 檔', d.cads.length + ' 個', function () { return [el('p', { class: 'small', text: '網頁不能預覽 CAD' + (DB.can.owner ? '，請點上面的「謄本」，用雲端資料夾連結下載。' : '。') }), el('div', {}, d.cads.map(function (n) { return el('p', { text: n }); }))]; }, { free: true }) : '';
    if (!d.maps.length) { body.append(el('p', { text: d.cads.length ? '只有 CAD 檔，網頁不能預覽。' : '雲端還沒有地籍圖。' }), cad); return; }
    var first = el('div', {}), off = offMap(p, d.maps);
    body.append(first);
    mapShow(p.id, d.maps[0], first, d.pic);
    if (off.length) body.append(el('p', { class: 'small', text: '圖上沒有標到：' + off.slice(0, 6).map(function (a) { return a.title; }).join('、') + (off.length > 6 ? ' 等 ' + off.length + ' 筆' : '') }));
    if (d.maps.length > 1) body.append(fold('其他地籍圖', (d.maps.length - 1) + ' 張', function () {
      return el('div', {}, d.maps.slice(1).map(function (m) { return fold(mapName(m), '', function () { var one = el('div', {}); mapShow(p.id, m, one); return one; }, { free: true, one: true }); }));
    }, { free: true }));
    body.append(cad);
  }
  function load() {
    mapsOf(p).then(draw, function (e) { body.textContent = ''; body.append(el('p', { class: 'warn', role: 'alert', text: '地籍圖沒讀到：' + reason(e) }), link('再試一次', function () { body.textContent = '讀取地籍圖…'; load(); })); });
  }
  load();
  return box;
}
/* ---------- 建案進度圖：階段進度條、甘特圖 ----------
   都從查核項目現在的狀態算，改完重畫就對。過去的施作紀錄在後台的 BUILD_WORK，沒有的建案就只有確認日期和預計施作。 */
var CHART_KIND = { ok: ['✓', '已確認'], rec: ['↻', '有施作紀錄，待複查'], bad: ['✕', '有缺失'], none: ['?', '沒找到紀錄，要問'], todo: ['○', '還沒做完'], no: ['–', '決定不做'] };
var CHART_ORDER = Object.keys(CHART_KIND), CHART_LIST = ['bad', 'none', 'todo', 'rec', 'ok', 'no'], CHART_LATE = '過了還沒確認', NO_STAGE = '還沒分階段';
/* 「待查」分兩種：後台清單有列的、整理以後又拍了照片的、缺失都改好的，算有施作紀錄。不看文字猜。
   自己加的是新的事，和排程「還沒填」一樣算還沒做。 */
function chartKind(c, seed) {
  if (isGone(c)) return 'no';
  if (c.state === '已確認') return 'ok';
  if (c.state === '有缺失') return 'bad';
  if (c.state === '未到') return 'todo';
  return (seed.record || []).indexOf(c.id) >= 0 || photoIds(c.photo).length > ((seed.photos || {})[c.id] || 0) || (faultsOf(c.id).length && !openBad(c).length) ? 'rec' : c.kind === '自己加的' ? 'todo' : 'none';
}
function chartIcon(k, title) { return el('span', { class: 'ci ' + k, 'aria-hidden': 'true', title: title || null, text: CHART_KIND[k][0] }); }
function showChart(body, pid, checks, order, plans, home) {
  var seed = DB.building.work[pid] || {}, now = home.chart || 'bar', box = el('div', { class: 'chart' });
  var stages = order.concat((seed.work || []).map(function (w) { return w[0]; })).filter(function (s, i, a) { return s !== NO_STAGE && a.indexOf(s) === i; }).concat(order.indexOf(NO_STAGE) >= 0 ? NO_STAGE : []);
  body.append(pickBar('picks', '看哪一張圖', [['bar', '階段進度條'], ['gantt', '甘特圖']], now, function (k) { if (busy) return; home.chart = k; CHECK_ASK = null; draw(); }), box);
  (now === 'gantt' ? ganttChart : barChart)(box, { pid: pid, seed: seed, checks: checks, stages: stages, plans: plans, home: home });
}
/* 一個階段一列，點了在原地展開，一次一個。parts：階段名稱以外的格子；more：展開的內容。 */
function chartRows(d, key, parts, more) {
  var list = el('div', { class: 'cstages' }), opened = null;
  d.stages.forEach(function (s) {
    var inner = el('div', { class: 'cmore', hidden: true });
    var btn = el('button', { type: 'button', class: 'chead', 'aria-expanded': 'false', on: { click: function () {
      var top = btn.getBoundingClientRect().top, on = inner.hidden;
      if (opened) opened(false);
      if (on) open(true);
      d.home[key] = on ? s : '';
      window.scrollBy(0, btn.getBoundingClientRect().top - top);   // 上面的收起來，按的這列不要跑掉
    } } }, el('b', { text: s }), parts(s));
    function open(on) { inner.textContent = ''; inner.hidden = !on; btn.setAttribute('aria-expanded', String(on)); opened = on ? open : null; if (on) inner.append(more(s)); }
    list.append(el('div', { class: 'cstage' }, btn, inner));
    if (d.home[key] === s) open(true);
  });
  return list;
}
/* 先列 6 項，其餘按了才看。 */
function chartItems(items, row) {
  var box = el('div', { class: 'citems' }, items.slice(0, PAGE).map(row)), rest = items.slice(PAGE);
  if (!rest.length) return box;
  var btn = el('button', { type: 'button', class: 'go line', text: '看其餘 ' + rest.length + ' 項', on: { click: function () { btn.remove(); rest.forEach(function (x) { box.append(row(x)); }); box.children[PAGE].querySelector('button, b').focus(); } } });
  return el('div', {}, box, btn);
}
/* 開那一項原本的明細。取消的收在它那個階段最下面。 */
function chartOpen(c) {
  if (busy) return;
  if (!isGone(c)) { openCheck(c); return; }
  var at = 's:' + c.stage, gone = DB.building.checks.filter(function (x) { return x.pid === c.pid && x.stage === c.stage && isGone(x); });
  buildHome(c.pid).gone = true; SEEN[['building', c.pid, at].join('|')] = { open: null, card: '', shown: { gone: Math.floor(gone.indexOf(c) / PAGE) + 1 } };
  go({ name: 'building', id: c.pid, tab: at });
  var g = main.querySelector('.gone'); if (g) g.scrollIntoView({ block: 'center' });
}

/* ---------- 階段進度條：一格一項 ---------- */
function barChart(box, d) {
  var all = d.checks.map(function (c) { return { c: c, k: chartKind(c, d.seed) }; });
  function of(s, by) { return all.filter(function (x) { return x.c.stage === s; }).sort(function (a, b) { return by.indexOf(a.k) - by.indexOf(b.k); }); }
  function count(list, k) { return list.filter(function (x) { return x.k === k; }).length; }
  // 標題：還沒做完的比例最高的階段。還沒分階段的不比
  var top = null;
  d.stages.forEach(function (s) {
    var list = of(s, CHART_ORDER), n = list.length - count(list, 'no'), t = count(list, 'todo');
    if (s !== NO_STAGE && t && (!top || t / n > top.t / top.n || (t / n === top.t / top.n && t > top.t))) top = { s: s, n: n, t: t };
  });
  /* 右邊的字：缺失、過了的、未到的，最多兩件；都沒有才寫沒找到紀錄的。 */
  function words(s) {
    var list = of(s, CHART_ORDER), out = [], bad = 0, live = list.filter(function (x) { return x.k !== 'no'; });
    live.forEach(function (x) { bad += openBad(x.c).length; });
    var late = live.filter(function (x) { return planState(x.c) === 'late'; }).length, todo = live.filter(function (x) { return x.k === 'todo' && planState(x.c) !== 'late'; });
    if (bad) out.push(bad + ' 處缺失沒改好');
    if (late) out.push(late + ' 項' + CHART_LATE);
    if (todo.length) out.push('還沒做完：' + todo.slice(0, 2).map(function (x) { return x.c.name; }).join('、') + (todo.length > 2 ? ' 等 ' + todo.length + ' 項' : ''));
    if (!out.length && count(list, 'none')) out.push(count(list, 'none') + ' 項沒找到紀錄');
    if (!out.length && count(list, 'rec')) out.push(count(list, 'rec') + ' 項待複查');
    return out.length ? out.slice(0, 2).join('；') : live.length ? '都確認了' : list.length ? '都決定不做' : '沒有查核項目';
  }
  box.append(el('h2', { text: top ? top.s + '：' + top.n + ' 項有 ' + top.t + ' 項還沒做完' : '沒有還沒做完的項目' }), el('p', { class: 'small', text: '一格是一個查核項目。點階段看每一項。' }),
    el('ul', { class: 'ckeys' }, CHART_ORDER.map(function (k) { return el('li', {}, chartIcon(k), CHART_KIND[k][1] + ' ', el('b', { text: String(count(all, k)) })); })),
    chartRows(d, 'chartBar', function (s) {
      var list = of(s, CHART_ORDER), say = CHART_ORDER.filter(function (k) { return count(list, k); }).map(function (k) { return CHART_KIND[k][1] + ' ' + count(list, k); }).join('、');
      return [el('span', { class: 'cells', role: 'img', 'aria-label': say || '沒有項目' }, list.map(function (x) { return chartIcon(x.k, x.c.name + '：' + CHART_KIND[x.k][1]); })), el('span', { class: 'cwords', text: words(s) })];
    }, function (s) {
      return chartItems(of(s, CHART_LIST), function (x) {
        var n = openBad(x.c).length, p = planState(x.c) && planOf(x.c.plan), note = noteOf(x.c);
        return el('div', { class: 'citem' }, chartIcon(x.k), el('div', {}, link(x.c.name, function () { chartOpen(x.c); }), el('p', { class: 'small', text: [CHART_KIND[x.k][1], x.k === 'bad' && n ? n + ' 處沒改好' : '', p ? '預計 ' + p.text + (planState(x.c) === 'late' ? '，' + CHART_LATE : '') : ''].filter(Boolean).join('　') }), note ? el('p', { class: 'small cnote', text: note }) : ''));
      });
    }),
    el('p', { class: 'small cfoot', text: '格子數是項目數，不是工程量，所以不換算成百分比。沒找到紀錄不等於現場沒做。' }));
}

/* ---------- 甘特圖 ---------- */
function dayNo(d) { var a = d.split('-').map(Number); return Date.UTC(a[0], a[1] - 1, a[2]) / 864e5; }
function monthNo(d) { return Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1; }
function monthDay(n) { return Math.floor(n / 12) + '-' + ('0' + (n % 12 + 1)).slice(-2) + '-01'; }
/* 一個階段的每一條：施作紀錄 work、確認日期 dot、預計施作 plan。照開始的日期排。 */
function ganttOf(s, d, today) {
  var from = d.seed.asOf || '', out = [], drawn = {};
  (d.seed.work || []).filter(function (w) { return w[0] === s; }).forEach(function (w) {
    var c = w[6] ? d.checks.filter(function (x) { return x.id === w[6]; })[0] : null, end = w[3], going = false;
    if (!end) {
      // 還在做：畫到今天；對應的項目確認了就畫到那天，取消了就畫到取消那天
      var cut = c && isGone(c) ? cutsOf(c).filter(function (x) { return !x.part && !x.back; }).pop() : null;
      end = c && c.state === '已確認' && c.date ? c.date : cut ? cut.date : ''; going = !end; end = end || today;
      if (c && c.state === '已確認') drawn[c.id] = true;
    }
    if (end < w[2]) end = w[2];
    out.push({ how: w[4] ? 'told' : 'work', name: w[1], from: w[2], to: end, going: going, text: going || !w[3] ? '' : w[5] });
  });
  d.checks.filter(function (c) { return c.stage === s; }).forEach(function (c) {
    if (c.state === '已確認' && !isGone(c)) { if (/^\d{4}-\d\d-\d\d$/.test(c.date) && c.date >= from && !drawn[c.id]) out.push({ how: 'dot', name: c.name, from: c.date, to: c.date, c: c }); return; }
    var state = planState(c), p = state && planOf(c.plan);
    if (p) out.push({ how: state === 'late' ? 'late' : 'plan', name: c.name, from: p.from, to: p.to, c: c, plan: p.text });
  });
  return out.sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; });
}
function ganttText(x) {
  if (x.plan) return '預計 ' + x.plan + (x.how === 'late' ? '，' + CHART_LATE : '');
  if (x.how === 'dot') return shortDate(x.from) + ' 確認做到';
  if (x.going) return shortDate(x.from) + ' 起，進行中';
  return x.text || shortDate(x.from) + (x.to === x.from ? '' : '～' + shortDate(x.to));
}
function ganttChart(box, d) {
  var today = iso(new Date()), rows = {}, all = [];
  d.stages.forEach(function (s) { rows[s] = ganttOf(s, d, today); all = all.concat(rows[s]); });
  var first = all.reduce(function (m, x) { return x.from < m ? x.from : m; }, today), last = all.reduce(function (m, x) { return x.to > m ? x.to : m; }, d.seed.finish > today ? d.seed.finish : today);
  var m0 = monthNo(first), m1 = monthNo(last) + 1, a = dayNo(monthDay(m0)), z = dayNo(monthDay(m1));
  function at(day) { return (day - a) / (z - a) * 100; }
  function line(cls, x) { return el('u', { class: cls, style: 'left:' + x + '%' }); }
  // 月份：最多約 8 格；字太近的不寫，手機再少寫一些
  var step = [1, 2, 3, 6, 12, 24, 36].filter(function (n) { return (m1 - m0) / n <= 8; })[0] || 60, ticks = [], wide = -99, slim = -99, nowAt = at(dayNo(today)), dueAt = d.seed.finish ? at(dayNo(d.seed.finish)) : -1;
  for (var m = m0; m < m1; m++) if (m === m0 || m % step === 0) {
    var x = at(dayNo(monthDay(m))), t = { x: x, text: m === m0 || m % 12 === 0 ? Math.floor(m / 12) + '/' + (m % 12 + 1) : m % 12 + 1 + ' 月', wide: x - wide >= 9 && x < 92, slim: x - slim >= 24 && x < 80 };
    if (t.wide) wide = x; if (t.slim) slim = x; ticks.push(t);
  }
  function mark(cls, x, text) { return el('span', { class: 'cmark ' + cls, style: x > 50 ? 'right:' + (100 - x) + '%' : 'left:' + x + '%', text: text }); }
  function track(list) {
    return el('span', { class: 'ctrack' }, ticks.map(function (t) { return line('', t.x); }), line('now', nowAt), d.seed.finish ? line('due', dueAt) : '',
      list.map(function (x) { var l = at(dayNo(x.from)); return el('i', { class: x.how, title: x.name + '　' + ganttText(x), style: 'left:' + l + '%' + (x.how === 'dot' ? '' : ';width:max(8px,' + (at(dayNo(x.to) + 1) - l) + '%)') }); }));
  }
  /* 右邊：最近的預計日期，過了的先；沒有就寫最後一筆紀錄。 */
  function words(s) {
    var plan = d.plans.soon.concat(d.plans.then).filter(function (c) { return c.stage === s; })[0];
    if (plan) return el('span', { class: 'cwords' + (planState(plan) === 'late' ? ' over' : ''), text: planOf(plan.plan).text + ' ' + plan.name + (planState(plan) === 'late' ? '，' + CHART_LATE : '') });
    var end = rows[s].reduce(function (m, x) { return !m || x.to >= m.to ? x : m; }, null);
    return el('span', { class: 'cwords', text: !end ? '還沒有日期' : end.going ? shortDate(end.from) + ' 起' + end.name : shortDate(end.to) + ' ' + end.name });
  }
  var going = all.filter(function (x) { return x.going; }), next = d.plans.soon.concat(d.plans.then).filter(function (c) { return planState(c) !== 'late'; })[0], late = all.filter(function (x) { return x.how === 'late'; }).length;
  var title = [going.length ? '進行中：' + going.slice(0, 2).map(function (x) { return x.name; }).join('、') + (going.length > 2 ? ' 等 ' + going.length + ' 項' : '') : '', next ? '下一個：' + planOf(next.plan).text + ' ' + next.name : ''].filter(Boolean).join('　') || (all.length ? '沒有進行中或排好時間的' : '還沒有日期可以畫');
  function key(how, text) { return el('li', {}, el('i', { class: how }), text); }
  var none = d.plans.none, empty = fold('還沒填時間 ' + none.length + ' 項', '', function () { return none.length ? paged(none, 'chartnone', planLine, 'cards2') : el('p', { text: '還沒施作的都填了時間。' }); }, { free: true, open: !!d.home.chartNone });
  empty.addEventListener('toggle', function () { d.home.chartNone = empty.open; });
  box.append(el('h2', { text: title }), el('p', { class: 'small', text: '每條從第一筆畫到最後一筆紀錄，中間不代表天天施工。點階段看細項。' }),
    el('ul', { class: 'ckeys' }, key('work', '有施作紀錄'), key('told', '只有預告或回報'), key('dot', '確認做到'), key('plan', '預計施作'), late ? key('late', '預計的' + CHART_LATE) : ''),
    el('div', { class: 'cgantt' }, el('div', { class: 'caxis', 'aria-hidden': 'true' }, el('span', {}), el('span', { class: 'ctrack' }, d.seed.finish ? mark('due', dueAt, '預定完工 ' + d.seed.finish.replace(/-0?/g, '/')) : '', mark('now', nowAt, '今天 ' + Number(today.slice(5, 7)) + '/' + Number(today.slice(8))), ticks.map(function (t) { return el('span', { class: 'cmonth' + (t.wide ? '' : ' nowide') + (t.slim ? '' : ' noslim'), style: 'left:' + t.x + '%', text: t.text }); }))),
      chartRows(d, 'chartGantt', function (s) { return [track(rows[s]), words(s)]; }, function (s) {
        return rows[s].length ? chartItems(rows[s], function (x) { return el('div', { class: 'cbar' }, x.c ? link(x.name, function () { chartOpen(x.c); }) : el('b', { text: x.name, tabindex: '-1' }), track([x]), el('span', { class: 'cwords' + (x.how === 'late' ? ' over' : ''), text: ganttText(x) })); }) : el('p', { class: 'small', text: '沒有施作紀錄，也還沒填預計施作。' });
      })),
    el('div', { class: 'gone' }, empty), d.seed.limit ? el('p', { class: 'small cfoot', text: d.seed.limit }) : '');
}
/* ---------- 學習：只看，不能改。打開才讀，登入時不讀 ---------- */
CAN.push(['learn', '學習', '看作答、批改和常犯的錯，不能改']); GATE.learn = ['learn'];
var LEARN = null, LEARN_ASK = null, LEARN_BAD = '';
/* 後端的列改成一筆一筆，新的在前。同課程同觀念最新的一筆才算數：有再考日期就是要再考。 */
function readLearn(rows) {
  var last = {}, list = rows.map(function (r) {
    return { id: r[0], date: r[1], course: r[2].trim() || '沒寫課程', idea: r[3].trim() || '沒寫觀念', ask: r[4], mine: r[5], marked: r[6], again: r[8].trim(),
      wrong: r[7].split('、').map(function (t) { return t.trim(); }).filter(function (t, i, a) { return t && a.indexOf(t) === i; }) };
  }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id, 'en', { numeric: true }); });
  list.forEach(function (x) { var k = x.course + '\n' + x.idea; x.newest = !last[k]; last[k] = true; });
  return list;
}
function learnDay(d) { return /^\d{4}-\d\d-\d\d$/.test(d) ? shortDate(d) : d; }
function learnTag(x) {
  if (!x.again) return el('span', { class: 'tag green', text: '通過' });
  if (!x.newest) return el('span', { class: 'tag', text: '後來考過了' });
  var late = /^\d{4}-\d\d-\d\d$/.test(x.again) && daysTo(x.again) < 0;
  return el('span', { class: late ? 'tag red' : 'tag blue', text: learnDay(x.again) + ' 再考' + (late ? '，過了' : '') });
}
/* 常犯的錯：次數多的在前，一樣多就看最近的。 */
function learnWrong(list) {
  var by = {}, out = [];
  list.forEach(function (x) { x.wrong.forEach(function (w) { if (!by['w' + w]) out.push(by['w' + w] = { id: 'w' + w, text: w, rows: [] }); by['w' + w].rows.push(x); }); });
  return out.sort(function (a, b) { return b.rows.length - a.rows.length || (a.rows[0].date < b.rows[0].date ? 1 : a.rows[0].date > b.rows[0].date ? -1 : 0); });
}
/* 每次從選單打開都再讀一次，學習專案剛寫的才看得到。讀過的先顯示，有不一樣才重畫。 */
function loadLearn() {
  if (LEARN_ASK) return;
  LEARN_BAD = '';
  function again() { LEARN_ASK = null; if (view.name === 'learn') { view.scroll = window.scrollY; draw(); } }
  LEARN_ASK = server('getLearn').then(function (out) {
    var text = JSON.stringify(out); if (LEARN && LEARN.text === text) { LEARN_ASK = null; return; }
    LEARN = { text: text, error: out.error || '', list: readLearn(out.rows) }; again();
  }).catch(function (e) { LEARN_BAD = reason(e); again(); });
}
function showLearn() {
  var body = el('div', { class: 'todobody' }), home = SEEN['learn||'] = SEEN['learn||'] || { open: null, shown: {} };
  main.append(el('h1', { text: '學習' }));
  if (!home.read) { home.read = true; loadLearn(); }
  if (LEARN_BAD) main.append(el('p', { class: 'warn', role: 'alert', text: (LEARN ? '沒讀到最新的，先顯示剛才讀過的：' : '學習讀不出來：') + LEARN_BAD }), el('button', { type: 'button', class: 'go line', style: 'margin-bottom:16px', text: '再讀一次', on: { click: function () { loadLearn(); draw(); } } }));
  if (!LEARN) { if (!LEARN_BAD) main.append(el('p', { role: 'status', text: '讀取中…' })); return; }
  if (LEARN.error) { main.append(el('p', { class: 'warn', text: '學習讀不出來：' + LEARN.error })); return; }
  if (!LEARN.list.length) { main.append(el('p', { text: '還沒有紀錄。' })); return; }
  var courses = LEARN.list.map(function (x) { return x.course; }).reverse().filter(function (c, i, a) { return a.indexOf(c) === i; }), where = courses.indexOf(view.id) >= 0 ? view.id : '';
  var list = LEARN.list.filter(function (x) { return !where || x.course === where; }), again = list.filter(function (x) { return x.newest && x.again; }).sort(function (a, b) { return a.again < b.again ? -1 : a.again > b.again ? 1 : 0; }), wrong = learnWrong(list), now = home.tab || 'log';
  main.append(el('div', { class: 'todos2' }, sideList(), body));
  function item(key, text, count) { return el('button', { type: 'button', 'aria-pressed': String(key === where), on: { click: function () { if (!busy) go({ name: 'learn', id: key || undefined }); } } }, el('span', { text: text }), el('span', { class: 'count', text: String(count) })); }
  function sideList() {
    var nav = el('div', { class: 'side', role: 'group', 'aria-label': '看哪一門課' }, item('', '全部', LEARN.list.length), courses.map(function (c) { return item(c, c, LEARN.list.filter(function (x) { return x.course === c; }).length); }));
    var pick = el('button', { type: 'button', class: 'sidepick', 'aria-expanded': 'false', on: { click: function () { pick.setAttribute('aria-expanded', String(nav.classList.toggle('on'))); } } }, el('b', { text: where || '全部' }));
    return el('div', {}, pick, nav);
  }
  function tabTo(k) { home.tab = k; seen().shown = {}; seen().card = ''; draw(); }
  function sub(x) { return oneLine([where ? '' : x.course, learnDay(x.date)]); }
  function part(label, text) { return text ? el('div', { class: 'learnq' }, el('span', { text: label }), text) : ''; }
  function record(x) { return card(x.id, el('b', { text: x.idea }), sub(x), function () { return [part('題目', x.ask), part('我的答案', x.mine), part('批改', x.marked), part('常犯的錯', x.wrong.join('、'))]; }, { tag: learnTag(x) }); }
  /* 從常犯的錯點一題：回紀錄，翻到那一頁、打開那一筆 */
  function openRecord(x) { home.tab = 'log'; seen().shown = { log: Math.floor(list.indexOf(x) / PAGE) + 1 }; seen().card = x.id; draw(); var d = main.querySelector('.taskcard[open]'); if (d) d.scrollIntoView({ block: 'center' }); }
  body.append(pickBar('picks three', '要看哪一種', [['log', '紀錄', list.length], ['again', '要再考', again.length], ['wrong', '常犯的錯', wrong.length]], now, tabTo));
  if (now === 'wrong') {
    body.append(wrong.length ? cards('wrong', wrong, function (w) {
      return card(w.id, el('b', { text: w.text }), oneLine([w.rows.length + ' 次', '最近 ' + learnDay(w.rows[0].date)]), function () {
        return paged(w.rows, 'in' + w.id, function (x) { return el('div', { class: 'bline learnrow' }, el('div', { class: 'blinein' }, el('button', { type: 'button', class: 'stepname', on: { click: function () { openRecord(x); } } }, el('b', { text: x.idea })), el('p', { class: 'small' }, sub(x)))); }, 'blines');
      }, {});
    }) : el('p', { text: '還沒有。' }));
    return;
  }
  var some = now === 'again' ? again : list;
  body.append(some.length ? cards(now, some, record) : el('p', { text: '沒有要再考的。' }));
}
/* ---------- 筆記本：一個主題一則筆記，下面補充，整理成 A4 ---------- */
CAN.push(['book', '筆記本', '看、寫共用的筆記和檔案，含證件']); GATE.notebook = ['book'];
var BOOK = null, BOOK_ASK = null, BOOK_BAD = '', NOTE_NEW = 'p:new', NOTE_PICS = {};
/* 還沒存的字。重畫畫面時字和檔案都留著，一則筆記一份；開新的那份叫 ''。 */
var SAYS = {};
function sayOf(topic) { return SAYS[topic] = SAYS[topic] || { text: '', files: [], secret: false, title: '', project: '', key: '' }; }
/* 每則看到哪裡，記在這台裝置：筆記的編號和時間，不記標題。 */
var BOOK_SEEN = null;
function bookSeen(n, at) {
  if (!BOOK_SEEN) { try { BOOK_SEEN = JSON.parse(localStorage.getItem('test-book-seen')) || {}; } catch (e) { BOOK_SEEN = {}; } if (typeof BOOK_SEEN !== 'object') BOOK_SEEN = {}; }
  if (at) { BOOK_SEEN[n.id] = at; try { localStorage.setItem('test-book-seen', JSON.stringify(BOOK_SEEN)); } catch (e) { /* 存不了就只記在這一頁 */ } }
  return BOOK_SEEN[n.id] || '';
}
function takeBook(out) {
  BOOK = { text: JSON.stringify(out), me: out.me, notes: out.notes.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }), points: out.points, tidy: out.tidy, list: [] };
  /* 同標題最早的是筆記，後面的是補充；最近動過的排前面。 */
  var by = {};
  BOOK.notes.forEach(function (n) { var t = by[n.topic]; if (!t) BOOK.list.push(t = by[n.topic] = { id: n.id, topic: n.topic, main: n, adds: [], at: '', points: BOOK.points.filter(function (p) { return p.topic === n.topic; }) }); else t.adds.push(n); if (n.stamp > t.at) t.at = n.stamp; });
  BOOK.list.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
  BOOK_BAD = ''; paintNew(); watchTidy();
}
/* ---------- 「整理」按鈕：叫 Claude 整理，狀態由試算表讀回來 ---------- */
var TIDY_TIMER = 0, TIDY_WAS = '';
function tidyNow(scope) { return BOOK && BOOK.tidy.jobs.filter(function (j) { return j.busy && (!scope || j.scope === scope); }).pop(); }
/* 還在整理就每 15 秒看一次；做完把摘要也重讀。 */
function watchTidy() {
  var j = tidyNow(); clearTimeout(TIDY_TIMER);
  if (j && !(j.state === '已登記' && !BOOK.tidy.on)) TIDY_TIMER = setTimeout(function () { if (!document.hidden && ['notebook', 'project'].indexOf(view.name) >= 0) loadBook(); else watchTidy(); }, 15000);
  if (TIDY_WAS && !(j && j.id === TIDY_WAS) && typeof loadBriefs === 'function') loadBriefs();
  TIDY_WAS = j ? j.id : '';
}
/* 一行狀態。scope 是「筆記:標題」或「專案:編號」。more 接在後面，例如整理後又補充了幾則。 */
function tidyLine(scope, more) {
  var j = BOOK && BOOK.tidy.jobs.filter(function (x) { return x.scope === scope; }).pop(); if (!j) return more ? el('p', { class: 'small tidy' }, more) : '';
  var who = noteTime(j.at) + ' ' + (j.who === BOOK.me ? '你' : j.who) + '按的', tag, text;
  if (j.late) { tag = ['late', '沒有回應']; text = who + '。等太久了，可以再按一次。'; }
  else if (j.state === '已登記') { tag = ['blue', '已登記']; text = who + '。' + (BOOK.tidy.on && j.busy ? '已經叫 Claude 了，大約一兩分鐘，好了這裡會變。' : BOOK.tidy.on ? '那時還沒接上 Claude，請再按一次。' : '還沒接上 Claude，不會自己開始，要跟 Claude 說「整理筆記」。'); }
  else if (j.state === '整理中') { tag = ['blue', '整理中']; text = who + '。' + noteTime(j.begun || j.at) + ' 開始，好了這裡會變。'; }
  else if (j.state === '整理好了') { tag = ['green', '整理好了']; text = noteTime(j.ended || j.at) + (j.note ? '，' + j.note : ''); }
  else { tag = ['late', '沒做成']; text = who + '。' + j.note; }
  return el('p', { class: 'small tidy', role: 'status' }, el('span', { class: 'tag ' + tag[0], text: tag[1] }), text, j.busy ? '' : more || '');
}
function tidyButton(scope, warn) {
  var pid = /^專案:/.test(scope) ? scope.slice(3) : '';
  var b = el('button', { type: 'button', class: pid ? 'go line' : 'go', text: '整理', 'aria-label': pid ? '請 Claude 整理這個專案的摘要' : '請 Claude 把這則整理成 A4', disabled: !!tidyNow(scope) });
  b.addEventListener('click', function () { b.textContent = '登記中…'; sendJob(b, warn, function () { return server('askTidy', pid ? { project: pid } : { note: scope.slice(3) }); }, takeBook, '登記了').then(function () { if (b.isConnected) b.textContent = '整理'; }); });
  return b;
}
/* 只有主人看得到：貼上叫 Claude 的網址和金鑰。金鑰存了就不再顯示。 */
function tidySetup() {
  var spot = el('div', {}), on = BOOK.tidy.on, open = link(on ? '「整理」已接上 Claude，要改' : '「整理」還沒接上 Claude，去接', function () {
    if (spot.firstChild) { spot.textContent = ''; return; }
    var url = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false' }), key = el('input', { type: 'password', autocomplete: 'off' }), warn = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來' }), off = link('取消接上', function () { sendJob(off, warn, function () { return server('setTidyHook', '', ''); }, takeBook, '取消了'); });
    save.addEventListener('click', function () { if (!url.value.trim() || !key.value.trim()) { warn.textContent = ''; warn.append(el('p', { class: 'warn', text: '兩格都要貼。' })); return; } sendJob(save, warn, function () { return server('setTidyHook', url.value, key.value); }, takeBook, '接上了，按「整理」試試'); });
    spot.append(el('div', { class: 'todoform' }, el('label', {}, '網址（Fire URL）', url), el('label', {}, '金鑰（Token）', key), el('p', { class: 'small', text: '從 Claude 的排程工作複製。存了就不會再顯示，不要貼在別的地方。' }), warn, el('div', { class: 'actions' }, save, on ? off : ''))); url.focus();
  });
  return el('div', { class: 'tidyset' }, open, spot);
}
function noteBy(topic) { return BOOK ? BOOK.list.filter(function (t) { return t.topic === topic; })[0] : null; }
function noteRows(t) { return [t.main].concat(t.adds); }
function newIn(t) { var at = bookSeen(t); return noteRows(t).filter(function (n) { return !n.mine && n.stamp > at; }); }
function newNotes() { return BOOK ? [].concat.apply([], BOOK.list.map(newIn)) : []; }
/* 選單上的數字：對方寫了幾則還沒看。 */
function paintNew() {
  var b = document.querySelector('[data-go=notebook]'), n = newNotes().length; if (!b) return;
  b.textContent = '筆記本'; if (n) b.append(' ', el('span', { class: 'newcount', text: String(n), 'aria-label': n + ' 則沒看過' }));
}
function loadBook() {
  if (BOOK_ASK) return;
  BOOK_BAD = '';
  function again() { BOOK_ASK = null; if (busy || document.querySelector('.noteedit, .notetodo')) return; if (view.name === 'notebook') redrawBook(); else if (view.name === 'project') redrawBrief(); }
  BOOK_ASK = server('getBook').then(function (out) { if (BOOK && BOOK.text === JSON.stringify(out)) { BOOK_ASK = null; return; } takeBook(out); again(); }).catch(function (e) { BOOK_BAD = reason(e); again(); });
}
/* 正在打字時重畫，游標放回去。 */
function redrawBook() {
  var box = document.activeElement, mine = box && box.matches('.say textarea, .say input'), typing = !mine && box && box.matches('main input, main textarea, main select'), at = mine ? box.selectionStart : 0, tag = mine && box.tagName;
  if (typing || document.querySelector('dialog[open]')) return;
  view.scroll = window.scrollY; draw();
  if (mine) { box = document.querySelector(tag === 'INPUT' ? '.say input[type=text]' : '.say textarea'); if (box) { box.focus({ preventScroll: true }); box.setSelectionRange(at, at); } }
}
function startBook() { if (allowed('notebook')) loadBook(); }
document.addEventListener('visibilitychange', function () { if (!document.hidden && DB && BOOK && (view.name === 'notebook' || view.name === 'project' && tidyNow())) loadBook(); });
function notesOf(pid) { return BOOK ? BOOK.list.filter(function (t) { return t.main.project === String(pid); }).map(function (t) { return { id: t.id, text: t.topic + '：' + (t.main.text || t.main.files.join('、')), files: [], who: t.main.who, at: t.at }; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; }) : []; }
function noteTime(at) { return shortDate(at.slice(0, 10)) + ' ' + at.slice(11, 16); }
function noteDay(at) { var n = daysTo(at.slice(0, 10)), d = at.slice(0, 10).split('-').map(Number); return n === 0 ? '今天' : n === -1 ? '昨天' : (d[0] === new Date().getFullYear() ? '' : d[0] + ' 年 ') + d[1] + ' 月 ' + d[2] + ' 日'; }
/* 從別的地方跳到一則：打開那個標題，翻到那一頁，框起來。 */
function openNote(id) {
  var n = BOOK && BOOK.notes.filter(function (x) { return x.id === id; })[0];
  if (!n) { toast('這則已經刪掉了。'); return; }
  SEEN['notebook|' + n.topic + '|'] = { open: null, shown: {}, found: id };
  if (view.name === 'notebook' && view.id === n.topic) draw(); else go({ name: 'notebook', id: n.topic });
  var box = document.querySelector('.found'); if (box) box.scrollIntoView({ block: 'center' });
}
/* 放進待辦：名稱先帶原文，改短就好，不用重打。 */
function noteTodo(text, pid, from, close, after) {
  var name = el('input', { type: 'text', maxlength: 100 }), project = el('select', {}, el('option', { value: '', text: '不歸專案' }), DB.projects.map(function (p) { return el('option', { value: String(p.id), selected: String(p.id) === String(pid), text: p.title }); })), warn = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來' }), day = startDate(later(0));
  name.value = text.replace(/\s+/g, ' ').trim().slice(0, 100);
  save.addEventListener('click', function () {
    var title = name.value.trim();
    sendTodo(save, warn, function () { return server('addTodo', { name: title, note: text.length > 100 ? text.slice(0, 490) : from, date: day.value(), project: project.value, group: '' }).then(function (row) { return after ? after().then(function () { return row; }, function () { return row; }) : row; }); }, '放進待辦了：' + title);
  });
  return el('div', { class: 'todoform notetodo noteedit' }, el('label', {}, '要做什麼', name), el('label', {}, '專案', project), el('div', { class: 'lab', text: '哪天處理' }), day.node, warn, el('div', { class: 'actions', style: 'margin-top:12px' }, save, link('取消', close)));
}
function secretTag() { return el('span', { class: 'tag blue', text: '證件' }); }
function isPic(name) { return /\.jpg$/.test(name); }
/* 打開檔案：照片在這裡看，PDF 開新分頁。都是按了才讀。 */
async function openNoteFile(n, i, btn) {
  if (btn.disabled) return;
  var pic = isPic(n.files[i]), tab = pic ? null : window.open('', '_blank'), said = btn.lastChild, was = said.textContent;
  btn.disabled = true; if (!pic || !btn.querySelector('img')) said.textContent = '讀取中…';
  try {
    var f = await server('getNoteFile', n.id, i);
    if (pic) showNotePic(f); else {
      var url = URL.createObjectURL(new File([Uint8Array.from(atob(f.base64), function (c) { return c.charCodeAt(0); })], f.name, { type: f.type }));
      if (tab && !tab.closed) tab.location.href = url; else { var a = el('a', { href: url, download: f.name }); document.body.append(a); a.click(); a.remove(); }
    }
  } catch (e) { if (tab) tab.close(); toast('打不開：' + reason(e)); }
  btn.disabled = false; if (said.textContent === '讀取中…') said.textContent = was;
}
function showNotePic(f) {
  var close = el('button', { type: 'button', class: 'go', text: '關閉' }), box = el('dialog', { class: 'photobox', 'aria-label': f.name }, el('div', { class: 'bigpic' }, el('img', { src: picSrc(f), alt: f.name })), el('p', { class: 'small', text: f.name }), el('div', { class: 'actions' }, close));
  close.addEventListener('click', function () { box.close(); }); box.addEventListener('click', function (e) { if (e.target === box) box.close(); }); box.addEventListener('close', function () { box.remove(); });
  document.body.append(box); box.showModal();
}
/* 一則留言的檔案。一般照片有小圖；證件和 PDF 只有一列名稱。 */
function noteFiles(n) {
  var pics = [], rows = [], need = [];
  n.files.forEach(function (name, i) {
    if (isPic(name) && !n.secret) {
      var b = el('button', { type: 'button', class: 'pic', 'aria-label': '放大 ' + name, on: { click: function () { openNoteFile(n, i, b); } } }, el('span', { text: '讀取中…' })), key = n.id + i;
      pics.push(b); need.push([b, key, i]);
    } else { var r = el('button', { type: 'button', class: 'notefile', on: { click: function () { openNoteFile(n, i, r); } } }, el('span', { text: name }), n.secret ? secretTag() : '', el('span', { text: n.secret ? '點了才顯示' : '打開' })); rows.push(r); }
  });
  if (need.length) {
    var ask = need.filter(function (x) { return !NOTE_PICS[x[1]]; });
    if (ask.length) { var job = server('getNotePics', ask.map(function (x) { return [n.id, x[2]]; })); ask.forEach(function (x, k) { NOTE_PICS[x[1]] = job.then(function (l) { if (l[k].error) delete NOTE_PICS[x[1]]; return l[k]; }, function () { delete NOTE_PICS[x[1]]; return { error: '小圖沒讀到，點了看' }; }); }); }
    need.forEach(function (x) { NOTE_PICS[x[1]].then(function (p) { x[0].textContent = ''; x[0].append(p.error ? el('span', { text: p.error }) : el('img', { src: picSrc(p), alt: n.files[x[2]] })); }); });
  }
  return n.files.length ? el('div', { class: 'notefiles' }, pics.length ? el('div', { class: 'notepics' }, pics) : '', rows) : '';
}
function projectPick(value) { return el('select', { 'aria-label': '連到哪個專案' }, el('option', { value: '', text: '不連專案' }), DB.projects.slice().sort(byId).map(function (p) { return el('option', { value: String(p.id), selected: String(p.id) === String(value), text: p.title }); })); }
function noteKey() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
/* 選檔案、拍照。照片先縮小，PDF 照原樣，一個最多 10 MB。S 是 sayOf 的那一份。 */
function notePicker(S, warn, busyBtn) {
  var list = el('div', { class: 'sayfiles' }), secret = el('input', { type: 'checkbox', checked: S.secret }), tick = el('label', { class: 'tick' }, secret, el('span', { text: '這是證件（不顯示小圖，點了才讀）' })), box = el('div', {}, list, tick);
  secret.addEventListener('change', function () { S.secret = secret.checked; });
  function files() {
    list.textContent = ''; S.key = '';
    S.files.forEach(function (f) { list.append(el('div', {}, el('span', { text: f.name }), link('不放', function () { S.files.splice(S.files.indexOf(f), 1); files(); }))); });
    tick.hidden = !S.files.length; if (!S.files.length) S.secret = secret.checked = false;
  }
  function fail(t) { warn.textContent = ''; warn.append(el('p', { class: 'warn', text: t })); }
  async function take(some) {
    warn.textContent = '';
    if (S.files.length + some.length > PAGE) { fail('一次最多放 ' + PAGE + ' 個檔案。'); return; }
    busyBtn.disabled = true;
    for (var i = 0; i < some.length; i++) {
      try {
        var f = some[i], pdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
        if (!pdf && !/^image\//.test(f.type) && !/\.(jpe?g|png|heic|webp)$/i.test(f.name)) throw new Error('只能放照片和 PDF：' + f.name);
        var blob = pdf ? f : (await shrink(f)).blob;
        if (blob.size > 10 * 1024 * 1024) throw new Error('檔案太大，一個最多 10 MB：' + f.name);
        if (blob.size + S.files.reduce(function (s, x) { return s + x.size; }, 0) > 25 * 1024 * 1024) throw new Error('這次的檔案加起來太大，請分兩次存。');
        S.files.push({ name: f.name, size: blob.size, base64: await blobText(blob) });
      } catch (e) { fail(reason(e)); }
    }
    busyBtn.disabled = false; files();
  }
  function choose(camera) {
    var input = el('input', { type: 'file', accept: camera ? 'image/*' : 'image/*,application/pdf', multiple: !camera, capture: camera ? 'environment' : null, hidden: true, 'aria-label': '檔案' });
    input.addEventListener('change', function () { var some = Array.from(input.files); input.remove(); if (some.length) take(some); });
    box.querySelectorAll('input[type=file]').forEach(function (x) { x.remove(); }); box.append(input); input.click();
  }
  files();
  return { node: box, buttons: [el('button', { type: 'button', class: 'go line', text: '拍照', on: { click: function () { choose(true); } } }), el('button', { type: 'button', class: 'go line', text: '選檔案', on: { click: function () { choose(false); } } })] };
}
/* 寫新的一則（topic 是空的），或在一則下面補充。 */
function sayBox(topic) {
  var S = sayOf(topic), fresh = !topic, warn = el('div', { role: 'alert' }), text = el('textarea', { rows: fresh ? 8 : 3, maxlength: 8000, placeholder: fresh ? '想到什麼就寫，不用排版，之後按「整理」' : '有要補充的寫在這裡…', 'aria-label': fresh ? '筆記' : '補充' }), save = el('button', { type: 'button', class: 'go send', text: '存起來' }), pick = notePicker(S, warn, save);
  var title = el('input', { type: 'text', maxlength: 30, placeholder: '例如：外勞' }), project = projectPick(S.project);
  text.value = S.text; title.value = S.title;
  text.addEventListener('input', function () { S.text = text.value; S.key = ''; }); title.addEventListener('input', function () { S.title = title.value; S.key = ''; }); project.addEventListener('change', function () { S.project = project.value; S.key = ''; });
  save.addEventListener('click', function () {
    var name = fresh ? S.title.trim().replace(/\s+/g, ' ') : topic, bad = fresh && !name ? '請寫標題。' : !S.text.trim() && !S.files.length ? '請寫點什麼，或放一個檔案。' : '';
    if (bad) { warn.textContent = ''; warn.append(el('p', { class: 'warn', text: bad })); return; }
    S.key = S.key || noteKey(); save.textContent = '儲存中…'; text.disabled = true;
    sendJob(save, warn, function () { return server('addNote', { fresh: fresh, text: S.text, topic: name, project: fresh ? S.project : '', files: S.files.map(function (f) { return { name: f.name, base64: f.base64 }; }), secret: S.secret, key: S.key }); },
      function (out) { takeBook(out); delete SAYS[topic]; if (fresh) { HOST.go(view, { name: 'notebook', id: name }); view = { name: 'notebook', id: name }; } else delete seen().shown.say; }, '記好了').then(function () { if (save.isConnected) { save.textContent = '存起來'; text.disabled = false; } });
  });
  return el('div', { class: 'say' + (fresh ? ' notecard' : '') }, fresh ? [el('label', {}, '標題', title), el('label', {}, '連到專案（可以不選）', project)] : '', text, pick.node, warn, el('div', { class: 'saybar' }, pick.buttons, save));
}
/* 來源：誰、哪天寫的。沒有來源的重點不該出現，照實寫「沒寫來源」。 */
function pointFrom(p) {
  var all = p.from.map(function (id) { return BOOK.notes.filter(function (n) { return n.id === id; })[0]; }).filter(Boolean).map(function (n) { return n.who + ' ' + shortDate(n.at.slice(0, 10)); });
  return all.length ? all.filter(function (x, i, a) { return a.indexOf(x) === i; }).join('、') : p.kind === '要處理' ? 'Claude 建議' : p.kind === '不確定' ? '要你們補' : p.kind === '文件' ? '' : '沒寫來源';
}
/* 整理好的 A4。和列印土地資料用同一種紙，一頁放不下就自己接第 2 頁，字不縮小。 */
function noteA4(t) {
  function of(k) { return t.points.filter(function (p) { return p.kind === k; }); }
  function rows(k, mark) { var l = of(k); return l.length ? [el('h3', { text: k === '要處理' ? '要處理的' : k === '不確定' ? '還不確定的' : k }), el('table', { class: mark ? 'mark' : '' }, el('tbody', {}, l.map(function (p) { return el('tr', {}, el('td', { text: mark || p.item }), el('td', { text: (mark && p.item ? p.item + '：' : '') + p.text }), el('td', { text: pointFrom(p) })); })))] : ''; }
  var at = t.points[0].at, used = noteRows(t).filter(function (n) { return n.at <= at; }), adds = {};
  used.slice(1).forEach(function (n) { adds[n.who] = (adds[n.who] || 0) + 1; });
  var body = [el('div', { class: 'ptop' }, el('h2', { text: t.topic }), el('p', {}, '整理日期 ' + slash(at.slice(0, 10)), el('br'), '依 ' + t.main.who + ' 的筆記' + Object.keys(adds).map(function (w) { return '、' + w + ' 的 ' + adds[w] + ' 則補充'; }).join(''), el('br'), '由 Claude 整理，原文在筆記本')),
    of('開頭').map(function (p) { return el('p', { class: 'lead', text: p.text }); }), rows('重點'), rows('要處理', '□'), rows('不確定', '？'), rows('文件')];
  return el('table', { class: 'paper notepaper' }, el('thead', {}, el('tr', {}, el('td'))), el('tbody', {}, el('tr', {}, el('td', {}, el('div', {}, body)))), el('tfoot', {}, el('tr', {}, el('td'))));
}
function printNote(t) {
  var old = document.title, out = el('div', { id: 'printing' }, noteA4(t));
  function clean() { out.remove(); document.title = old; window.removeEventListener('afterprint', clean); }
  document.querySelectorAll('#printing').forEach(function (x) { x.remove(); });
  document.title = t.points[0].at.slice(0, 10) + '--' + t.topic.replace(/[\\/:*?"<>|]/g, ' '); document.body.append(out);
  window.addEventListener('afterprint', clean); window.print();
}

function showNotebook() {
  var home = SEEN['notebook||'] = SEEN['notebook||'] || { open: null, shown: {} }, body = el('div', { class: 'todobody' });
  var box = el('input', { type: 'search', autocomplete: 'off', placeholder: '例如：合約', 'aria-label': '找筆記' }), finder = el('div', { class: 'filters', hidden: home.q === undefined }, box), find = el('button', { type: 'button', class: 'go line', text: '找筆記', 'aria-expanded': String(home.q !== undefined) });
  main.append(el('div', { class: 'headline' }, el('h1', { text: '筆記本' }), BOOK && BOOK.list.length ? find : ''), finder);
  if (!home.read) { home.read = true; loadBook(); }
  if (BOOK_BAD) main.append(el('p', { class: 'warn', role: 'alert', text: (BOOK ? '沒讀到最新的，先顯示剛才讀過的：' : '筆記本讀不出來：') + BOOK_BAD }), el('button', { type: 'button', class: 'go line', style: 'margin-bottom:16px', text: '再讀一次', on: { click: function () { loadBook(); draw(); } } }));
  if (!BOOK) { if (!BOOK_BAD) main.append(el('p', { role: 'status', text: '讀取中…' })); return; }
  var want = view.id || '', a4 = /^a4:/.test(want), fresh = want === NOTE_NEW || !BOOK.list.length, t = fresh ? null : noteBy(a4 ? want.slice(3) : want) || BOOK.list[0], mem = seen();
  if (t) { mem.fresh = newIn(t).map(function (n) { return n.id; }).concat(mem.fresh || []); bookSeen(t, t.at); paintNew(); }
  box.value = home.q || '';
  find.addEventListener('click', function () { finder.hidden = !finder.hidden; find.setAttribute('aria-expanded', String(!finder.hidden)); home.q = finder.hidden ? undefined : ''; box.value = ''; paint(); if (!finder.hidden) box.focus(); });
  box.addEventListener('input', function () { home.q = box.value; delete seen().shown.hit; paint(); });
  main.append(el('div', { class: 'todos2' }, sideList(), body), DB.can.owner ? tidySetup() : '');
  paint();

  function open(id) { if (busy) return; home.q = undefined; go({ name: 'notebook', id: id }); }
  function sideList() {
    function item(x, cls) { var n = newIn(x).length; return el('button', { type: 'button', class: cls || null, 'aria-pressed': String(x === t), on: { click: function () { open(x.topic); } } }, el('span', { text: x.topic }), el('span', { class: 'count' }, n ? el('span', { class: 'newcount', text: String(n), 'aria-label': n + ' 則沒看過' }) : shortDate(x.at.slice(0, 10)))); }
    var linked = DB.projects.filter(function (p) { return notesOf(p.id).length; }).sort(byId), plist = el('div', { hidden: !home.byProject }, linked.map(function (p) { return [el('p', { class: 'sidehead', text: p.title }), BOOK.list.filter(function (x) { return x.main.project === String(p.id); }).map(function (x) { return item(x, 'inner'); })]; }));
    var more = el('button', { type: 'button', class: 'others', 'aria-expanded': String(!plist.hidden), on: { click: function () { plist.hidden = !plist.hidden; home.byProject = !plist.hidden; more.setAttribute('aria-expanded', String(!plist.hidden)); } } }, el('span', { text: '依專案看' }), el('span', { class: 'count', text: linked.length + ' 個' }));
    var rest = BOOK.list.slice(PAGE), at = BOOK.list.indexOf(t), old = el('div', { hidden: !(home.all || at >= PAGE) }, rest.map(function (x) { return item(x); }));
    var all = el('button', { type: 'button', class: 'others', 'aria-expanded': String(!old.hidden), on: { click: function () { old.hidden = !old.hidden; home.all = !old.hidden; all.setAttribute('aria-expanded', String(!old.hidden)); } } }, el('span', { text: '比較舊的' }), el('span', { class: 'count', text: rest.length + ' 則' }));
    var nav = el('div', { class: 'side', role: 'group', 'aria-label': '看哪一則' }, BOOK.list.slice(0, PAGE).map(function (x) { return item(x); }), rest.length ? [all, old] : '', el('button', { type: 'button', class: 'notenew', 'aria-pressed': String(fresh), on: { click: function () { open(NOTE_NEW); } } }, el('span', { text: '＋ 新筆記' })), linked.length ? [el('hr'), more, plist] : '');
    var pick = el('button', { type: 'button', class: 'sidepick', 'aria-expanded': 'false', on: { click: function () { pick.setAttribute('aria-expanded', String(nav.classList.toggle('on'))); } } }, el('b', { text: t ? t.topic : '新筆記' }));
    return el('div', {}, pick, nav);
  }
  function paint() {
    body.textContent = '';
    var word = norm(home.q || '').trim();
    if (word) {
      var hit = BOOK.notes.filter(function (n) { var hay = norm([n.text, n.topic, n.who, n.files.join(' '), n.project && DB.project[n.project] ? DB.project[n.project].title : ''].join(' ')); return word.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; }); }).reverse();
      body.append(el('p', { role: 'status', text: hit.length ? '找到 ' + hit.length + ' 則' : '找不到，換個字試試。' }));
      if (hit.length) body.append(paged(hit, 'hit', function (n) { return el('div', { class: 'bline' }, el('div', { class: 'blinein' }, el('button', { type: 'button', class: 'stepname', on: { click: function () { home.q = undefined; openNote(n.id); } } }, el('b', { text: short(n.text || n.files.join('、'), 60) })), el('p', { class: 'small', text: [n.topic, n.who, noteTime(n.at)].join('　') }))); }, 'pointbox blines'));
      return;
    }
    if (fresh) { if (!BOOK.list.length) body.append(el('p', { text: '還沒有筆記，寫第一則。' })); body.append(el('h2', { class: 'notetitle', style: 'margin-bottom:12px', text: '新筆記' }), sayBox('')); return; }
    if (a4 && t.points.length) paintA4(); else paintNote();
  }
  function after() { var at = t.points.length ? t.points[0].at : ''; return at ? noteRows(t).filter(function (n) { return n.stamp > at; }) : []; }
  function top(extra) {
    var warn = el('div', {}), late = after(), p = t.main.project && DB.project[t.main.project];
    body.append(el('div', { class: 'notetop' }, el('h2', { class: 'notetitle', text: t.topic }), extra, tidyButton('筆記:' + t.topic, warn)), warn,
      tidyLine('筆記:' + t.topic, late.length ? [el('span', { class: 'tag blue', text: '之後又改了 ' + late.length + ' 則' }), '再按「整理」就會放進去。'] : '') || el('p', { class: 'small tidy', text: '寫好後按「整理」，Claude 會整理成一張 A4，原文不會動。' }), p ? el('div', { class: 'below', style: 'margin:0 0 8px' }, link('專案：' + p.title, function () { go({ name: 'project', id: p.id }); })) : '');
  }
  function paintNote() {
    top(t.points.length ? el('button', { type: 'button', class: 'go line', text: '看 A4', on: { click: function () { open('a4:' + t.topic); } } }) : '');
    body.append(card(t.main, true), addsBox());
  }
  function paintA4() {
    top(el('button', { type: 'button', class: 'go line', text: '回筆記', on: { click: function () { open(t.topic); } } }));
    var sheet = el('div', { class: 'sheet' }, noteA4(t)), pages = el('p', { class: 'small', role: 'status' }), jobs = t.points.filter(function (p) { return p.kind === '要處理' && !p.state; });
    function fit() { var x = sheet.firstChild; if (!sheet.isConnected) { window.removeEventListener('resize', fit); return; } x.style.zoom = 1; var n = Math.ceil(x.tBodies[0].querySelector('div').offsetHeight / 1015); x.style.zoom = Math.min(1, sheet.clientWidth / 796); pages.textContent = n > 1 ? '內容比較多，會印超過 1 頁。' : ''; }
    body.append(el('div', { class: 'actions', style: 'margin:0 0 10px' }, el('button', { type: 'button', class: 'go line', text: '列印、存成 PDF', on: { click: function () { printNote(t); } } })), pages);
    body.append(sheet); fit(); window.addEventListener('resize', fit);
    if (DB.can.todo && jobs.length) body.append(el('div', { class: 'pointbox', style: 'margin-top:16px' }, el('h2', { text: '要處理的，可以放進待辦' }), paged(jobs, 'jobs', function (p) {
      var under = el('div', {});
      return el('div', { class: 'advice' }, el('div', { text: (p.item ? p.item + '：' : '') + p.text }), el('div', { class: 'actions' }, el('button', { type: 'button', class: 'go line', text: '放進待辦', on: { click: function () { if (under.firstChild) { under.textContent = ''; return; } under.append(noteTodo(p.text, t.main.project, '筆記本「' + t.topic + '」', function () { under.textContent = ''; }, function () { return server('markPoint', p.id, '已放進待辦').then(takeBook); })); } } })), under);
    })));
  }
  /* 補充一次 6 則，新的在下面。 */
  function addsBox() {
    var m = seen(), last = Math.max(1, Math.ceil(t.adds.length / PAGE)), list = el('div', {}), old = el('div', { class: 'noteold' }), young = el('div', { class: 'noteold' });
    if (m.found) { var at = t.adds.map(function (n) { return n.id; }).indexOf(m.found); if (at >= 0) m.shown.say = Math.ceil((t.adds.length - at) / PAGE); }
    function show(n, moved) {
      n = m.shown.say = Math.min(Math.max(n, 1), last); list.textContent = old.textContent = young.textContent = '';
      var end = t.adds.length - (n - 1) * PAGE, left = Math.max(0, end - PAGE);
      if (left) old.append(el('button', { type: 'button', class: 'go line', text: '看更早的 ' + Math.min(PAGE, left) + ' 則', on: { click: function () { m.found = ''; show(n + 1, true); } } }));
      if (n > 1) young.append(el('button', { type: 'button', class: 'go line', text: '看比較新的', on: { click: function () { m.found = ''; show(n - 1, true); } } }));
      t.adds.slice(left, end).forEach(function (x) { list.append(card(x)); });
      if (moved) list.scrollIntoView({ block: 'nearest' });
    }
    show(m.shown.say || 1);
    return el('div', { class: 'notecard' }, el('h3', { text: '補充' }), old, list, young, sayBox(t.topic));
  }
  function card(n, isMain) {
    var under = el('div', {}), at = t.points.length ? t.points[0].at : '', acts = el('div', { class: 'noteacts' }), box = el('div', { class: (isMain ? 'notecard' : 'noteadd') + (mem.found === n.id ? ' found' : '') });
    function close() { under.textContent = ''; }
    if (DB.can.todo) acts.append(link('放進待辦', function () { if (under.firstChild) { close(); return; } under.append(noteTodo(isMain ? t.topic : n.text || n.files.join('、'), t.main.project, '筆記本「' + t.topic + '」' + noteTime(n.at) + ' ' + n.who, close)); under.querySelector('input').focus(); }));
    if (n.mine) acts.append(link('修改', function () { box.replaceWith(editBox(n, box, isMain)); }));
    acts.querySelectorAll('.link').forEach(function (b) { b.classList.add('notelink'); });
    box.append(el('div', { class: 'notehead' }, isMain ? el('h3', { text: '筆記' }) : el('b', { text: n.who }), el('span', { class: 'small', text: (isMain ? n.who + '　' : '') + noteTime(n.edited ? n.stamp : n.at) + (n.edited ? ' 改過' : '') + (at && n.stamp > at ? '　整理之後的' : '') }), (mem.fresh || []).indexOf(n.id) >= 0 ? el('span', { class: 'tag green', text: '新' }) : '', acts), n.text ? el('div', { class: 'notetext' }, words(n.text)) : '', noteFiles(n), under);
    return box;
  }
  function editBox(n, was, isMain) {
    var text = el('textarea', { rows: isMain ? 10 : 4, maxlength: 8000, 'aria-label': isMain ? '筆記' : '補充' }), warn = el('div', {}), secret = el('input', { type: 'checkbox', checked: n.secret }), title = el('input', { type: 'text', maxlength: 30 }), project = projectPick(n.project), save = el('button', { type: 'button', class: 'go', text: '存起來' }), box;
    text.value = n.text; title.value = n.topic;
    save.addEventListener('click', function () {
      var name = isMain ? title.value.trim().replace(/\s+/g, ' ') : n.topic;
      sendJob(save, warn, function () { return server('editNote', n.id, n.stamp, { text: text.value, topic: name, project: isMain ? project.value : '', secret: secret.checked }); }, function (out) { takeBook(out); if (name !== n.topic) { HOST.go(view, { name: 'notebook', id: name }); view = { name: 'notebook', id: name }; } }, '改好了');
    });
    var drop = link('刪掉', function () {
      sendJob(drop, warn, function () { return server('dropNote', n.id, n.stamp); }, function (out) { drop.stamp = out.stamp; delete out.stamp; takeBook(out); }, '刪掉了', function () { sendJob(null, null, function () { return server('dropNote', n.id, drop.stamp, true); }, function (out) { delete out.stamp; takeBook(out); }, '放回來了'); });
    });
    return box = el('div', { class: 'todoform noteedit' }, isMain ? [el('label', {}, '標題', title), el('label', {}, '連到專案', project)] : '', el('label', {}, isMain ? '筆記' : '補充', text), n.files.length ? el('label', { class: 'tick' }, secret, el('span', { text: '檔案是證件（不顯示小圖）' })) : '', warn, el('div', { class: 'actions' }, save, link('取消', function () { box.replaceWith(was); }), drop));
  }
}
/* ---------- 專案摘要：開發方向、現況、評估過的、相關筆記 ---------- */
/* Claude 整理好寫進試算表；這裡只看、改、補答案。第一次打開專案才讀。 */
var BRIEFS = null, BRIEF_ASK = null, BRIEF_BAD = '';
function loadBriefs() {
  if (BRIEF_ASK || !DB.can.todo) return;
  BRIEF_ASK = server('getBriefs').then(function (out) { BRIEFS = out; BRIEF_ASK = null; if (view.name === 'project' && !busy && (DB.can.book || out.rows.some(function (r) { return r.project === String(view.id); }))) redrawBrief(); }).catch(function (e) { BRIEF_BAD = reason(e); BRIEF_ASK = null; });
}
/* 晚一點讀到的摘要，不打斷正在填的東西。 */
function redrawBrief() { var a = document.activeElement; if (document.querySelector('dialog[open], main form, .todoform') || a && a.matches('main input, main textarea, main select')) return; view.scroll = window.scrollY; draw(); }
function putBrief(row) { BRIEFS.rows = BRIEFS.rows.map(function (r) { return r.id === row.id ? row : r; }); }
/* 出處：點了跳到原本那一筆。那一筆不在了就只寫文字。 */
function briefFrom(text, link_, p) {
  var m = /^(\w+):(.*)$/.exec(link_), id = m && m[2], fn = null;
  if (m && m[1] === 'todo') { var t = DB.todos.filter(function (x) { return x.id === id; })[0]; if (t) fn = function () { query.t = t.name; go({ name: 'todos' }); seen().card = t.open ? t.job.id : t.id; draw(); }; }
  if (m && m[1] === 'contact') { var all = contactGroup().all, at = all.map(function (c) { return c.id; }).indexOf(id); if (at >= 0) fn = function () { query.t = undefined; SEEN['todos||'] = Object.assign(SEEN['todos||'] || { open: null, shown: {} }, { tab: 'all' }); SEEN['todos|people|'] = { open: null, shown: { peopleall: Math.floor(at / PAGE) + 1 }, card: id }; go({ name: 'todos', id: 'people' }); }; }
  if (m && m[1] === 'price' && DB.can.price) fn = function () { projectHome().tab = 'price'; view.scroll = window.scrollY; draw(); var x = document.querySelector('.part'); if (x) x.scrollIntoView({ block: 'center' }); };
  if (m && m[1] === 'note' && typeof openNote === 'function' && BOOK && BOOK.notes.some(function (n) { return n.id === id; })) fn = function () { openNote(id); };
  return text ? el('span', {}, '出處：', fn ? link(text, fn) : text) : '';
}
function briefBox(p) {
  if (!DB.can.todo) return '';
  if (!BRIEFS && !BRIEF_BAD) loadBriefs();
  var rows = BRIEFS ? BRIEFS.rows.filter(function (r) { return r.project === String(p.id); }) : [], notes = typeof notesOf === 'function' && DB.can.book ? notesOf(p.id).slice().reverse() : [];
  var tidyOn = DB.can.book && typeof tidyButton === 'function' && BOOK && BRIEFS, tidyBad = el('div', {});
  if (!rows.length && !notes.length) return tidyOn ? el('section', { class: 'brief none', 'aria-label': '摘要' }, el('div', { class: 'briefhead' }, el('b', { text: '摘要' }), el('span', { class: 'small', text: '還沒有整理' }), tidyButton('專案:' + p.id, tidyBad)), tidyBad, tidyLine('專案:' + p.id)) : '';
  var home = projectHome(), mem = home.brief && home.brief.id === p.id ? home.brief : home.brief = { id: p.id, open: false, sect: 'now' };
  function kind(k) { return rows.filter(function (r) { return r.kind === k; }); }
  var way = kind('方向'), now = kind('現況'), past = kind('評估過'), asks = kind('要補'), wait = asks.filter(function (r) { return r.state !== '已補'; }), at = rows.map(function (r) { return r.at; }).sort().pop() || '';
  var later_ = at ? DB.todos.filter(function (t) { return t.pids.indexOf(p.id) >= 0 && t.stamp > at; }).length + (DB.can.price ? livePrices(p).filter(function (x) { return x.stamp > at; }).length : 0) + notes.filter(function (n) { return n.at > at; }).length : 0;
  var box = el('section', { class: 'brief ' + (mem.open ? 'open' : 'closed'), 'aria-label': '摘要' });
  function redraw() { view.scroll = window.scrollY; draw(); }
  box.append(el('div', { class: 'briefhead' }, el('b', { text: '摘要' }), at ? el('span', { class: 'small', text: shortDate(at.slice(0, 10)) + ' 整理' + (later_ ? '，之後又有 ' + later_ + ' 筆' : '') }) : '', el('button', { type: 'button', class: 'link', 'aria-expanded': String(mem.open), text: mem.open ? '收起' : '看全部', on: { click: function () { mem.open = !mem.open; redraw(); } } }), tidyOn ? tidyButton('專案:' + p.id, tidyBad) : ''), tidyBad, tidyOn ? tidyLine('專案:' + p.id) : '');
  if (!mem.open) {
    [way[0], now[0]].filter(Boolean).forEach(function (r) { box.append(line(r, true)); });
    var rest = [now.length > 1 ? '現況還有 ' + (now.length - 1) + ' 件' : '', past.length ? '評估過 ' + past.length + ' 件' : '', notes.length ? '相關筆記 ' + notes.length + ' 則' : '', wait.length ? '要你補 ' + wait.length + ' 件' : ''].filter(Boolean).join('，');
    if (rest) box.append(el('p', { class: 'small', text: rest }));
    return box;
  }
  if (way.length) box.append(el('h3', { text: '開發方向' }), el('div', {}, way.map(function (r) { return line(r); })));
  if (now.length) sect('now', '現況', now.length + ' 件', function () { return paged(now, 'bnow', function (r) { return line(r); }); });
  if (past.length) sect('past', '評估過的', past.length + ' 件', function () { return paged(past, 'bpast', function (r) { return line(r); }); });
  if (DB.can.book && typeof notesOf === 'function') sect('note', '相關筆記', notes.length + ' 則', function () {
    return [notes.length ? paged(notes, 'bnote', function (n) { return el('div', { class: 'briefline' }, el('p', { text: short(n.text || n.files.join('、'), 80) }), el('div', { class: 'brieffrom' }, el('span', { text: n.who + '　' + noteTime(n.at) }), link('在筆記本打開', function () { openNote(n.id); }))); }) : el('p', { class: 'small', text: '還沒有。' }), el('button', { type: 'button', class: 'go line', style: 'margin-top:8px', text: '寫一則', on: { click: function () { sayOf('').project = String(p.id); go({ name: 'notebook', id: NOTE_NEW }); } } })];
  });
  asks.forEach(function (r) { box.append(ask(r)); });
  return box;

  function sect(key, title, count, body) {
    var on = mem.sect === key;
    box.append(el('button', { type: 'button', class: 'briefsect', 'aria-expanded': String(on), on: { click: function () { mem.sect = on ? '' : key; redraw(); } } }, el('span', { text: title }), el('span', { text: count + ' ' + (on ? '▴' : '▾') })));
    if (on) box.append(el('div', {}, body()));
  }
  function send(btn, warn, r, input, text) { sendJob(btn, warn, function () { return server('saveBrief', r.id, r.stamp, input); }, putBrief, text); }
  function line(r, tight) {
    var warn = el('div', {}), under = el('div', {}), tag = r.by ? el('span', { class: 'tag green', text: (r.by === BRIEFS.me ? '你' : r.by) + '改的' }) : r.guess ? el('span', { class: 'tag purple', text: '推測' }) : r.kind === '方向' ? el('span', { class: 'tag green', text: '已定' }) : '';
    var main_ = el('p', {}, tag, r.title ? [el('b', { text: r.title }), '　'] : '', r.text);
    if (tight) return el('div', { class: 'briefline' }, main_);
    var edit = link('改', function () { if (under.firstChild) { under.textContent = ''; return; } under.append(form(r, under)); under.querySelector('textarea').focus(); }); edit.classList.add('edit'); edit.setAttribute('aria-label', '改：' + (r.title || short(r.text, 20)));
    var swap = el('button', { type: 'button', class: 'go line', text: '換成新的', on: { click: function () { send(swap, warn, r, { act: 'swap' }, '換好了'); } } }), keep = link('留原本的', function () { send(keep, warn, r, { act: 'keep' }, '留原本的'); });
    return el('div', { class: 'briefline' }, main_, el('div', { class: 'brieffrom' }, briefFrom(r.from, r.link, p), edit), r.fresh ? el('div', { class: 'briefnew' }, el('p', {}, el('b', { text: '有新紀錄：' }), r.fresh, r.freshFrom ? '（' + r.freshFrom + '）' : ''), el('div', { class: 'actions' }, swap, keep)) : '', warn, under);
  }
  function form(r, under) {
    var title = el('input', { type: 'text', maxlength: 40 }), text = el('textarea', { rows: 3, maxlength: 500 }), warn = el('div', {}), save = el('button', { type: 'button', class: 'go', text: '存起來', on: { click: function () { send(save, warn, r, { act: 'edit', title: title.value, text: text.value }, '改好了，之後整理不會蓋掉'); } } });
    title.value = r.title; text.value = r.text;
    return el('div', { class: 'todoform' }, r.kind === '方向' ? '' : el('label', {}, '標題（可以不填）', title), el('label', {}, '內容', text), warn, el('div', { class: 'actions', style: 'margin-top:8px' }, save, link('取消', function () { under.textContent = ''; })));
  }
  function ask(r) {
    var under = el('div', {}), warn = el('div', {}), done = r.state === '已補';
    var btn = link(done ? '改答案' : '回答', function () {
      if (under.firstChild) { under.textContent = ''; return; }
      var text = el('textarea', { rows: 3, maxlength: 500, 'aria-label': '答案' }), save = el('button', { type: 'button', class: 'go', text: '存起來', on: { click: function () { send(save, warn, r, { act: 'answer', text: text.value }, '記好了，下次整理會放進摘要'); } } });
      text.value = done ? r.fresh : '';
      under.append(el('div', { class: 'todoform' }, text, el('div', { class: 'actions', style: 'margin-top:8px' }, save, link('取消', function () { under.textContent = ''; })))); text.focus();
    });
    return el('div', { class: 'briefask' }, el('p', {}, el('b', { text: done ? '補好了：' : '要你補：' }), r.text), done ? el('p', { text: r.by + '：' + r.fresh }) : '', btn, warn, under);
  }
}
/* ---------- 訪客留言 ---------- */
GATE.guests = ['todo'];
var GUESTS = null, GUEST_BAD = '', GUEST_ASK = null;
var GUEST_COLS = ['id', 'at', 'name', 'phone', 'ask', 'state', 'by', 'doneAt'];
function takeGuests(out) {
  GUESTS = { error: out.error || '', list: out.rows.map(function (r) { var o = {}; GUEST_COLS.forEach(function (c, i) { o[c] = r[i]; }); return o; }) };
  GUEST_BAD = '';
  var n = GUESTS.list.filter(function (x) { return x.state !== '已處理'; }).length, b = document.querySelector('[data-go=guests]');
  b.textContent = '留言'; if (n) b.append(' ', el('span', { class: 'newcount', text: String(n) }));
}
function loadGuests() {
  if (GUEST_ASK) return;
  function again() { GUEST_ASK = null; if (view.name === 'guests') { view.scroll = window.scrollY; draw(); } }
  GUEST_ASK = server('listGuests').then(function (out) { takeGuests(out); again(); }).catch(function (e) { GUEST_BAD = reason(e); again(); });
}
function showGuests() {
  var home = SEEN['guests||'] = SEEN['guests||'] || { open: null, shown: {} };
  main.append(el('h1', { text: '訪客留言' }));
  if (!home.read) { home.read = true; loadGuests(); }
  if (GUEST_BAD) main.append(el('p', { class: 'warn', role: 'alert', text: '留言讀不出來：' + GUEST_BAD }), el('button', { type: 'button', class: 'go line', text: '再讀一次', on: { click: function () { GUEST_BAD = ''; loadGuests(); draw(); } } }));
  if (!GUESTS) { if (!GUEST_BAD) main.append(el('p', { role: 'status', text: '讀取中…' })); return; }
  if (GUESTS.error) { main.append(el('p', { class: 'warn', text: '留言讀不出來：' + GUESTS.error })); return; }
  var fresh = GUESTS.list.filter(function (x) { return x.state !== '已處理'; }), done = GUESTS.list.filter(function (x) { return x.state === '已處理'; }), now = home.tab || 'new', some = now === 'new' ? fresh : done;
  main.append(pickBar('picks three', '要看哪一種', [['new', '新留言', fresh.length], ['done', '已處理', done.length]], now, function (k) { home.tab = k; seen().shown = {}; seen().card = ''; draw(); }));
  main.append(some.length ? cards(now, some, function (x) {
    var when = roc(x.at.slice(0, 10)) + ' ' + x.at.slice(11, 16);
    return card(x.id, el('b', { text: x.name }), oneLine([when, x.ask.replace(/\s+/g, ' ').slice(0, 40)]), function () {
      var msg = el('p', { class: 'warn', role: 'alert', hidden: true }), to = x.state !== '已處理';
      var btn = el('button', { type: 'button', class: to ? 'go' : 'go line', text: to ? '處理好了' : '改回新留言', on: { click: function () {
        if (busy) return;
        busy = true; btn.disabled = true; msg.hidden = true;
        server('markGuest', x.id, to).then(function (out) { busy = false; takeGuests(out); draw(); }, function (e) { busy = false; btn.disabled = false; msg.hidden = false; msg.textContent = '沒有存成功：' + reason(e); });
      } } });
      return [el('p', {}, '電話 ', el('a', { href: 'tel:' + x.phone.replace(/[^0-9+#]/g, '').replace('#', ','), text: x.phone })), el('p', { class: 'guestask', text: x.ask || '沒有寫想問的事。' }), x.by ? el('p', { class: 'small', text: x.by + ' 在 ' + x.doneAt + ' 處理' }) : '', msg, el('div', { class: 'actions' }, btn)];
    }, {});
  }) : el('p', { text: now === 'new' ? '沒有新留言。' : '還沒有處理過的留言。' }));
}
/* ---------- 列印、做成 PDF ---------- */
/* 版面照 Access 的 rpt_仲介資料、rpt_仲介資料_含設定、rpt_仲介資料_股東版。先在畫面上看到 A4 的樣子，再用瀏覽器列印或存成 PDF。
   土地、開價、持有人登入時就讀好了，在網頁裡直接算，不用再等後端；算法和後端的 shareData_ 一樣，改了要兩邊一起改。
   抵押設定只有財務後台有，工作平台要用的時候才在背景跟後端拿。 */
var PRINT_KINDS = [['sale', '給仲介', '區域、地段、坪數、開價、每筆土地'], ['set', '含設定', '再加抵押設定'], ['holder', '含股東版', '再加每位股東的持份比']];
/* 我方（所有人 1～3）合成一列；「姓-名」只寫姓；其他用全名。 */
function holderName(id) { var n = isMine(id) ? '我方' : DB.owner[id] ? DB.owner[id].name : '不明'; return n.charAt(1) === '-' ? n.charAt(0) : n; }
function printHolders(p) {
  var by = {}, all = 0, rows = {};
  p.assets.forEach(function (a) {
    var house = a.kind === '房屋';
    if (a.kind === '車輛') return;
    a.holds.forEach(function (h) {
      if (h.project !== p.id) return;
      var m = Number(h.held) || 0, k = house ? a.address : a.section + '|' + a.no, r = rows[k] = rows[k] || { mine: 0, all: 0 };
      r.all += m; if (isMine(h.owner)) r.mine += m;
      if (!house) { var n = holderName(h.owner); by[n] = (by[n] || 0) + m; all += m; }
    });
  });
  return { rows: rows, list: Object.keys(by).map(function (n) { return { name: n, ping: by[n] * PING, part: all ? by[n] / all : 0 }; }).sort(function (a, b) { return (b.name === '我方') - (a.name === '我方') || b.ping - a.ping; }) };
}
function printData(p) {
  function round(n, d) { var k = Math.pow(10, d); return Math.round(n * k + 1e-6) / k; }
  function mask(name) { return /(公司|銀行|農會|漁會|合作社|信用部|金庫|企業社|管理處|管理局|分署|政府)$/.test(name) ? name : name.charAt(0) + '＊＊'; }
  var by = {}, rows = [];
  DB.T['持有明細'].forEach(function (h) {
    var a = DB.asset[h.asset], house = a && a.kind === '房屋'; if (h.project !== p.id || !a || a.kind === '車輛') return;
    var r = by[a.id]; if (!r) { r = by[a.id] = { house: house, place: house ? a.address : a.section, no: house ? '' : a.no, zone: a.zone, use: a.use, share: 0, held: 0, town: a.city + a.town }; rows.push(r); }
    r.share += h.den ? h.num / h.den : 0; r.held += Number(h.held) || 0;
  });
  rows.forEach(function (r) { r.held = round(r.held * 0.3025, 2); r.share = round(r.share, 4); });
  function sum(house) { return round(sumOf(rows, function (r) { return r.house === house ? r.held : 0; }), 2); }
  function only(k) { return rows.filter(function (r) { return !r.house; }).map(function (r) { return r[k]; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join('、'); }
  var out = { date: new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10), town: only('town'), section: only('place'), land: sum(false), house: sum(true), rows: rows }, ask = Number(p.ask) || 0;
  if (ask) { out.ask = ask; out.total = Math.round(out.land * ask); }
  if (DB.can.fin) {
    var on = {};
    DB.T['擔保物'].forEach(function (g) { var r = by[g.asset]; if (r && !g.end) (on[g.setting] = on[g.setting] || []).push(r.house ? r.place : r.place + ' ' + r.no); });
    out.rights = DB.T['抵押設定'].filter(function (s) { return on[s.id] && !s.end; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id; })
      .map(function (s) { return { holder: mask(s.bank), type: s.type, amount: s.amount, date: s.date, receipt: s.receipt, lots: on[s.id] }; });
  }
  return out;
}
function percent(x) { return x >= 0.9995 ? '100%' : (x * 100).toFixed(1) + '%'; }
/* list 是要印的專案 [{ p, data }]，一個以上就合印一份。price：each 各自的開價和總價、total 只印總價、none 不印。
   合印時專案名稱是內部用的，不印，用「一、西湳北段」這樣編號。 */
var PRINT_NO = '一二三四五';
function printTotal(list) { return list.every(function (x) { return x.data.ask; }) ? sumOf(list, function (x) { return x.data.total; }) : 0; }
function printJoin(list, k) { return list.map(function (x) { return x.data[k]; }).join('、').split('、').filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join('、'); }
/* 同一筆設定押到兩個專案的地，只列一次，地號合在一起 */
function printRights(list) {
  var out = [], at = {};
  list.forEach(function (x) { x.data.rights.forEach(function (r) {
    var k = [r.holder, r.type, r.amount, r.date, r.receipt].join('|');
    if (list.length > 1 && at[k]) r.lots.forEach(function (l) { if (at[k].lots.indexOf(l) < 0) at[k].lots.push(l); });
    else out.push(at[k] = Object.assign({}, r, { lots: r.lots.slice() }));
  }); });
  return list.length > 1 ? out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }) : out;
}
/* ---------- 列印那頁改開價：可以只給一個人，只用在這一份 ---------- */
/* 填了給誰，就記進開價紀錄、只用在這一份；沒填給誰，或勾了「同時設為專案開價」，才改專案開價。
   ctx：to 現在填的「給誰」、quote 這個專案只用在這份的價 { price, who }、set 換掉（重畫前呼叫）、hold 記住畫面上填的。 */
function quoteAllowed() { return DB.can.price && !DB.priceError; }
function quoteLine(p, ctx) {
  if (!quoteAllowed() || !p.lands.length) return askLine(p, ctx.hold);
  var q = ctx.quote, now = Number(p.ask), box = el('div', {}), web = askWeb(p), last = askRows(p).pop(), btn = el('button', { type: 'button', class: q || now ? 'link' : 'go line', text: q || now ? '改開價' : '輸入開價', 'aria-expanded': 'false' });
  btn.addEventListener('click', function () {
    var on = !box.firstChild; box.textContent = ''; btn.setAttribute('aria-expanded', String(on)); btn.hidden = on;
    if (on) { box.append(quoteForm(p, ctx, function () { btn.click(); btn.focus(); })); box.querySelector('input').focus(); }
  });
  return el('div', { class: 'askline' }, q ? el('p', { class: 'state' }, '這份每坪開價 ', el('b', { text: perPing4(q.price) }), '，開給 ' + q.who + (now ? '（專案開價 ' + askText(now) + '）' : ''), btn, link(now ? '改用專案開價' : '拿掉', function () { ctx.set(null); view.scroll = window.scrollY; draw(); }))
    : el('p', { class: 'state' }, '每坪開價 ', el('b', { text: askText(p.ask) }), web ? '，' + shortDate(last.at.slice(0, 10)) + ' 在網頁改的' : '', btn),
    web && DB.asks.raw[p.id] !== last.access ? el('p', { class: 'warn', text: 'Access 的開價後來改成 ' + askText(DB.asks.raw[p.id]) + '，現在還是用網頁的。' }) : '', box);
}
function quoteForm(p, ctx, close) {
  var q = ctx.quote, now = Number(p.ask), own = canAsk(), web = askWeb(p), land = printData(p).land, from = null;
  var who = el('input', { type: 'text', maxlength: 300, placeholder: '例如：陳先生（仲介）', value: ctx.to() }), price = el('input', { type: 'text', inputmode: 'decimal', maxlength: 12, placeholder: '例如：18', value: q ? String(q.price / 10000) : now ? String(now / 10000) : '' });
  var main = el('input', { type: 'checkbox' }), mainBox = el('label', { class: 'askmain' }, main, ' ', el('span', { text: '同時設為專案開價（現在 ' + askText(p.ask) + '）' })), hint = el('p', { class: 'small', role: 'status' }), note = el('p', { class: 'small' }), diff = el('div', {}), warn = el('div', {}), save = el('button', { type: 'button', class: 'go' });
  function read() { return Math.round(Number(price.value.replace(/[,萬\s]/g, '')) * 10000); }
  function say() {
    var n = read(), w = who.value.trim(), d = priceDiff(p, n, whoList(w)), all = !w || main.checked;
    mainBox.hidden = !own || !w; save.textContent = all ? '儲存' : '這份用這個價';
    hint.textContent = n > 0 ? '每坪 ' + fmt(n, 0) + ' 元，待售 ' + fmt(land, 2) + ' 坪，總價 ' + fmt(Math.round(land * n), 0) + ' 元' : '';
    note.textContent = !w && !own ? '請填開給誰。' : (w ? '會記進開價紀錄。' : '沒填開給誰，就是改專案開價。') + (all ? '列印、月報和已經給出去的分享網址，都會換成新的價錢。' : '只用在這一份，專案開價和已經給出去的網址不變。');
    diff.textContent = ''; if (d) diff.append(d);
  }
  [who, price].forEach(function (x) { x.addEventListener('input', function () { warn.textContent = ''; say(); }); x.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) save.click(); }); });
  main.addEventListener('change', say); say();
  save.addEventListener('click', function () {
    var n = read(), w = who.value.trim(), both = own && !!w && main.checked && n !== now, today = later(0);
    warn.textContent = '';
    var bad = !(n >= 100 && n <= 1e8) ? '請填每坪多少萬，例如 18。' : !w && !own ? '請填開給誰。' : !w && n === now && !q ? '和現在的開價一樣。' : '';
    if (bad) { warn.append(el('p', { class: 'warn', role: 'alert', text: bad })); return; }
    function redraw(text) { view.scroll = window.scrollY; draw(); toast(text); }
    if (!w) {
      if (n === now) { ctx.set(null); redraw('改用專案開價 ' + perPing4(n)); }
      else saveAsk(p, n, save, warn, from && from.id && from.price === n ? { from: from.id } : null, function () { ctx.set(null); });
      return;
    }
    function use() { ctx.set(both || n === now ? null : { price: n, who: w }, w); }
    // 今天已經對他開過同一個價，就不重複記
    function had(name) { return myPrices(p).some(function (x) { return x.date === today && x.price === n && x.who === name; }); }
    var names = whoList(w), fresh = names.filter(function (x) { return !had(x); }), ids = [];
    if (!fresh.length && !both) { use(); redraw('這份用 ' + perPing4(n) + '，今天已經記過，沒有重複記'); return; }
    // 一位一位記；中間斷了再按一次，記過的會跳過
    sendJob(save, warn, async function () {
      for (var i = 0; i < fresh.length; i++) {
        var last = both && i === fresh.length - 1, v = await server('addPrice', { project: p.id, date: today, from: PRICE_FROM[0], who: fresh[i], price: n, note: '列印時輸入', main: last });
        putPrice(last ? v.row : v); if (last) putAsk(v.ask); else ids.push(v[0]);
      }
      if (both && !fresh.length) putAsk(await server('setAsk', { project: p.id, price: n, seen: p.ask }));
    }, use, '記好了：開給 ' + whoText(names) + ' ' + perPing4(n) + (both ? '，專案開價也換成這個價' : ''),
      both ? null : function () { sendJob(null, null, async function () { while (ids.length) { putPrice(await server('voidPrice', ids[0], false)); ids.shift(); } }, function () { ctx.set(q || null); }, '復原了，那筆開價也作廢了'); });
  });
  return el('div', { class: 'newprice' }, el('div', { class: 'form', style: 'margin-top:0' }, el('label', {}, '開給誰', who), el('label', {}, '每坪（萬）', price)), hint, diff, mainBox, warn,
    el('div', { class: 'actions' }, save, noButton(close), own && web ? link('改回 Access 的 ' + askText(DB.asks.raw[p.id]), function () { saveAsk(p, '', null, warn, null, function () { ctx.set(null); }); }) : ''), note,
    pricePick(p, function (x) { from = x; price.value = String(x.price / 10000); warn.textContent = ''; say(); save.focus(); }));
}
function printPaper(list, kind, price) {
  function lot(no) { var x = no.split('-').map(Number); return x[0] * 10000 + (x[1] || 0); }
  function item(label, value) { return el('div', {}, el('span', { text: label }), el('b', { text: value })); }
  function grid(cls, heads, rows) {
    return el('table', { class: cls }, el('thead', {}, el('tr', {}, heads.map(function (h) { return el('th', { class: h.charAt(0) === '>' ? 'n' : null, text: h.replace('>', '') }); }))),
      el('tbody', {}, rows.map(function (r) { return el('tr', {}, r.map(function (c, i) { return c === null ? '' : el('td', { class: heads[i].charAt(0) === '>' ? 'n' : null, colspan: r[i + 1] === null ? 2 : null }, c); })); })));
  }
  var many = list.length > 1, v = list[0].data, land = sumOf(list, function (x) { return x.data.land; }), house = sumOf(list, function (x) { return x.data.house; }), total = printTotal(list), each = price === 'each', ones = many ? each : each && v.ask, whole = price !== 'none' && total;
  var body = [el('div', { class: 'ptop' }, el('h2', { text: '土地資料' }), el('p', {}, '資料日期 ' + slash(v.date))),
    el('div', { class: 'pfacts' }, item('區域', printJoin(list, 'town')), item('地段', printJoin(list, 'section')), item(many ? '待售坪數合計（坪）' : '待售坪數（坪）', fmt(land, 2)), !many && ones ? item('每坪開價（元/坪）', fmt(v.ask, 0)) : '',
      many ? '' : item('土地面積（坪）', fmt(land, 2)), item('房屋面積（坪）', house ? fmt(house, 2) : '無'), whole ? item('總價（元）', fmt(total, 0)) : ''),
    house ? el('p', { class: 'pnote', text: '房屋面積只做記錄，不計入待售坪數。' }) : ''];
  if (many) body.push(grid('sums', ['分區塊', '地段', '>坪數'].concat(ones ? ['>每坪開價（元）', '>小計（元）'] : []), list.map(function (x, i) {
    return [PRINT_NO.charAt(i), x.data.section, fmt(x.data.land, 2)].concat(ones ? x.data.ask ? [fmt(x.data.ask, 0), fmt(x.data.total, 0)] : ['', ''] : []);
  }).concat([[el('b', { text: '合計' }), '', el('b', { text: fmt(land, 2) })].concat(ones ? ['', el('b', { text: total ? fmt(total, 0) : '' })] : [])])));
  list.forEach(function (one, i) {
    var who = kind === 'holder' ? printHolders(one.p) : null;
    var rows = one.data.rows.slice().sort(function (a, b) { return a.house - b.house || (a.place < b.place ? -1 : a.place > b.place ? 1 : 0) || lot(a.no) - lot(b.no); });
    if (many) body.push(el('h3', { text: PRINT_NO.charAt(i) + '、' + (one.data.section || '房屋') }));
    // 合印時每張表用同一組欄寬，上下才對得齊；房屋沒有地號，地址跨到那一欄
    body.push(grid(many ? 'plots same' : 'plots', ['類別', '地段／地址', '地號', '使用分區', '使用地類別', who ? '>我方持份' : '>持份', '>坪數'], rows.map(function (r) {
      var x = who && who.rows[r.house ? r.place : r.place + '|' + r.no];
      return [r.house ? '房屋' : '土地', r.place, many && r.house && !r.no ? null : r.no, r.zone, r.use, who ? (x && x.all ? percent(x.mine / x.all) : '') : percent(r.share), fmt(r.held, 2)];
    })));
    if (who && many) body.push(holders(who));
  });
  function holders(who) { return el('div', { class: 'whole' }, el('h3', { text: '持份比（依土地面積，含股東）' }), who.list.length ? grid(many ? 'holders same' : 'holders', ['持有人', '>坪數', '>持份比'], who.list.map(function (h) { return [h.name, fmt(h.ping, 2), el('b', { text: percent(h.part) })]; })) : el('p', { text: '沒有土地。' })); }
  if (kind === 'set') { var rights = printRights(list); body.push(el('h3', { text: '抵押設定（尚未塗銷、尚未解除）' }), rights.length ? grid('rights', ['權利人／擔保標的', '權利種類', '>設定金額', '設定日期', '收件字號'], rights.map(function (r) {
    return [[el('b', { text: r.holder }), el('div', { text: shareShow.lots(r.lots) })], r.type, fmt(r.amount, 0), slash(r.date), r.receipt];
  })) : el('p', { text: '無設定' })); }
  if (kind === 'holder' && !many) body.push(holders(printHolders(list[0].p)));
  body.push(el('p', { class: 'pnote', text: '僅供參考，實際以地政機關最新謄本為準。' }));
  // 外面這層表格的頭尾是每一頁的上下留白：頁邊設成 0，瀏覽器才不會自己印上網址和日期
  return el('table', { class: 'paper' }, el('thead', {}, el('tr', {}, el('td', {}))), el('tfoot', {}, el('tr', {}, el('td', {}))), el('tbody', {}, el('tr', {}, el('td', {}, body))));
}
/* 給了誰只記在系統，紙上和檔名都不寫：同一份會給很多人 */
function printName(list, kind, shorts) {
  if (typeof sendName === 'function') return sendName(list, kind, shorts);
  var v = list[0].data, place = v.section.length > 20 ? v.section.split('、')[0] + '等' : v.section, k = PRINT_KINDS.filter(function (x) { return x[0] === kind; })[0][1];
  return ['土地資料', v.town.split('、')[0] + place + (list.length > 1 ? '等' + list.length + '區合印' : ''), k, v.date].join('_').replace(/[\\/:*?"<>|\s]+/g, '');
}
/* ---------- 附在後面的地籍圖 ---------- */
/* 地籍圖謄本的頁尾有申領人的全名和查驗碼，QR 碼掃了也能查到原檔，要給外人的不能有。
   在網頁裡畫成圖、蓋掉之後才放上去，印出來的 PDF 裡沒有原本的文字。
   電子謄本的版面是固定的：頁尾從 95.1% 的高度開始，QR 碼在右上角。沒有文字的掃描檔認不出來，要請人看過。 */
var PRINT_MAPS = {};
function mapPages(pid, m) {
  var k = pid + '|' + m.key;
  if (!PRINT_MAPS[k]) { PRINT_MAPS[k] = server('getMap', pid, m.key, true).then(function (f) { return drawMap(f, m.plan); }); PRINT_MAPS[k].catch(function () { delete PRINT_MAPS[k]; }); }
  return PRINT_MAPS[k];
}
/* plan 是自己畫的規劃圖：每一頁都要；內容由人看過，一律提醒。不小心選到謄本的，擋下來。 */
async function drawMap(file, plan) {
  if (/^image\//.test(file.type)) {
    var img = new Image(); img.src = picSrc(file);
    try { await img.decode(); } catch (e) { throw new Error('這種圖檔網頁印不出來，請換成 PDF。'); }
    return { unsure: true, pages: [{ src: img.src, w: img.naturalWidth, h: img.naturalHeight }] };
  }
  var lib = await loadPdf(), doc = await lib.getDocument({ data: Uint8Array.from(atob(file.base64), function (c) { return c.charCodeAt(0); }), cMapUrl: CDN + 'cmaps/', cMapPacked: true, isEvalSupported: false, verbosity: 0 }).promise, all = [];
  try {
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i), items = (await page.getTextContent()).items.filter(function (t) { return t.str.trim(); });
      all.push({ page: page, items: items, text: items.map(function (t) { return t.str; }).join('') });
    }
    if (plan) {
      if (all.length > 10) throw new Error('這份有 ' + all.length + ' 頁，規劃圖最多 10 頁。');
      if (all.some(function (x) { return /土地登記第.類謄本|所有權部|[A-Z][12]\d{8}/.test(x.text.replace(/\s/g, '')); })) throw new Error('這份裡面有謄本的內容或身分證號，不能附給別人。');
    }
    // 有的後面還有界址坐標表，只要圖
    var maps = plan ? all : all.filter(function (x) { return /地籍圖謄本/.test(x.text); }), out = { unsure: false, pages: [] };
    if (!maps.length) maps = all;
    for (var n = 0; n < maps.length; n++) out.pages.push(await drawPage(maps[n], out, plan));
    if (plan) out.unsure = true;
    return out;
  } finally { doc.destroy(); }
}
async function drawPage(x, out, plan) {
  var one = x.page.getViewport({ scale: 1 }), view = x.page.getViewport({ scale: 2400 / Math.max(one.width, one.height) }), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.round(view.width); c.height = Math.round(view.height);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await x.page.render({ canvasContext: g, viewport: view }).promise;
  var foot = x.items.filter(function (t) { return (plan ? /網路申領|自行列印|種類碼/ : /網路申領|自行列印|種類碼|查驗/).test(t.str); }), a4 = Math.abs(view.height / view.width - 297 / 210) < 0.01;
  if (foot.length || (a4 && /地籍圖謄本/.test(x.text))) {
    var top = Math.min.apply(null, [c.height * 0.951].concat(foot.map(function (t) { return view.convertToViewportPoint(t.transform[4], t.transform[5] + (t.height || 8))[1]; })));
    g.fillStyle = '#fff'; g.fillRect(0, Math.floor(top), c.width, c.height); g.fillRect(c.width * 0.775, c.height * 0.058, c.width * 0.157, c.height * 0.107);
    if (!a4) out.unsure = true;
  } else out.unsure = true;
  var src = c.toDataURL('image/png'), size = { src: src, w: c.width, h: c.height };
  c.width = c.height = 0;   // 手機記憶體小，畫完就放掉
  return size;
}
/* 先勾最新的一張；舊的那張如果有新的沒寫到的地號，也一起勾 */
function pickMaps(p, maps) {
  var on = {}, have = {};
  maps.forEach(function (m, i) {
    var d = m.doc && DB.docs.filter(function (x) { return x.id === m.doc; })[0], more = false;
    p.lands.forEach(function (a) {
      var hit = d && d.targets.length ? d.targets.some(function (t) { return t.asset === a.id; }) : m.name.indexOf(a.section) >= 0 && m.name.split(/[^\d-]+/).indexOf(a.no) >= 0;
      if (hit && !have[a.id]) more = have[a.id] = true;
    });
    on[m.key] = i === 0 || more;
  });
  return on;
}
/* A4 照原本大小，圖上的比例尺才會準；其他的縮到一頁放得下。橫的圖用橫的紙 */
function mapPaper(pic) { var wide = pic.w > pic.h, long = Math.max(pic.w, pic.h) / Math.min(pic.w, pic.h); return el('div', { class: 'pmap' + (wide ? ' wide' : '') }, el('img', { src: pic.src, alt: '附圖', class: Math.abs(long - 297 / 210) < 0.01 ? null : 'fit' })); }
function showPrint(id) {
  var first = DB.project[id];
  if (!first) { go({ name: 'projects' }); return; }
  var mem = seen(), keep = mem.keep || {}, kind = mem.kind || 'sale'; mem.keep = null; mem.more = mem.more || []; mem.maps = mem.maps || {};
  // 要印的專案。maps 是可以附的地籍圖，none 是沒有圖的原因
  var list = [first].concat(mem.more.map(function (n) { return DB.project[n]; })).map(function (p) { return { p: p, data: printData(p), maps: [], ready: !p.lands.length, none: p.lands.length ? '' : '沒有土地，不附地籍圖', fail: '' }; }), many = list.length > 1;
  // 只用在這一份的開價，蓋掉專案開價；離開這頁就不留
  var quotes = keep.quote || {};
  list.forEach(function (x) { var q = quotes[x.p.id]; if (q) { x.quote = q; x.data.ask = q.price; x.data.total = Math.round(x.data.land * q.price); } });
  var to = el('input', { type: 'text', maxlength: 300, placeholder: '可以填很多位，例如：王先生、陳小姐' }), price = el('input', { type: 'checkbox' }), only = el('input', { type: 'checkbox' }), pick = el('div', {}), warn = el('p', { class: 'warn', role: 'status' }), mapBox = el('div', {}), got = {}, withMap = el('input', { type: 'checkbox' }), mapText = el('span', { text: '附上地籍圖、規劃圖' }), sheet = el('div', { class: 'sheet' });
  var btn = el('button', { type: 'button', class: 'go', text: '列印或存成 PDF' }), share = null, name = null, shorts = {}, sent = el('div', {}), other = el('p', { class: 'warn', role: 'status' }), ask = el('span', { text: '印出開價和總價' });
  // 改開價、加專案都會重畫，填好的留著
  to.value = keep.to || ''; price.checked = keep.price !== false; only.checked = keep.only === true; withMap.checked = mem.withMap !== false;
  function hold() { mem.keep = { to: to.value, price: price.disabled ? undefined : price.checked, only: only.checked, quote: Object.assign({}, quotes) }; }
  function setQuote(p, q, who) { mem.hold(); mem.keep.quote[p.id] = q; if (who) mem.keep.to = who; if (q || who) mem.keep.price = true; }
  function askOf(x) { return quoteLine(x.p, { to: function () { return to.value; }, quote: x.quote, hold: hold, set: function (q, who) { setQuote(x.p, q, who); } }); }
  mem.hold = hold;   // 復原是在重畫之後才按，要記的是那時候畫面上的
  function change(more, text) { if (busy) return; var was = mem.more; hold(); mem.more = more; view.scroll = window.scrollY; draw(); toast(text, function () { mem.hold(); mem.more = was; view.scroll = window.scrollY; draw(); toast('復原了'); }); }
  function mode() { return !price.checked ? 'none' : many && only.checked ? 'total' : 'each'; }
  function paper() { return printPaper(list, kind, mode()); }
  function allMaps() { return [].concat.apply([], list.map(function (x) { return x.maps.map(function (m) { return { p: x.p, m: m, key: x.p.id + '|' + m.key, on: mem.maps[x.p.id] }; }); })); }
  function chosen() { return withMap.checked ? allMaps().filter(function (u) { return u.on[u.m.key]; }) : []; }
  function mapSheets() { return [].concat.apply([], chosen().map(function (u) { return got[u.key] && got[u.key].pages ? got[u.key].pages.map(mapPaper) : []; })); }
  /* 勾到的才讀。讀到一半不能印，不然會少一張；讀不到的講清楚，其他的照樣可以印。 */
  function paintMaps() {
    var use = chosen(), wait = false, all = allMaps(), ready = list.every(function (x) { return x.ready; });
    mapBox.textContent = '';
    /* 一個專案一塊，裡面地籍圖和規劃圖分開，各自勾 */
    function group(x, plan) {
      var some = x.maps.filter(function (m) { return !!m.plan === plan; }), on = mem.maps[x.p.id];
      return el('div', { class: 'pickmaps', role: 'group', 'aria-label': (many ? x.p.title + ' ' : '') + (plan ? '規劃圖' : '地籍圖') }, el('b', { text: plan ? '規劃圖' : '地籍圖' }), some.map(function (m) {
        var tick = el('input', { type: 'checkbox' }); tick.checked = !!on[m.key];
        tick.addEventListener('change', function () { on[m.key] = tick.checked; paint(); });
        return el('label', { class: 'tick' }, tick, ' ', el('span', { text: m.name.replace(/\.\w+$/, '') }));
      }), some.length ? '' : el('p', { class: 'small', text: plan ? '還沒有。' : x.none || '雲端還沒有這個專案的地籍圖' }), plan && typeof addPlan === 'function' ? addButton(x) : '', plan && added && added.id === x.p.id ? el('p', { class: added.cls, role: 'status', text: added.text }) : '');
    }
    if (withMap.checked && ready) list.forEach(function (x) {
      mapBox.append(el('div', { class: 'mapset' }, many ? el('h3', { text: x.p.title }) : '', x.p.lands.length ? el('div', { class: 'maptwo' }, group(x, false), group(x, true)) : el('p', { class: 'small', text: x.none })));
    });
    use.forEach(function (u) {
      var g = got[u.key];
      if (!g) { wait = true; got[u.key] = 'wait'; mapPages(u.p.id, u.m).then(function (v) { got[u.key] = v; }, function (e) { got[u.key] = { error: reason(e) }; }).then(function () { if (sheet.isConnected) paint(); }); }
      else if (g === 'wait') wait = true;
      else if (g.error) mapBox.append(el('p', { class: 'warn', role: 'alert' }, '這張圖讀不到，不會印出來：' + u.m.name + '。' + g.error + ' ', link('再試一次', function () { delete got[u.key]; paint(); })));
      else if (u.m.plan) mapBox.append(el('p', { class: 'warn', role: 'status', text: '「' + u.m.name + '」是規劃圖，系統不會幫你遮內容。請往下看過圖上沒有不該給的再給出去。' }));
      else if (g.unsure) mapBox.append(el('p', { class: 'warn', role: 'status', text: '「' + u.m.name + '」是掃描檔，沒辦法自動遮掉姓名。請往下看過圖上沒有不該給的內容再印。' }));
    });
    if (withMap.checked && !ready || wait) mapBox.append(el('p', { class: 'small', role: 'status', text: '圖讀取中…' }));
    return wait || withMap.checked && !ready;
  }
  /* 從電腦或手機加一張規劃圖，加好就勾起來 */
  var added = null;
  function addButton(x) {
    var input = el('input', { type: 'file', accept: '.pdf,.jpg,.jpeg,.png', hidden: true, 'aria-label': '選規劃圖' }), b = el('button', { type: 'button', class: 'go line', text: '加一張規劃圖', 'aria-label': '加一張規劃圖到 ' + x.p.title });
    b.addEventListener('click', function () { if (!busy) input.click(); });
    input.addEventListener('change', async function () {
      var file = input.files[0]; if (!file || busy) return;
      busy = true; main.inert = true; b.textContent = '加入中…';
      try {
        var r = await addPlan(x.p, file); x.maps.push(r.m); mem.maps[x.p.id][r.m.key] = true; got[x.p.id + '|' + r.m.key] = r.pic;
        added = { id: x.p.id, cls: 'good', text: '加好了，也存到這個專案的「規劃圖」，下次直接勾。' };
      } catch (e) { added = { id: x.p.id, cls: 'warn', text: '沒有加成功：' + reason(e) }; }
      main.inert = false; busy = false; if (sheet.isConnected) paint();
    });
    return el('span', {}, b, input);
  }
  function paint() {
    sent.textContent = '';   // 內容改了，剛才存的那份就不是現在這份
    if (name) name.say(printName(list, kind, shorts.at));
    var off = list.filter(function (x) { var now = whoList(to.value); return x.quote && !whoList(x.quote.who).some(function (w) { return now.some(function (y) { return sameWho(y, w); }); }); });
    other.hidden = !off.length; other.textContent = off.map(function (x) { return x.p.title + ' 用的是開給 ' + x.quote.who + ' 的 ' + perPing4(x.quote.price); }).join('、') + '，和上面填的「給誰」不同。';
    pick.textContent = '';
    pick.append(el('div', { class: 'picks three', role: 'group', 'aria-label': '哪一種報表' }, PRINT_KINDS.map(function (k) { return el('button', { type: 'button', 'aria-pressed': String(k[0] === kind), text: k[1], on: { click: function () { kind = mem.kind = k[0]; paint(); } } }); })), el('p', { class: 'small', text: PRINT_KINDS.filter(function (k) { return k[0] === kind; })[0][2] }));
    warn.hidden = kind !== 'holder'; warn.textContent = '這一版有股東姓名，請只給股東。';
    onlyBox.hidden = !many || !price.checked;
    var wait = kind === 'set' && list.some(function (x) { return !x.data.rights; }), fail = list.map(function (x) { return x.fail; }).filter(Boolean)[0];
    btn.disabled = paintMaps() || wait; if (share) { share.disabled = btn.disabled || !shorts.ready || !list.every(function (x) { return x.ready; }); } sheet.textContent = '';
    if (wait) { sheet.append(el('p', { class: fail ? 'warn' : null, role: fail ? 'alert' : 'status', text: fail || '抵押設定讀取中…' })); return; }
    sheet.append(paper()); mapSheets().forEach(function (x) { sheet.append(x); }); fit();
  }
  /* 手機螢幕比 A4 窄，整張縮小，看到的就是印出來的 */
  function fit() { [].forEach.call(sheet.children, function (x) { if (x.tagName !== 'P') x.style.zoom = Math.min(1, sheet.clientWidth / (x.classList.contains('wide') ? 1123 : 794)); }); }
  btn.addEventListener('click', async function () {
    var old = document.title, out = el('div', { id: 'printing' }, paper(), mapSheets());
    btn.disabled = true; document.body.append(out);
    // 圖還沒解開就印會是空白頁
    await Promise.all([].map.call(out.querySelectorAll('img'), function (i) { return i.decode().catch(function () {}); }));
    btn.disabled = false; document.title = printName(list, kind, shorts.at);
    window.addEventListener('afterprint', function () { out.remove(); document.title = old; }, { once: true });
    window.print(); give();
  });
  /* 給了誰：印完、分享完就記；沒填就不記。多給幾位不用再印一次，按「只記錄，不列印」 */
  var sharing = view.how === 'share' && typeof makePdf === 'function', gave = el('div', {}), log_ = el('div', {}, list.map(function (x) { return givesFold(x.p, many ? '給過誰資料：' + x.p.title : ''); }));
  function give() {
    var who = whoList(to.value), how = mode();
    if (!who.length) { gave.textContent = ''; return; }
    giveSave({ who: who, kind: PRINT_KINDS.filter(function (k) { return k[0] === kind; })[0][1], note: how === 'total' ? '合印只給總價' : '',
      items: list.map(function (x) { return { project: x.p.id, price: how === 'none' ? 0 : x.data.ask || 0 }; }) }, gave, function () { [].forEach.call(log_.children, function (d) { d.again(); }); });
  }
  var justGive = el('button', { type: 'button', class: 'askno', text: sharing ? '只記錄，不分享' : '只記錄，不列印', on: { click: function () {
    if (whoList(to.value).length) { give(); return; }
    gave.textContent = ''; gave.append(el('p', { class: 'warn', role: 'alert', text: '請先填給誰。' })); to.focus();
  } } });
  /* 分享：做成 PDF、存雲端，再選複製網址或傳檔案 */
  if (typeof makePdf === 'function') {
    share = el('button', { type: 'button', class: 'go', text: '分享' });
    name = nameLine(first, function () { return shorts.at; }, paint); shorts = { at: {}, ready: false };
    loadShorts().catch(function () { return {}; }).then(function (v) { shorts = { at: v, ready: true }; if (sheet.isConnected) paint(); });
    share.addEventListener('click', async function () {
      if (share.disabled || busy) return;
      var file = printName(list, kind, shorts.at), now = kind, how = mode(), input = { name: file + '.pdf', kind: PRINT_KINDS.filter(function (k) { return k[0] === kind; })[0][1], who: to.value.trim(), record: false, only: how === 'total',
        items: list.map(function (x) { return { project: x.p.id, price: how === 'none' ? 0 : x.data.ask || 0, quote: !!x.quote }; }) }, page = paper(), maps = mapSheets(), scan = chosen().some(function (u) { return got[u.key] && got[u.key].unsure; });
      busy = true; share.disabled = btn.disabled = true; sent.textContent = ''; main.inert = true; share.textContent = '做 PDF 中…';
      try {
        var blob = await makePdf(page, maps); share.textContent = '存到雲端…';
        input.base64 = await base64Of(blob);
        var r = await server('savePdf', input);
        r.name = r.name.replace(/\.pdf$/, '') + '.pdf'; give();
        sent.append(sentBox(r, blob, now, scan)); sent.scrollIntoView({ block: 'nearest' }); share.textContent = '分享';
      } catch (e) { sent.append(el('p', { class: 'warn', role: 'alert', text: '沒有存成功：' + reason(e) })); share.textContent = '分享'; share.disabled = false; }
      main.inert = false; busy = false; btn.disabled = false;
    });
  }
  to.addEventListener('input', function () { gave.textContent = ''; paint(); }); price.addEventListener('change', paint); only.addEventListener('change', paint); withMap.addEventListener('change', function () { mem.withMap = withMap.checked; paint(); });
  new ResizeObserver(fit).observe(sheet);
  var add = el('select', {}, el('option', { value: '', text: '加入另一個專案，合印一份' }), DB.projects.filter(function (x) { return x.lands.length && !list.some(function (y) { return y.p === x; }); }).map(function (x) { return el('option', { value: String(x.id), text: x.title }); }));
  add.addEventListener('change', function () { if (add.value) change(mem.more.concat(Number(add.value)), '加入了 ' + DB.project[add.value].title); });
  var onlyBox = el('label', { class: 'tick' }, only, ' ', el('span', { text: '只印總價，不印各自的開價' })), lack = list.filter(function (x) { return !x.data.ask; });
  main.append(link('回專案', function () { go({ name: 'project', id: first.id }); }), el('h1', { text: sharing ? '分享 PDF' : '列印、做成 PDF', style: 'margin-bottom:4px' }), el('p', { class: 'sub', text: list.map(function (x) { return x.p.title; }).join('、') }), pick,
    el('div', { class: 'form', style: 'align-items:flex-end;margin-top:0' }, el('label', { class: 'grow' }, '給誰（只記在系統，不會印出來）', to), el('label', { class: 'tick' }, price, ' ', ask), onlyBox, el('label', { class: 'tick' }, withMap, ' ', mapText), sharing ? share : btn), el('div', { class: 'giveto' }, el('p', { class: 'small', text: '填了，' + (sharing ? '分享' : '列印') + '時就會記下來，沒印開價也記。' }), justGive, gave), name ? name.box : '', sent,
    el('div', {}, list.map(function (x) { return many ? el('div', { class: 'printone' }, el('b', { text: x.p.title }), x.p === first ? '' : el('button', { type: 'button', class: 'askno', text: '移除', 'aria-label': '移除 ' + x.p.title, on: { click: function () { change(mem.more.filter(function (n) { return n !== x.p.id; }), '移除了 ' + x.p.title); } } }), askOf(x)) : askOf(x); })), other,
    list.length < PRINT_NO.length ? el('div', { class: 'form printadd', style: 'margin-top:0' }, el('label', {}, '兩個專案一起賣', add)) : '',
    many && lack.length && lack.length < list.length ? el('p', { class: 'warn', role: 'status', text: lack.map(function (x) { return x.p.title; }).join('、') + ' 還沒填開價，所以沒有總價。' }) : '', mapBox, warn, log_,
    el('p', { class: 'small', text: sharing ? '按「分享」會存一份到雲端，再選要給網址還是傳檔案。' : '要傳給人：按下去後，「目的地」選「另存為 PDF」，再用 LINE 或信件傳。手機在列印畫面按分享，也能傳 PDF。' }), sheet);
  if (lack.length === list.length) { price.checked = false; price.disabled = true; ask.textContent = many ? '這些專案都沒填開價，要印價錢請按下面「輸入開價」' : '還沒填開價，要印價錢請按下面「輸入開價」'; }
  else if (lack.length) { only.checked = false; only.disabled = true; }
  /* 都沒有土地才關掉；沒有圖的還可以自己加 */
  function mapsDone() {
    if (list.every(function (x) { return x.ready && !x.maps.length && (typeof addPlan !== 'function' || !x.p.lands.length); })) { withMap.checked = false; withMap.disabled = true; mapText.textContent = many ? '這幾個專案都沒有圖可以附' : first.lands.length ? list[0].none : '沒有土地，不附地籍圖'; }
  }
  list.forEach(function (x) {
    if (!x.ready) mapsOf(x.p).then(function (d) {
      // 註記一類的不給外人
      var maps = d.maps.filter(function (m) { return !/一類/.test(m.name); }); mem.maps[x.p.id] = mem.maps[x.p.id] || pickMaps(x.p, maps);
      // 規劃圖排後面，不預先勾
      maps = maps.concat((d.plans || []).map(function (m) { m.plan = true; return m; })); x.maps = maps;
      if (!maps.some(function (m) { return !m.plan; })) x.none = d.warn ? '地籍圖這次沒讀到，請重新整理' : d.maps.length ? '地籍圖都是一類的，不附' : '雲端還沒有這個專案的地籍圖';
    }, function (e) { x.none = '圖沒讀到：' + reason(e); mem.maps[x.p.id] = mem.maps[x.p.id] || {}; }).then(function () { x.ready = true; mapsDone(); if (sheet.isConnected) paint(); });
    if (!x.data.rights) server('previewShare', { project: x.p.id, name: '列印', kind: '含開價和抵押', until: x.data.date }).then(function (v) { x.data.rights = v.rights; }, function (e) { x.fail = '抵押設定讀不到：' + reason(e); }).then(function () { if (sheet.isConnected && kind === 'set') paint(); });
  });
  mapsDone(); paint();
}
/* ---------- 成本明細：左欄選專案，右邊是總成本和每一種費用 ---------- */
/* 總成本是帳上記的全部，房屋也算。專案損益只算土地，有些合約價查不到的還會改用估計，兩邊不同時在畫面上講清楚。
   空白是還沒填，0 是填了 0。
   財務在網頁填的另外存在「成本填補」，畫面優先用填的；Access 的數字留在 raw，隨時可以比較。這裡絕不改 Access。 */
var FILL_COLS = ['id', 'project', 'table', 'row', 'field', 'amount', 'was', 'name', 'kind', 'note', 'state', 'by', 'at'], FILL_KINDS = ['工程', '利息', '規費雜支', '其他'];
var FILL_KEYS = { '合約總價': 'total', '代書費': 'scribe', '仲介費': 'agent', '契稅': 'deedTax', '土地增值稅': 'gainTax', '合約金額': 'amount' }, FILL_NAMES = { total: '合約總價', scribe: '代書費', agent: '仲介費', deedTax: '契稅', gainTax: '土地增值稅', amount: '合約金額' };
var FILL_ASK = '';   // 正在填哪一格
function blank(v) { return v === '' || v === null || v === undefined; }
function canFill() { return !!(FIN && DB.fills && DB.can.edit && DB.can.fin); }
function fills() { return (DB.fills || []).map(function (r) { var x = {}; FILL_COLS.forEach(function (c, i) { x[c] = r[i]; }); return x; }); }
function putFills(rows) {
  rows.forEach(function (r) { var i = DB.fills.findIndex(function (y) { return y[0] === r[0]; }); if (i < 0) DB.fills.push(r); else DB.fills[i] = r; });
  DB.fin = null; FILL_ASK = '';
}
/* 把填的蓋到合約和費用上。每次都從 Access 的原值重來。 */
function useFills() {
  var T = DB.T;
  T['費用'] = T['費用'].filter(function (f) { return !f.web; });
  ['取得合約', '費用'].forEach(function (n) { T[n].forEach(function (o) { if (o.raw) Object.assign(o, o.raw); else o.raw = Object.assign({}, o); o.fill = {}; }); });
  DB.projects.forEach(function (p) { p.costs = null; });
  DB.lost = [];
  fills().filter(function (x) { return x.state === '使用中'; }).forEach(function (x) {
    if (/^W/.test(x.row)) { T['費用'].push({ id: x.row, project: x.project, vendor: x.name, amount: x.amount, signed: '', done: '', note: x.note, kind: x.kind, owner: '', web: true, raw: {}, fill: { amount: x } }); return; }
    var o = T[x.table].filter(function (r) { return String(r.id) === x.row; })[0], k = FILL_KEYS[x.field];
    if (!o || !k) { DB.lost.push(x); return; }
    o[k] = x.amount; o.fill[k] = x;
    // 分開記土地和房屋的合約，總價改了，差的算在土地上，專案損益才跟著變
    if (k === 'total' && !blank(o.landPrice)) o.landPrice = Math.max(0, x.amount - (Number(o.housePrice) || 0));
  });
}
function costOf(p) {
  if (p.costs) return p.costs;
  var deals = DB.T['取得合約'].filter(function (c) { return c.project === p.id; }), fees = DB.T['費用'].filter(function (f) { return f.project === p.id; }), kinds = [];
  function row(o, table, k, title, note, value) { return { o: o, table: table, k: k, title: title, note: note, amount: value === undefined ? o[k] : value, lack: blank(value === undefined ? o[k] : value), fill: o.fill && o.fill[k] || null }; }
  function part(key, title, rows) { return { key: key, title: title, rows: rows, sum: sumOf(rows, function (r) { return r.amount; }), lack: rows.filter(function (r) { return r.lack; }).length }; }
  function price(c) {
    var v = !blank(c.total) ? c.total : blank(c.landPrice) && blank(c.housePrice) ? '' : (Number(c.landPrice) || 0) + (Number(c.housePrice) || 0);
    return row(c, '取得合約', 'total', c.no, [Number(c.housePrice) ? '含房屋 ' + money(c.housePrice) : '', c.note].filter(Boolean).join('；'), v);
  }
  function each(k, more) { return deals.map(function (c) { return row(c, '取得合約', k, c.no + (more || ''), ''); }); }
  var prices = part('price', '合約價', deals.map(price)), tax = [];
  deals.forEach(function (c) { tax.push(row(c, '取得合約', 'deedTax', c.no + '：契稅', ''), row(c, '取得合約', 'gainTax', c.no + '：土地增值稅', '')); });
  var parts = [prices, part('scribe', '代書費', each('scribe')), part('agent', '仲介費', each('agent')), part('tax', '稅（契稅、土地增值稅）', tax)];
  fees.forEach(function (f) { var k = f.kind || '沒有分類'; if (kinds.indexOf(k) < 0) kinds.push(k); });
  kinds.forEach(function (k) { parts.push(part('fee', k, fees.filter(function (f) { return (f.kind || '沒有分類') === k; }).map(function (f) { return row(f, '費用', 'amount', f.vendor || k, [f.note, f.owner === '' ? '' : '只算 ' + (DB.owner[f.owner] ? DB.owner[f.owner].name : '不明')].filter(Boolean).join('，')); }))); });
  function add(key) { return sumOf(parts.filter(function (x) { return x.key === key; }), function (x) { return x.sum; }); }
  return (p.costs = { p: p, parts: parts, deals: deals, total: sumOf(parts, function (x) { return x.sum; }), lack: prices.lack, by: add });
}
function lackTag(c) { return c.lack ? el('span', { class: 'tag red', text: c.lack + ' 份還沒填' }) : c.deals.length ? '' : el('span', { class: 'tag red', text: '沒有合約' }); }
function costLink(p) { return link(p.title, function () { go({ name: 'finance', tab: 'cost', id: p.id }); }); }
function showCost(F) {
  var p = DB.project[view.id] || null, body = projectFrame(p, '', { all: '全部專案', next: function (id) { return id ? { name: 'finance', tab: 'cost', id: id } : { name: 'finance', tab: 'cost' }; }, count: function (x) { var c = costOf(x); return c.lack ? '缺 ' + c.lack + ' 份' : ''; } });
  if (p) costPart(F, p, body); else costAll(body);
}
function costAll(body) {
  var all = DB.projects.map(costOf), short = all.filter(function (c) { return c.lack || !c.deals.length; }).sort(function (a, b) { return byId(a.p, b.p); }), diff = compared();
  function sum(rows) { return sumOf(rows, function (c) { return c.total; }); }
  body.append(el('h2', { class: 'desk', text: '全部專案' }), el('div', { class: 'stats' }, stat('總成本', money(sum(all))), stat('專案', all.length + ' 個'), stat('合約價還沒填齊', short.length + ' 個專案')));
  var box = el('div', {});
  if (diff.length) box.append(fold('網頁填的和 Access 比較', diff.length + ' 筆', function () { return compareBox(diff, true); }));
  if (short.length) box.append(fold('合約價還沒填齊的', short.length + ' 個', function () { return pagedTable('costshort', ['專案', '還沒填', '>已經記的成本'], short, function (c) { return [costLink(c.p), lackTag(c), money(c.total)]; }); }));
  projectGroups().forEach(function (g) {
    var some = g.items.map(costOf);
    box.append(fold(g.key, some.length + ' 個，' + money(sum(some)), function () {
      return pagedTable('cost' + g.key, ['專案', '>總成本', '>合約價', '>代書＋仲介', '>稅', '>工程、利息等', '合約'], some, function (c) { return [costLink(c.p), el('b', { text: money(c.total) }), money(c.by('price')), money(c.by('scribe') + c.by('agent')), money(c.by('tax')), money(c.by('fee')), lackTag(c)]; });
    }));
  });
  body.append(box, el('p', { class: 'small', text: '還沒填的當 0，所以實際成本會比這裡高。點專案看每一種費用' + (canFill() ? '，也可以直接填。' : '。') }));
}

/* ---------- 網頁填的和 Access 比較 ---------- */
/* Access 現在的數字用這次讀到的原值。只比較，要不要更正 Access 由人決定。 */
function compared(p) {
  finance();
  var fees = DB.T['費用'];
  return fills().filter(function (x) { return x.state === '使用中' && (!p || x.project === p.id); }).map(function (x) {
    var isNew = /^W/.test(x.row), o = isNew || DB.lost.some(function (l) { return l.id === x.id; }) ? null : DB.T[x.table].filter(function (r) { return String(r.id) === x.row; })[0], now = o ? o.raw[FILL_KEYS[x.field]] : '', say = '', cls = 'tag';
    if (isNew) { if (fees.some(function (f) { return !f.web && f.project === x.project && f.raw.amount === x.amount; })) { say = 'Access 有一筆同金額的，可能重複算'; cls = 'tag red'; } else say = 'Access 沒有這筆'; }
    else if (!o) { say = 'Access 已經刪掉這筆，沒算進來'; cls = 'tag red'; }
    else if (now === x.amount) { say = 'Access 已經一樣'; cls = 'tag green'; }
    else if (now !== x.was) { say = 'Access 後來也改過'; cls = 'tag red'; }
    else say = blank(now) ? 'Access 還沒填' : '數字不同';
    return { x: x, p: DB.project[x.project], now: now, isNew: isNew, gone: !isNew && !o, say: say, cls: cls };
  }).sort(function (a, b) { return a.x.project - b.x.project || (a.x.at < b.x.at ? 1 : -1); });
}
function fillTitle(x) { return x.name + (/^W/.test(x.row) || x.table === '費用' ? '（' + x.kind + '）' : '：' + x.field); }
function compareBox(rows, names) {
  return [pagedTable('compare' + (names ? '' : 'one'), ['項目', '>Access', '>網頁填的', '>差多少', '狀況', '誰填的'], rows, function (d) {
    var x = d.x;
    return [names && d.p ? [costLink(d.p), el('br'), el('span', { class: 'small', text: fillTitle(x) })] : fillTitle(x), d.isNew || d.gone ? '沒有' : blank(d.now) ? '空白' : money(d.now), money(x.amount), d.gone ? '' : (x.amount > (Number(d.now) || 0) ? '+' : x.amount < (Number(d.now) || 0) ? '-' : '') + money(Math.abs(x.amount - (Number(d.now) || 0))), el('span', { class: d.cls, text: d.say }), x.by + ' ' + slash(x.at.slice(0, 10))];
  }), el('p', { class: 'small', text: '這裡只比較，不會改 Access。月報現在用網頁填的數字算。' })];
}

/* ---------- 填一個數字 ---------- */
function undoFill(id, back) { return function () { sendJob(null, null, function () { return server('voidCost', id, back); }, putFills, '改回來了'); }; }
/* r 是要填的那一格；沒給就是新增一筆費用。 */
function fillForm(p, r) {
  var x = r && r.fill, extra = !r || r.o.web, warn = el('div', {}), hint = el('p', { class: 'small', role: 'status' }), save = el('button', { type: 'button', class: 'go', text: '存' });
  var sum = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 20, placeholder: '例如 1200000' }), note = el('input', { type: 'text', maxlength: 300, autocomplete: 'off' }), name = extra && el('input', { type: 'text', maxlength: 50, autocomplete: 'off', placeholder: '例如付給誰' });
  var kind = extra && el('select', {}, el('option', { value: '', text: '請選' }), FILL_KINDS.map(function (k) { return el('option', { value: k, text: k, selected: !!r && r.o.kind === k }); }));
  if (r && !blank(r.amount)) sum.value = fmt(r.amount, 0);
  if (x) note.value = x.note; if (extra && r) name.value = r.o.vendor;
  function read() { var t = norm(sum.value).replace(/[,\s元]/g, ''); return /^\d+$/.test(t) ? Number(t) : NaN; }
  function tell() { var n = read(); hint.textContent = !sum.value.trim() ? '單位是元。沒有這筆費用就填 0。' : isNaN(n) ? '只能填數字，單位是元。' : money(n) + ' 元' + (n >= 10000 ? '，' + wan(n) : ''); }
  sum.addEventListener('input', tell); tell();
  save.addEventListener('click', function () {
    var n = read(); warn.textContent = '';
    if (isNaN(n)) { warn.append(el('p', { class: 'warn', role: 'alert', text: '請填金額，單位是元。' })); sum.focus(); return; }
    var ask = { project: p.id, table: r ? r.table : '費用', id: r ? String(r.o.id) : '', field: r ? FILL_NAMES[r.k] : '合約金額', amount: n, note: note.value, seen: x ? x.id : '', name: extra ? name.value : '', kind: extra ? kind.value : '' }, made = '';
    sendJob(save, warn, async function () { var rows = await server('saveCost', ask); made = rows[0][0]; return rows; }, function (rows) { putFills(rows); if (!r) seen().open = kind.value; }, '存好了：' + (r ? r.title : name.value) + ' ' + money(n), function () { undoFill(made, x ? x.id : '')(); });
  });
  var box = el('div', {}, el('div', { class: 'form' }, extra ? [el('label', {}, '項目', name), el('label', {}, '類別', kind)] : '', el('label', {}, '金額（元）', sum), el('label', { class: 'grow' }, '備註（可不填）', note)), hint, warn,
    el('div', { class: 'actions' }, save, link('取消', function () { if (busy) return; FILL_ASK = ''; view.scroll = window.scrollY; draw(); }),
      x ? link(extra ? '刪掉這筆' : '改用 Access 的', function () { sendJob(null, warn, function () { return server('voidCost', x.id, ''); }, putFills, extra ? '刪掉了：' + r.title : '改用 Access 的數字了', undoFill('', x.id)); }) : ''));
  box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT') { e.preventDefault(); save.click(); } });
  return box;
}
function openFill(key) { if (busy) return; FILL_ASK = FILL_ASK === key ? '' : key; view.scroll = window.scrollY; draw(); var i = main.querySelector('.filling input'); if (i) i.focus(); }
/* 新增費用的按鈕，固定放在整頁最下面，不收進區塊裡。 */
function addFee(p) {
  if (!canFill()) return '';
  var key = p.id + '|new';
  return FILL_ASK === key ? el('div', { class: 'addfee filling' }, el('h3', { text: '新增一筆費用' }), fillForm(p, null)) : el('button', { type: 'button', class: 'go line addfee', text: '新增一筆費用', on: { click: function () { openFill(key); } } });
}
function costLine(p, r, red) {
  var key = [p.id, r.table, r.o.id, r.k].join('|'), on = FILL_ASK === key, x = r.fill, raw = r.o.raw[r.k];
  return el('div', { class: 'bline' }, el('div', { class: 'blinein' }, el('b', { text: r.title }), r.note ? el('p', { class: 'small', text: r.note }) : '',
    x ? el('p', { class: 'small', text: x.by + ' ' + slash(x.at.slice(0, 10)) + ' 在網頁填的。' + (r.o.web ? 'Access 沒有這筆。' : 'Access 是' + (blank(raw) ? '空白。' : ' ' + money(raw) + '。')) + (x.note && !r.o.web ? '備註：' + x.note : '') }) : ''),
    el('div', { class: 'lineacts costact' }, r.lack ? red ? el('span', { class: 'tag red', text: '還沒填' }) : el('span', { class: 'small', text: '還沒填' }) : el('span', { class: 'costnum', text: money(r.amount) }), canFill() ? el('button', { type: 'button', class: 'link', 'aria-expanded': String(on), 'aria-label': (r.lack ? '填 ' : '修改 ') + r.title, text: r.lack ? '填' : '修改', on: { click: function () { openFill(key); } } }) : ''),
    on && canFill() ? el('div', { class: 'blinemore filling' }, fillForm(p, r)) : '');
}
function costPart(F, p, body) {
  var c = costOf(p), g = F.gains.filter(function (x) { return x.id === p.id; })[0], box = el('div', {}), hasFee = c.parts.some(function (x) { return x.key === 'fee'; }), diff = '', mine = compared(p);
  body.append(el('div', { class: 'ttl' }, el('h2', { text: p.title }), link('看專案', function () { go({ name: 'project', id: p.id }); })),
    el('div', { class: 'stats' }, stat('總成本', c.total || c.deals.length && !c.lack ? money(c.total) : '還沒有資料'), g && g.ping && c.total && !c.lack ? stat('平均每坪', money(c.total / g.ping)) : '', stat('合約價', !c.deals.length ? '沒有合約' : c.lack ? c.lack + ' 份還沒填，共 ' + c.deals.length + ' 份' : c.deals.length + ' 份都填了')));
  if (g && g.guess) diff = '專案損益沒有用這個數字：這個專案有合約價查不到，那邊用平均每坪 ' + money(g.guess) + ' 估，成本是 ' + money(g.cost) + '。';
  else if (Math.abs(c.total - (g ? g.cost : 0)) > 1) diff = '專案損益用的成本是 ' + money(g ? g.cost : 0) + '，比這裡少 ' + money(c.total - (g ? g.cost : 0)) + '，因為那邊只算土地，房屋價格不算。';
  if (diff) body.append(el('p', { class: 'small', text: diff }));
  c.parts.forEach(function (x) {
    var n = x.rows.length, unit = x.key === 'tax' || x.key === 'fee' ? ' 筆' : ' 份', none = x.lack === n, word = none ? '還沒填' : x.lack + unit + '還沒填，共 ' + n + unit;
    if (!n) { if (x.key === 'price') box.append(fold(x.title, el('span', { class: 'tag red', text: '沒有合約' }), function () { return el('p', { text: 'Access 沒有這個專案的合約。' }); })); return; }
    var state = !x.lack ? '' : x.key === 'price' ? el('span', { class: 'tag red', text: word }) : word;
    box.append(fold(x.title, [none ? '' : money(x.sum), !none && state ? '　' : '', state], function () { return paged(x.rows, 'part' + x.title, function (r) { return costLine(p, r, x.key === 'price'); }, 'blines'); }));
  });
  if (!hasFee) box.append(fold('工程、利息等費用', '沒有記錄', function () { return el('p', { text: 'Access 沒有這個專案的工程、利息或其他費用。不確定是真的沒有，還是還沒記。' + (canFill() ? '要新增，按最下面的「新增一筆費用」。' : '') }); }));
  if (mine.length) box.append(fold('網頁填的和 Access 比較', mine.length + ' 筆', function () { return compareBox(mine); }));
  body.append(box);
  if (canFill()) body.append(addFee(p));
  body.append(el('p', { class: 'small', style: 'margin-top:16px', text: '「還沒填」是空白，0 是有填、金額是 0。' + (canFill() ? '在這裡填的不會改到 Access，更新 Access 也不會蓋掉。' : '資料來自 Access，這裡只能看。') }));
}

/* ---------- 列印那頁：從電腦加一張規劃圖 ---------- */
/* 先在這裡打開看過沒問題，再存到專案的「規劃圖」資料夾，下次直接勾。回傳 { m 清單的一項, pic 畫好的頁 }。 */
async function addPlan(p, file) {
  if (file.size > MAX_BYTES) throw new Error('檔案超過 10 MB。');
  var type = /\.pdf$/i.test(file.name) ? 'application/pdf' : /\.png$/i.test(file.name) ? 'image/png' : /\.jpe?g$/i.test(file.name) ? 'image/jpeg' : '';
  if (!type) throw new Error('只能加 PDF、JPG、PNG。CAD 檔請先另存成 PDF。');
  var base64 = await toBase64(file), pic = await drawMap({ type: type, base64: base64 }, true), m = await server('savePlan', p.id, file.name, base64);
  m.plan = true; PRINT_MAPS[p.id + '|' + m.key] = Promise.resolve(pic);
  await mapsOf(p).then(function (d) { d.plans = [m].concat(d.plans || []); }, function () {});
  return { m: m, pic: pic };
}
/* ---------- 給過誰資料：只記在系統，印出來和檔名都沒有 ---------- */
/* 可以一次填很多位，用頓號、逗號、分號隔開；括號裡的不拆。 */
function whoList(text) {
  return text.split(/[、，,;；](?![^（(]*[）)])/).map(function (x) { return x.trim(); }).filter(function (x, i, all) { return x && all.findIndex(function (y) { return sameWho(y, x); }) === i; });
}
function whoText(names) { return names.length > 3 ? names.slice(0, 3).join('、') + ' 等 ' + names.length + ' 位' : names.join('、'); }
function putGives(v) { v.prices.forEach(function (r) { if (DB.prices) putPrice(r); }); }
/* 記一次，結果寫在 out。沒記成要講，可以再試；同一天同樣的後端不會重複記。done 是記好之後要更新的。 */
async function giveSave(input, out, done) {
  function put(cls, text, name, work) { out.textContent = ''; out.append(el('p', { class: cls, role: cls === 'warn' ? 'alert' : 'status' }, text + ' ', name ? link(name, work) : '')); }
  put('small', '記錄中…');
  try {
    var v = await server('giveOut', input), ids = v.gives.map(function (g) { return g.id; }), who = whoText(input.who);
    putGives(v); if (done) done();
    if (!ids.length) put('good', '今天給 ' + who + ' 的已經記過，沒有重複記。');
    else put('good', '記好了：今天給 ' + who + (v.prices.length ? '，開價也記了。' : '。'), '復原', async function () {
      put('small', '復原中…');
      try { putGives(await server('voidGive', ids, false)); put('small', '復原了，這次沒有記。'); if (done) done(); } catch (e) { put('warn', '沒有復原：' + reason(e)); }
    });
    return v;
  } catch (e) { put('warn', '沒有記到給了誰：' + reason(e), '再記一次', function () { giveSave(input, out, done); }); return null; }
}
/* 一個專案給過誰，打開才讀。 */
function givesFold(p, title) {
  var box = el('div', {}), msg = el('div', { role: 'status' }), at = 0;
  async function load() {
    var mine = ++at, rows;
    if (!box.firstChild) box.append(el('p', { class: 'small', role: 'status', text: '讀取中…' }));
    try { rows = await server('listGives', p.id); } catch (e) { if (mine === at) { box.textContent = ''; box.append(el('p', { class: 'warn', role: 'alert' }, '讀不到：' + reason(e) + ' ', link('再試一次', load))); } return; }
    if (mine !== at) return;
    box.textContent = '';
    box.append(rows.length ? pages(rows.length, 6, 'gives' + p.id, function (n) { return rows.slice(0, n).map(one); }) : el('p', { class: 'small', text: '還沒有紀錄。列印時填「給誰」就會記在這裡。' }));
  }
  function one(g) {
    var off = link('作廢', async function () {
      if (off.disabled) return;
      off.disabled = true; msg.textContent = '';
      try {
        var v = await server('voidGive', [g.id], false); putGives(v); await load();
        msg.append(el('p', { class: 'good' }, '作廢了：' + g.who + (v.prices.length ? '，那次記的開價也一起作廢。' : '。') + ' ', link('復原', async function () { msg.textContent = ''; try { putGives(await server('voidGive', [g.id], true)); await load(); } catch (e) { msg.append(el('p', { class: 'warn', text: '沒有復原：' + reason(e) })); } })));
      } catch (e) { off.disabled = false; msg.append(el('p', { class: 'warn', text: '沒有作廢：' + reason(e) })); }
    });
    off.setAttribute('aria-label', '作廢 ' + g.who + ' ' + shortDate(g.date));
    return el('div', { class: 'gave' }, el('b', { text: g.who }), el('span', { text: slash(g.date) + '，' + g.kind + '，' + (g.price ? '每坪 ' + perPing4(g.price) : '沒印開價') + (g.note ? '，' + g.note : '') }), off);
  }
  var d = fold(title || '給過誰資料', '', function () { load(); return [box, msg]; }, { free: true });
  d.again = function () { if (box.firstChild) load(); };
  return d;
}
/* ---------- 分享：做成 PDF、存雲端、複製網址或傳檔案 ---------- */
/* 簡稱要用到才讀，讀過就留著。沒取簡稱的，先用專案名稱湊。 */
var SHORTS = null;
function loadShorts() { if (!SHORTS) { SHORTS = server('getShorts'); SHORTS.catch(function () { SHORTS = null; }); } return SHORTS; }
function shortOf(p, shorts) { return shorts[p.id] || p.title.replace(/^\d+\s*/, '').replace(/段/g, '').replace(/-+/g, '-').slice(0, 12); }
/* 日期--簡稱。給了誰不寫，同一份會給很多人。合印的加上另一個專案的編號；含設定、含股東版寫在最後，才不會傳錯。價錢不寫進檔名。 */
function sendName(list, kind, shorts) {
  var clean = function (t) { return t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim(); }, last = { set: '設定', holder: '股東' }[kind];
  return list[0].data.date + '--' + [clean(shortOf(list[0].p, shorts)) + list.slice(1).map(function (x) { return '+' + x.p.id; }).join(''), last].filter(Boolean).join('-');
}
function sendUrl(code) { return new URL((document.documentElement.getAttribute('data-app') === 'fin' ? '../' : '') + 'share.html?openExternalBrowser=1#' + code, location.href).href; }   // LINE 看到這個參數，會改用手機的瀏覽器打開

/* ---------- 做 PDF ---------- */
/* 不經過列印視窗，自己把 A4 一頁一頁畫出來：先照預覽的樣子排好，再把每個字、每條線畫到它現在的位置。
   一頁是一張圖，所以每支手機打開都一樣，圖下面也不會藏著沒印出來的字。 */
var PDF_W = 794, PDF_H = 1123, PDF_PAD = 49, PDF_SCALE = 2.5;
function pdfText(g, node, dx, dy) {
  var text = node.nodeValue, box = document.createRange(), css = getComputedStyle(node.parentNode), runs = [];
  if (!text.trim()) return;
  box.selectNodeContents(node);
  if (box.getClientRects().length < 2) runs.push({ t: text, r: box.getBoundingClientRect() });
  else for (var i = 0; i < text.length; i++) {   // 折成好幾行的，一個字一個字看在哪一行
    if (/[\ud800-\udbff]/.test(text[i])) { box.setStart(node, i); box.setEnd(node, i + 2); } else { box.setStart(node, i); box.setEnd(node, i + 1); }
    var r = box.getBoundingClientRect(), last = runs[runs.length - 1], ch = box.toString();
    i += ch.length - 1;
    if (!r.width) continue;
    if (last && Math.abs(last.r.top - r.top) < 3) { last.t += ch; last.right = r.right; } else runs.push({ t: ch, r: r, right: r.right });
  }
  g.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily; g.fillStyle = css.color; g.textBaseline = 'alphabetic';
  runs.forEach(function (x) {
    var m = g.measureText(x.t), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
    g.fillText(x.t, x.r.left + dx, x.r.top + dy + (up ? (x.r.height - up - down) / 2 + up : x.r.height * 0.8), (x.right || x.r.right) - x.r.left + 0.5);
  });
}
function pdfPaint(g, node, dx, dy) {
  if (node.nodeType === 3) { pdfText(g, node, dx, dy); return; }
  if (node.nodeType !== 1) return;
  var css = getComputedStyle(node), r = node.getBoundingClientRect(), line = parseFloat(css.borderBottomWidth);
  if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(css.backgroundColor)) { g.fillStyle = css.backgroundColor; g.fillRect(r.left + dx, r.top + dy, r.width, r.height); }
  if (line) { g.fillStyle = css.borderBottomColor; g.fillRect(r.left + dx, r.bottom + dy - line, r.width, line); }
  [].forEach.call(node.childNodes, function (c) { pdfPaint(g, c, dx, dy); });
}
/* 切成不能拆開的一塊一塊：表格一列一塊，標題和表頭跟著下一塊走。 */
function pdfBlocks(cell) {
  var out = [];
  function add(nodes, head, stick) { out.push({ nodes: nodes, head: head, stick: stick, top: Math.min.apply(null, nodes.map(function (n) { return n.getBoundingClientRect().top; })), bottom: Math.max.apply(null, nodes.map(function (n) { return n.getBoundingClientRect().bottom; })) }); }
  (function walk(box) {
    [].forEach.call(box.children, function (n) {
      if (n.tagName === 'TABLE') { add([n.tHead], null, true); [].forEach.call(n.tBodies[0].rows, function (r) { add([r], n.tHead, false); }); }
      else if (n.classList.contains('whole') && n.getBoundingClientRect().height > PDF_H - 2 * PDF_PAD) walk(n);   // 太長，一頁放不下，只好拆
      else add([n], null, n.tagName === 'H3');
    });
  })(cell);
  return out;
}
function pdfPages(blocks) {
  var room = PDF_H - 2 * PDF_PAD, pages = [], i = 0;
  while (i < blocks.length) {
    var head = blocks[i].head, h = head ? head.getBoundingClientRect().height : 0, from = blocks[i].top - h, n = i;
    while (n < blocks.length && blocks[n].bottom - from <= room) n++;
    if (n < blocks.length) while (n - 1 > i && blocks[n - 1].stick) n--;   // 標題不要孤伶伶留在頁尾
    if (n === i) n++;
    pages.push({ head: head, from: from, blocks: blocks.slice(i, n) }); i = n;
  }
  return pages;
}
function pdfCanvas(wide) {
  var c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.round((wide ? PDF_H : PDF_W) * PDF_SCALE); c.height = Math.round((wide ? PDF_W : PDF_H) * PDF_SCALE);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(PDF_SCALE, PDF_SCALE);
  return { c: c, g: g };
}
async function pdfJpeg(x) {
  var blob = await new Promise(function (ok) { x.c.toBlob(ok, 'image/jpeg', 0.86); }), w = x.c.width, h = x.c.height;
  if (!blob) throw new Error('這台裝置記憶體不夠，做不出 PDF。請少勾幾張圖，或改用「列印」。');
  x.c.width = x.c.height = 0;   // 手機記憶體小，畫完就放掉
  return { data: new Uint8Array(await blob.arrayBuffer()), w: w, h: h };
}
/* 每頁一張 JPEG 的最簡單 PDF。分享頁靠「/DCTDecode/Length」找出每一頁，這裡的寫法改了，share.js 也要改。 */
function pdfFile(pics) {
  var parts = [], size = 0, at = [], enc = new TextEncoder();
  function put(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }
  function obj(n, body, data) { at[n] = size; put(n + ' 0 obj\n' + body); if (data) { put('\nstream\n'); put(data); put('\nendstream'); } put('\nendobj\n'); }
  put('%PDF-1.4\n%'); put(new Uint8Array([226, 227, 207, 211, 10]));
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, '<</Type/Pages/Count ' + pics.length + '/Kids[' + pics.map(function (p, i) { return (3 + i * 3) + ' 0 R'; }).join(' ') + ']>>');
  pics.forEach(function (p, i) {
    var n = 3 + i * 3, box = p.w > p.h ? ['841.89', '595.28'] : ['595.28', '841.89'], draw = enc.encode('q ' + box[0] + ' 0 0 ' + box[1] + ' 0 0 cm /I Do Q');
    obj(n, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + box.join(' ') + ']/Resources<</XObject<</I ' + (n + 1) + ' 0 R>>>>/Contents ' + (n + 2) + ' 0 R>>');
    obj(n + 1, '<</Type/XObject/Subtype/Image/Width ' + p.w + '/Height ' + p.h + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ' + p.data.length + '>>', p.data);
    obj(n + 2, '<</Length ' + draw.length + '>>', draw);
  });
  var start = size;
  put('xref\n0 ' + at.length + '\n0000000000 65535 f \n' + at.slice(1).map(function (a) { return ('0000000000' + a).slice(-10) + ' 00000 n \n'; }).join('') + 'trailer\n<</Size ' + at.length + '/Root 1 0 R>>\nstartxref\n' + start + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}
/* paper 是要印的那張表，maps 是 mapPaper 做的地籍圖頁。 */
async function makePdf(paper, maps) {
  var box = el('div', { class: 'pdfing', 'aria-hidden': 'true' }, paper), pics = [];
  document.body.append(box);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    var pages = pdfPages(pdfBlocks(paper.tBodies[0].rows[0].cells[0]));
    for (var i = 0; i < pages.length; i++) {
      var x = pdfCanvas(), p = pages[i], left = -box.getBoundingClientRect().left, h = p.head ? p.head.getBoundingClientRect() : null;
      if (h) pdfPaint(x.g, p.head, left, PDF_PAD - h.top);
      p.blocks.forEach(function (b) { b.nodes.forEach(function (n) { pdfPaint(x.g, n, left, PDF_PAD - p.from); }); });
      pics.push(await pdfJpeg(x));
    }
    for (var m = 0; m < maps.length; m++) {
      var img = maps[m].querySelector('img'), wide = maps[m].classList.contains('wide'), y = pdfCanvas(wide), W = wide ? PDF_H : PDF_W, H = wide ? PDF_W : PDF_H, pad = img.classList.contains('fit') ? 38 : 0;
      await img.decode();
      var k = pad ? Math.min((W - 2 * pad) / img.naturalWidth, (H - 2 * pad) / img.naturalHeight) : W / img.naturalWidth, w = img.naturalWidth * k, t = img.naturalHeight * k;
      y.g.drawImage(img, pad ? (W - w) / 2 : 0, pad ? (H - t) / 2 : 0, w, t);
      pics.push(await pdfJpeg(y));
    }
  } finally { box.remove(); }
  var out = pdfFile(pics);
  if (out.size > 9.5 * 1024 * 1024) throw new Error('PDF 有 ' + Math.ceil(out.size / 1048576) + ' MB，太大存不了。請少勾幾張圖。');
  return out;
}
function base64Of(blob) { return new Promise(function (ok, fail) { var r = new FileReader(); r.onload = function () { ok(r.result.split(',')[1]); }; r.onerror = function () { fail(new Error('PDF 讀不出來，請再試一次。')); }; r.readAsDataURL(blob); }); }

/* ---------- 列印那頁：檔名和存好之後的選項 ---------- */
function nameLine(p, shorts, changed) {
  var text = el('b', {}), form = el('div', {}), btn = el('button', { type: 'button', class: 'link', text: '改簡稱', 'aria-expanded': 'false' });
  function shut() { form.textContent = ''; btn.setAttribute('aria-expanded', 'false'); }
  btn.addEventListener('click', function () {
    if (form.firstChild) { shut(); return; }
    var i = el('input', { type: 'text', maxlength: 12, value: shortOf(p, shorts()) }), save = el('button', { type: 'button', class: 'go', text: '儲存' }), warn = el('div', { role: 'alert' });
    save.addEventListener('click', async function () {
      if (save.disabled) return;
      save.disabled = true; warn.textContent = '';
      try { var v = await server('setShort', p.id, i.value); shorts()[p.id] = v; shut(); changed(); toast(p.title + ' 的簡稱：' + v); }
      catch (e) { save.disabled = false; warn.append(el('p', { class: 'warn', text: reason(e) })); }
    });
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) save.click(); });
    form.append(el('div', { class: 'form' }, el('label', {}, p.title + ' 的簡稱', i), save, noButton(shut)), warn); btn.setAttribute('aria-expanded', 'true'); i.focus();
  });
  return { box: el('div', { class: 'fname' }, el('span', {}, '檔名 ', text), btn, form), say: function (n) { text.textContent = n + '.pdf'; } };
}
/* 存好的那份。複製要在按下去的當下做，瀏覽器才准，所以先複製、同時開放；開放失敗會講。 */
function sentBox(r, blob, kind, scan) {
  var file = new File([blob], r.name, { type: 'application/pdf' }), msg = el('div', { role: 'status' }), more = el('div', { class: 'actions', style: 'margin-top:12px' }), can = false;
  function say(text, cls) { msg.textContent = ''; msg.append(el('p', { class: cls || null, text: text })); }
  try { can = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { can = false; }
  var box = el('div', { class: 'sent' }, el('h2', { text: r.name }), el('p', { class: 'small', text: '已存到雲端「輸出檔案」。' }),
    scan ? el('p', { class: 'warn', text: '附的圖有規劃圖或掃描檔，系統沒辦法自動遮姓名。請先看過圖上沒有不該給的內容，再給出去。' }) : '');
  if (r.code) {
    var until = el('input', { type: 'date', min: later(0), max: r.max }), copy = el('button', { type: 'button', class: 'go', text: '複製網址' });
    until.value = r.until;
    copy.addEventListener('click', async function () {
      if (copy.disabled) return;
      var url = sendUrl(r.code), done = false, wait = null;
      try { wait = navigator.clipboard.writeText(url); } catch (e) { wait = Promise.reject(e); }
      copy.disabled = true; say('網址開放中…');
      try { await wait; done = true; } catch (e) { done = false; }
      try {
        await server('openSend', r.code, until.value);
        say((done ? '網址已複製，可以貼給對方。' : '請自己複製下面的網址。') + '到 ' + slash(until.value) + ' 為止，不用登入就能看。', 'good');
        if (!done) { var i = el('input', { type: 'text', class: 'url', readonly: true, 'aria-label': '分享網址' }); i.value = url; msg.append(i); i.select(); }
      } catch (e) { say('網址還不能用：' + reason(e), 'warn'); }
      copy.disabled = false;
    });
    box.append(el('div', { class: 'form' }, el('label', {}, '網址用到哪一天', until), copy), el('p', { class: 'small', text: '這個網址固定是現在的內容，之後改開價不會跟著變。要停用，到「對外分享」。' }));
  } else if (kind === 'holder') box.append(el('p', { class: 'warn', text: '含股東版有姓名，不能用網址給，只能傳 PDF。' }));
  if (can) more.append(el('button', { type: 'button', class: 'go' + (r.code ? ' line' : ''), text: '傳 PDF', on: { click: function () { navigator.share({ files: [file] }).catch(function (e) { if (e.name !== 'AbortError') say('這裡傳不出去，請改按「下載 PDF」。', 'warn'); }); } } }));
  more.append(el('button', { type: 'button', class: 'go line', text: '下載 PDF', on: { click: function () { var a = el('a', { href: URL.createObjectURL(file), download: r.name }); document.body.append(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000); } } }));
  if (r.folder) more.append(el('a', { href: gUrl('https://drive.google.com/drive/folders/' + encodeURIComponent(r.folder)), target: '_blank', rel: 'noopener', text: '打開雲端資料夾' }));
  box.append(more, msg);
  return box;
}

/* ---------- 對外分享那頁：存過的 PDF ---------- */
function sendsFold(p) { return fold('固定內容的 PDF', '分享當天的內容，不會跟著變', function () { return sendsBox(p); }, { free: true }); }
function sendsBox(p) {
  var box = el('div', {}, el('p', { role: 'status', text: '讀取中…' })), msg = el('div', { role: 'status' });
  function say(text, cls) { msg.textContent = ''; msg.append(el('p', { class: cls || null, text: text })); }
  async function run(b, job, text) { if (b.disabled) return; b.disabled = true; try { await job(); await load(); say(text, 'good'); } catch (e) { say(reason(e), 'warn'); } b.disabled = false; }
  function one(r) {
    var on = r.state === '分享中', tag = on ? r.opens.length ? ['green', '開過 ' + r.opens.length + ' 次'] : ['blue', '沒開過'] : ['gray', r.state === '已存檔' ? '沒開網址' : r.state];
    return fold(r.name.replace(/\.pdf$/, ''), [el('span', { class: 'tag ' + tag[0], text: tag[1] })], function () {
      var until = el('input', { type: 'date', min: later(0) }), go = el('button', { type: 'button', class: 'go', text: r.state === '已存檔' ? '開放網址' : '改到期日' }), stop = el('button', { type: 'button', class: 'askno', text: '停用' }), copy = el('button', { type: 'button', class: 'go line', text: '複製網址' });
      until.value = r.until || later(1);
      go.addEventListener('click', function () { run(go, function () { return server('openSend', r.code, until.value); }, '網址可以用到 ' + slash(until.value) + '。'); });
      stop.addEventListener('click', function () { run(stop, function () { return server('stopSend', r.code); }, '停用了，對方打不開。雲端的檔案還在。'); });
      copy.addEventListener('click', function () { navigator.clipboard.writeText(sendUrl(r.code)).then(function () { say('網址已複製。', 'good'); }, function () { say(sendUrl(r.code)); }); });
      return [fact('版本', r.kind), r.who ? fact('給誰', r.who) : '', fact('存檔', slash(r.made.slice(0, 16))), r.until ? fact('到期日', slash(r.until)) : '', r.opens.length ? fact('最近一次開啟', slash(r.opens[0])) : '',
        r.kind === '含股東版' ? el('p', { class: 'small', text: '有股東姓名，不能開網址。' }) : r.state === '已停用' ? '' : el('div', { class: 'form', style: 'align-items:flex-end' }, el('label', {}, '用到哪一天', until), go, on ? [copy, stop] : '')];
    }, { free: true });
  }
  async function load() { var rows = await server('listSends', p ? p.id : ''); box.textContent = ''; box.append(rows.length ? pages(rows.length, 5, 'sends', function (n) { return rows.slice(0, n).map(one); }) : el('p', { text: '還沒有。到專案按「分享 PDF」就能做。' })); }
  load().catch(function (e) { box.textContent = ''; box.append(el('p', { class: 'warn', text: reason(e) })); });
  return el('div', {}, box, msg);
}
/* ---------- 建案的客人名單：樂居留單、聯絡結果、來看的人。資料打開建案才讀，見 leads.gs ---------- */
var LEADS = null, LEADS_ASK = null, LEADS_AT = 0, LEADS_BAD = '', KIND_HINT = { '考慮中': '看過，還沒決定', '只要資料': '傳過資料，沒約' };
function hasLeads(pid) { return !LEADS || LEADS.project === pid; }
function isChase(p) { return p.kind === '要追'; }
/* 一進建案就先在背景讀，左欄的數字讀到再補。10 分鐘前讀的，點進名單時重新讀。 */
function loadLeads() {
  if (LEADS_ASK || (LEADS && Date.now() - LEADS_AT < 6e5)) return;
  LEADS_BAD = '';
  LEADS_ASK = server('getLeads').then(function (out) { putLeads(out); }, function (e) { LEADS_BAD = reason(e); }).then(function () {
    LEADS_ASK = null;
    var box = document.querySelector('[data-leadbox]'); if (box && !box.dataset.ready) fillLeads(box);
  });
}
function putLeads(out) { LEADS = out; LEADS_AT = Date.now(); }
function phoneText(p) { return /^09\d{8}$/.test(p) ? p.slice(0, 4) + '-' + p.slice(4, 7) + '-' + p.slice(7) : p; }
function same(list, first) { return (first ? [['', first]] : []).concat(list.map(function (x) { return [x, KIND_HINT[x] ? x + '（' + KIND_HINT[x] + '）' : x]; })); }
/* 存一筆：換掉整份名單再重畫，下面那條可以復原。 */
async function sendLead(button, warn, job, said, card) {
  if (busy) return;
  busy = true; if (button) button.disabled = true; if (warn) warn.textContent = '';
  try {
    var out = await inLine(job), undo = out.undo; putLeads(out); busy = false; view.scroll = window.scrollY;
    if (view.name === 'building' && view.tab === 'leads') { if (card) seen().card = card; draw(); }
    toast(said, undo ? function () { sendLead(null, null, function () { return server('undoLead', undo); }, '已復原：' + said.replace(/^[^：]*：/, ''), card); } : null);
  } catch (e) {
    busy = false; if (button) button.disabled = false;
    if (warn) warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); else toast('沒有存成功：' + reason(e));
  }
}
function showLeads(body, pid) { var box = el('div', { 'data-leadbox': '' }); body.append(box); loadLeads(); fillLeads(box); }
function fillLeads(box) {
  box.textContent = '';
  if (!LEADS) {
    if (LEADS_BAD) box.append(el('p', { class: 'warn', role: 'alert', text: '名單讀不出來：' + LEADS_BAD }), el('button', { type: 'button', class: 'go', text: '再讀一次', on: { click: function () { loadLeads(); fillLeads(box); } } }));
    else box.append(el('p', { role: 'status', text: '名單讀取中…' }));
    return;
  }
  box.dataset.ready = '1';
  var home = buildHome(LEADS.project), find = el('input', { type: 'search', maxlength: 40, 'aria-label': '找客人', placeholder: '打姓名或電話，後三碼也可以', autocomplete: 'off' }), clear = el('button', { type: 'button', class: 'link', text: '清除', on: { click: function () { find.value = ''; typed(); find.focus(); } } }), list = el('div', {});
  find.value = home.leadFind || '';
  function typed() { home.leadFind = find.value; seen().shown = {}; seen().card = ''; show(); }
  find.addEventListener('input', typed);
  function show() {
    list.textContent = ''; clear.hidden = !find.value;
    var word = find.value.trim(), tab = home.leadTab || '要追', by = {}; LEADS.kinds.forEach(function (k) { by[k] = LEADS.people.filter(function (p) { return p.kind === k; }); });
    // 來客紀錄裡成交、但沒有留單的，也列在已成交
    by['已成交'] = by['已成交'].concat(LEADS.visits.filter(function (v) { return v.result === '成交' && !by['已成交'].some(function (p) { return p.name === v.name; }); }));
    by['全部'] = LEADS.people; by['來客紀錄'] = LEADS.visits;
    leadSide(by, word ? '' : tab, function (k) { home.leadTab = k; home.leadWhy = home.leadFind = find.value = ''; seen().shown = {}; seen().card = ''; show(); });
    if (word) { found(word); return; }
    var items = by[tab], bar = el('div', { class: 'leadbar' });
    if (tab === '不考慮') {
      var why = home.leadWhy || '', count = function (w) { return items.filter(function (p) { return p.why === w; }).length; }, none = count('');
      bar.append(dropDown('為什麼不考慮', [['', '全部原因']].concat(LEADS.whys.map(function (w) { return [w, w + '　' + count(w) + ' 位']; }), none ? [['?', '沒寫原因　' + none + ' 位']] : []), why, function (v) { home.leadWhy = v; seen().shown = {}; seen().card = ''; show(); list.querySelector('select').focus(); }));
      if (why) items = items.filter(function (p) { return p.why === (why === '?' ? '' : why); });
    }
    items = newest(items); if (bar.firstChild) list.append(bar);
    if (tab === '已成交') list.append(el('p', { class: 'small', text: '只有名單和來客紀錄裡標成交的，賣了幾戶看「銷售」。' }));
    list.append(items.length ? cards('lead' + tab, items, function (x) { return leadCard(x, tab === '要追' && x === items[0]); }) : el('p', { text: tab === '要追' ? '沒有要追的。' : '還沒有。' }));
  }
  /* 打數字就比電話，其他比姓名；來客紀錄沒有電話欄，比姓名和內容。 */
  function found(word) {
    var low = word.toLowerCase().replace(/\s+/g, ''), digits = word.replace(/[\s-]/g, ''), num = /^\d+$/.test(digits);
    function has(text) { return text.toLowerCase().replace(num ? /[\s-]/g : /\s+/g, '').indexOf(num ? digits : low) >= 0; }
    var people = newest(LEADS.people.filter(function (p) { return num ? p.id.indexOf(digits) >= 0 : [p.name].concat(p.other).some(has); })), visits = newest(LEADS.visits.filter(function (v) { return num ? has(v.text) : has(v.name); }));
    if (num) people.sort(function (a, b) { return tail(b) - tail(a); });
    function tail(p) { return p.id.slice(-digits.length) === digits ? 1 : 0; }
    var all = people.concat(visits);
    list.append(el('p', { class: 'leadfound', role: 'status' }, el('b', { text: all.length ? '找到 ' + (people.length ? people.length + ' 位' : '') + (visits.length ? (people.length ? '，' : '') + '來客紀錄 ' + visits.length + ' 筆' : '') : '找不到「' + word + '」' })));
    if (all.length) list.append(cards('leadfind', all, function (x) { return leadCard(x, all.length === 1); }));
  }
  box.append(el('div', { class: 'leadfind' }, find, clear), list); show();
}
/* 左欄：分類直接點。手機收成一個按鈕，跟工程的左欄一樣。now 空的＝正在找人。 */
function leadSide(by, now, pick) {
  var side = document.querySelector('[data-leadside]'); if (!side) return;
  function row(k) { return el('button', { type: 'button', 'aria-pressed': String(k === now), on: { click: function () { pick(k); var on = side.querySelector('[aria-pressed=true]'); (on.offsetParent ? on : side.querySelector('.sidepick')).focus(); } } }, el('span', { text: k }), el('span', { class: 'count', text: String(by[k].length) })); }
  var nav = el('div', { class: 'side', role: 'group', 'aria-label': '看哪一類' }, LEADS.kinds.map(row), el('hr'), ['全部', '來客紀錄'].map(row));
  var open = el('button', { type: 'button', class: 'sidepick', 'aria-expanded': 'false', on: { click: function () { open.setAttribute('aria-expanded', String(nav.classList.toggle('on'))); } } }, el('b', { text: now ? now + '　' + by[now].length + (now === '來客紀錄' ? ' 筆' : ' 位') : '選分類' }));
  side.textContent = ''; side.append(open, nav);
}
function newest(list) { return list.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return a[0].day < b[0].day ? 1 : a[0].day > b[0].day ? -1 : b[1] - a[1]; }).map(function (x) { return x[0]; }); }
function leadLine(label, value) { return el('div', { class: 'leadline' }, el('span', { text: label }), el('div', {}, value)); }
function dayText(d) { return d ? shortDate(d) : '沒寫日期'; }
function leadCard(x, first) { return x.stamp === undefined ? visitCard(x, first) : personCard(x, first); }
function visitCard(v, first) {
  return card(v.id, el('b', { text: v.name || '沒留姓名' }), oneLine([(v.day ? dayText(v.day) : v.when) + ' 來看', v.text]), function () {
    return [v.day ? '' : leadLine('日期', v.when), leadLine('來源', v.from || '未註明'), leadLine('內容', v.text), v.against ? leadLine('不喜歡', v.against) : ''];
  }, { first: first, tag: el('span', { text: v.result }) });
}
function personCard(p, first) {
  var last = p.story[p.story.length - 1], chase = isChase(p);
  return card(p.id, el('b', { text: p.name }), oneLine([dayText(p.day) + ' 留單', last && !p.fresh ? last.text : '']), function () {
    var warn = el('div', {}), form = el('div', {}), log = el('div', {}), tel = 'tel:' + p.id;
    var lines = p.days.slice().map(function (d, i) { return { day: d, text: i ? '又在樂居留單' : '樂居留單', at: 0 }; }).concat(p.story.map(function (s) { return { day: s.day, text: s.text, at: 1 }; }));
    lines = lines.map(function (l, i) { return [l, i]; }).sort(function (a, b) { return a[0].day < b[0].day ? -1 : a[0].day > b[0].day ? 1 : a[0].at - b[0].at || a[1] - b[1]; }).map(function (l) { return leadLine(dayText(l[0].day), l[0].text); });
    // 一次最多 6 次，太早的先收起來
    if (lines.length > 6) { var old = lines.slice(0, -5), more = link('更早的 ' + old.length + ' 次', function () { more.replaceWith.apply(more, old); }); log.append(more); lines = lines.slice(-5); }
    log.append.apply(log, lines);
    var acts = el('div', { class: 'actions acts' }, el('button', { type: 'button', class: 'go' + (chase ? '' : ' line'), text: '記錄聯絡', on: { click: function () { acts.hidden = true; form.append(leadForm(p, warn, function () { form.textContent = warn.textContent = ''; acts.hidden = false; })); form.querySelector('textarea').focus(); } } }), el('a', { class: 'go line leadtel', href: tel, text: '打電話' }));
    return [leadLine('電話', el('a', { href: tel, text: phoneText(p.id) })), p.where || p.time ? leadLine('居住地', [p.where, p.time ? '方便 ' + p.time : ''].filter(Boolean).join('，')) : '', p.other.length ? leadLine('也留過', p.other.join('、')) : '', log, p.note ? leadLine('備註', p.note) : '', acts, form, warn];
  }, { first: first, tag: el('span', { class: p.fresh ? 'late' : null, text: p.fresh ? '還沒聯絡' : p.kind + (p.why ? '：' + p.why : '') }) });
}
/* 哪天的事：預設今天，要補記才改。 */
function dayInput() { var i = el('input', { type: 'date', max: iso(new Date()) }); i.value = iso(new Date()); return i; }
function leadForm(p, warn, close) {
  var note = el('textarea', { rows: 2, maxlength: 500, placeholder: '例如：約這週六下午來看' }), day = dayInput(), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  var why = dropDown('為什麼不考慮', same(LEADS.whys, '請選擇'), p.why), more = el('label', {}, '為什麼不考慮', why), kind = dropDown('分類', same(LEADS.kinds), p.kind, function (k) { more.hidden = k !== '不考慮'; });
  more.hidden = p.kind !== '不考慮';
  save.addEventListener('click', function () {
    var bad = !note.value.trim() ? ['請寫聯絡結果。', note] : kind.value === '不考慮' && !why.value ? ['請選不考慮的原因。', why] : null;
    if (bad) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: bad[0] })); bad[1].focus(); return; }
    var input = { stamp: p.stamp, note: note.value, kind: kind.value, why: kind.value === '不考慮' ? why.value : '', day: day.value };
    sendLead(save, warn, function () { return server('recordLead', p.id, input); }, '記好了：' + p.name + '，' + input.kind, p.id);
  });
  return el('div', { class: 'todoform cutform' }, el('label', {}, '聯絡結果', note), el('label', {}, '分類', kind), more, el('label', { class: 'leadday' }, '哪天的事', day), el('div', { class: 'actions' }, save, link('先不要', close)));
}
function visitForm(close) {
  var warn = el('div', {}), from = dropDown('怎麼知道的', same(LEADS.from, '沒問到'), ''), end = dropDown('結果', same(LEADS.ends, '請選擇'), ''), name = el('input', { type: 'text', maxlength: 50, placeholder: '例如：陳先生' }), text = el('textarea', { rows: 3, maxlength: 1000, placeholder: '例如：和太太來，看 3 房，回去跟家人討論。有留電話也寫在這裡' }), against = el('input', { type: 'text', maxlength: 100, placeholder: '可以不填，例如：戶外停車' }), day = dayInput(), save = el('button', { type: 'button', class: 'go', text: '存起來' });
  save.addEventListener('click', function () {
    var bad = !name.value.trim() ? ['請填姓名。', name] : !text.value.trim() ? ['請寫看了什麼、說了什麼。', text] : !end.value ? ['請選結果。', end] : null;
    if (bad) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: bad[0] })); bad[1].focus(); return; }
    var input = { day: day.value, name: name.value, from: from.value, text: text.value, against: against.value, result: end.value };
    sendLead(save, warn, function () { return server('addVisit', input).then(function (out) { var h = buildHome(LEADS.project); h.leadTab = '來客紀錄'; h.leadFind = ''; return out; }); }, '存好了：' + input.name.trim());
  });
  return el('div', { class: 'job addform' }, el('h2', { text: '新增來客' }), el('div', { class: 'todoform' }, el('label', {}, '姓名', name), el('label', {}, '看了什麼、說了什麼', text), el('label', {}, '結果', end), el('label', {}, '怎麼知道的', from), el('label', {}, '不喜歡的地方', against), el('label', { class: 'leadday' }, '哪天來的', day), warn, el('div', { class: 'actions' }, save, link('先不要', close))));
}
/* ---------- 建案的銷售：樓層圖，點一戶改狀態。資料點進來才讀，見 sales.gs ---------- */
var SALES = null, SALES_ASK = null, SALES_AT = 0, SALES_BAD = '';
function hasSales(pid) { return !SALES || SALES.project === pid; }
function loadSales() {
  if (SALES_ASK || (SALES && Date.now() - SALES_AT < 6e5)) return;
  SALES_BAD = '';
  SALES_ASK = server('getSales').then(function (out) { SALES = out; SALES_AT = Date.now(); }, function (e) { SALES_BAD = reason(e); }).then(function () {
    SALES_ASK = null;
    var box = document.querySelector('[data-salebox]'); if (box && !box.dataset.ready) fillSales(box);
  });
}
/* 存好就重畫，下面那條可以復原。 */
async function sendSale(button, warn, job, said) {
  if (busy) return;
  busy = true; if (button) button.disabled = true; if (warn) warn.textContent = '';
  try {
    var out = await inLine(job), undo = out.undo; SALES = out; SALES_AT = Date.now(); busy = false; view.scroll = window.scrollY;
    if (view.name === 'building' && view.tab === 'sales') { buildHome(SALES.project).sale = ''; draw(); }
    toast(said, undo ? function () { sendSale(null, null, function () { return server('undoSale', undo); }, '已復原：' + said.replace(/^[^：]*：/, '')); } : null);
  } catch (e) {
    busy = false; if (button) button.disabled = false;
    if (warn) warn.append(el('p', { class: 'warn', role: 'alert', text: reason(e) })); else toast('沒有存成功：' + reason(e));
  }
}
function showSales(body) { var box = el('div', { 'data-salebox': '' }); body.append(box); loadSales(); fillSales(box); }
function fillSales(box) {
  box.textContent = '';
  if (!SALES) {
    if (SALES_BAD) box.append(el('p', { class: 'warn', role: 'alert', text: '銷控表讀不出來：' + SALES_BAD }), el('button', { type: 'button', class: 'go', text: '再讀一次', on: { click: function () { loadSales(); fillSales(box); } } }));
    else box.append(el('p', { role: 'status', text: '銷控表讀取中…' }));
    return;
  }
  box.dataset.ready = '1';
  var home = buildHome(SALES.project), units = SALES.units, free = units.filter(function (u) { return u.state === '可售'; });
  function once(list) { return list.filter(function (v, i) { return list.indexOf(v) === i; }).sort(); }
  var floors = once(units.map(function (u) { return u.floor; })).reverse(), sides = once(units.map(function (u) { return u.id.slice(-1); }));
  function total(list) { return list.reduce(function (n, u) { return n + u.area; }, 0); }
  box.append(el('div', { class: 'salesum' }, [['總戶數', units.length], ['已售', units.length - free.length], ['可售', free.length], ['可售坪數', fmt(total(free), 2)]].map(function (x) { return el('div', {}, el('span', { text: x[0] }), el('b', { text: String(x[1]) })); })));
  var map = el('div', { class: 'salemap', style: 'grid-template-columns:44px repeat(' + sides.length + ',minmax(0,1fr))' }), panel = el('div', { class: 'salepanel job' });
  map.append(el('span', {}), el('div', { class: 'salerow' }, sides.map(function (s) { var u = units.filter(function (x) { return x.id.slice(-1) === s; })[0]; return el('b', { class: 'salehead', text: s + ' 戶' + (u.plan ? '　' + u.plan.split(' ').slice(0, 2).join(' ') : '') }); })));
  floors.forEach(function (f) {
    map.append(el('b', { class: 'salefloor', text: f }), el('div', { class: 'salerow', 'data-floor': f }, sides.map(function (s) {
      var u = units.filter(function (x) { return x.floor === f && x.id.slice(-1) === s; })[0];
      if (!u) return el('span', { class: 'salenone', text: '—' });
      return el('button', { type: 'button', class: u.state === '可售' ? 'sale free' : 'sale', 'data-unit': u.id, 'aria-expanded': 'false', on: { click: function () { if (busy) return; pick(home.sale === u.id ? '' : u.id, true); } } }, el('b', { text: u.id }), el('span', { text: u.state }), el('span', { class: 'saleat', text: fmt(u.area, 2) + ' 坪' }));
    })));
  });
  box.append(map, el('p', { class: 'small', text: '綠色可售、灰色已售，點一戶就能改。' }));
  if (home.sale) pick(home.sale, false);
  function pick(id, move) {
    home.sale = id; panel.remove(); panel.textContent = '';
    map.querySelectorAll('[data-unit]').forEach(function (b) { b.setAttribute('aria-expanded', String(b.dataset.unit === id)); });
    var u = units.filter(function (x) { return x.id === id; })[0]; if (!u) { home.sale = ''; return; }
    // 開在那一層的下面，手機不用往下找
    map.querySelector('[data-floor="' + u.floor + '"]').after(panel);
    var warn = el('div', {}), price = el('input', { type: 'text', inputmode: 'decimal', maxlength: 9, placeholder: '可以之後再填', value: u.price ? fmt(u.price, u.price % 1 ? 2 : 0) : '' }), more = el('label', {}, '成交價（萬）', price), save = el('button', { type: 'button', class: 'go', text: '存起來' });
    var state = dropDown('狀態', SALES.states.map(function (s) { return [s, s]; }), u.state, function (v) { more.hidden = v !== '已售'; warn.textContent = ''; });
    more.hidden = u.state !== '已售';
    price.addEventListener('input', function () { warn.textContent = ''; });
    save.addEventListener('click', function () {
      var typed = price.value.replace(/[,\s]/g, ''), sold = state.value === '已售';
      if (sold && typed && (!/^\d{1,5}(\.\d{1,2})?$/.test(typed) || !Number(typed))) { warn.textContent = ''; warn.append(el('p', { class: 'warn', role: 'alert', text: '成交價請填幾萬，例如 1200。' })); price.focus(); return; }
      if (state.value === u.state && (sold && typed ? Number(typed) : 0) === u.price) { pick('', false); return; }
      var input = { stamp: u.stamp, state: state.value, price: sold ? typed : '' };
      sendSale(save, warn, function () { return server('setSale', u.id, input); }, (state.value === u.state ? '改好了：' : '改成' + state.value + '：') + u.id);
    });
    var parts = [['室內', u.inner], ['陽台', u.porch], ['公設', u.shared], ['露臺', u.deck]].filter(function (x) { return x[1]; }).map(function (x) { return x[0] + ' ' + fmt(x[1], 2); }).join('、');
    panel.append(el('h2', { text: u.id + '　' + u.plan }), el('p', { class: 'small', text: '權狀 ' + fmt(u.area, 2) + ' 坪（' + parts + '）' + (u.park ? '，車位 ' + u.park : '') }), el('div', { class: 'todoform' }, el('label', {}, '狀態', state), more, warn, el('div', { class: 'actions', style: 'margin-top:14px' }, save, link('先不要', function () { pick('', false); map.querySelector('[data-unit="' + u.id + '"]').focus(); }))));
    if (move) panel.scrollIntoView({ block: 'nearest' });
  }
}
/* ---------- 自動登出的時間 ---------- */
/* 計時在 finance.js 的 leaveWhenIdle，兩個平台共用。這裡把時間換成設定的；0 是不自動登出。 */
function setIdle(t) { DB.idle = t; IDLE = (FIN ? t.fin : t.work) * 60000 || Infinity; }
function startIdle() { setIdle(DB.idle || { work: 0, fin: 10 }); leaveWhenIdle(); }
function showAccessIdle() {
  showAccess();
  var spot = el('div', { style: 'margin:0 0 20px' });
  main.querySelector('p.small').after(spot);
  idleBox(spot, false);
}
function idleBox(spot, open) {
  var t = DB.idle, say = function (n) { return n ? n + ' 分鐘' : '不自動登出'; };
  spot.textContent = '';
  spot.append(fold('自動登出', FIN ? '工作平台 ' + say(t.work) + '，財務後台 ' + say(t.fin) : say(t.work), function () {
    function field(label, value, max, hint) {
      var i = el('input', { type: 'number', inputmode: 'numeric', min: 1, max: max, step: 1, placeholder: hint, style: 'width:150px' });
      i.value = i.defaultValue = value || '';
      return [el('label', {}, label, i), i];
    }
    var work = field('工作平台（分鐘）', t.work, 480, '不自動登出'), fin = FIN ? field('財務後台（分鐘）', t.fin, 60, '10') : null;
    var ok = el('button', { type: 'submit', class: 'go', text: '儲存' }), long = el('p', { class: 'warn', role: 'status', hidden: true, text: '財務後台超過 15 分鐘，離開座位時別人比較容易看到財務資料。還是可以存。' }), warn = el('div', { role: 'alert' });
    var form = el('form', { class: 'form', style: 'margin:8px 0;align-items:flex-end', novalidate: true }, work[0], fin && fin[0], ok);
    function check() { long.hidden = !fin || !(Number(fin[1].value) > 15); }
    if (fin) fin[1].addEventListener('input', check);
    check();
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); if (ok.disabled) return;
      warn.textContent = '';
      try {
        if (work[1].validity.badInput || fin && fin[1].validity.badInput) throw new Error('請填數字。');
        var next = { work: Number(work[1].value) };
        if (fin) next.fin = fin[1].value === '' ? 10 : Number(fin[1].value);
        ok.disabled = true;
        setIdle(await server('saveIdle', next));
        idleBox(spot, true); toast('自動登出時間改好了');
      } catch (x) { ok.disabled = false; warn.append(el('p', { class: 'warn', text: '沒有改成功：' + reason(x) })); }
    });
    return [form, long, warn,
      el('p', { class: 'small', text: '這段時間都沒動滑鼠、鍵盤或螢幕就登出，打到一半沒存的內容會不見。工作平台空白就是不自動登出。' + (FIN ? '財務後台空白是 10 分鐘，最多 60 分鐘，因為滿 1 小時本來就要重新登入。' : '財務後台的時間，要到財務後台的「權限」改。') }),
      el('p', { class: 'small', text: '所有人都用同一個時間。已經打開的其他畫面，重新整理後才會換成新的。' })];
  }, { free: true, open: open }));
}

/* ---------- 上傳謄本 ---------- */
var PDF = (function () {
/* 謄本讀取：PDF 轉文字、拆成一筆一筆地號。網頁和批次讀取共用這一份。 */
var OLD_GLYPHS = { '㈯': '土', '㆞': '地', '㆒': '一', '㆓': '二', '㆔': '三', '㆕': '四', '㆟': '人', '㆖': '上', '㆗': '中', '㆘': '下', '㈰': '日', '㈪': '月', '㈫': '火', '㈬': '水', '㈭': '木', '㈮': '金', '㈲': '有', '㈴': '名', '㈳': '社', '㈵': '特', '㈾': '資', '㈱': '株', '㈹': '代', '㈶': '財', '㈻': '學', '㈼': '監', '㈽': '企', '㉁': '休', '㊞': '印', '㈷': '祝', '㈸': '勞', '㉂': '自', '㉃': '至', '㈠': '一', '㈡': '二', '㈢': '三', '㈣': '四', '㈤': '五', '㈥': '六', '㈦': '七', '㈧': '八', '㈨': '九', '㈩': '十' };

function normalize(text) {
  // 舊謄本用相容字（例如㆞、㈯），要先換回一般字
  return text.replace(/[㆐-㆟㈠-㉃㊞]/g, function (c) { return OLD_GLYPHS[c] || c; })
    .normalize('NFKC').replace(/[ \t\u00a0]/g, '');
}

async function pdfText(lib, bytes) {
  var task = lib.getDocument({ data: bytes, cMapUrl: CDN + 'cmaps/', cMapPacked: true, isEvalSupported: false, verbosity: 0 });
  var doc = await task.promise;
  try {
    var out = '';
    for (var i = 1; i <= doc.numPages; i++) {
      var content = await (await doc.getPage(i)).getTextContent();
      var rows = {};
      content.items.forEach(function (it) {
        if (!it.str || Math.abs(it.transform[1]) > 0.5) return;   // 斜的是浮水印
        var y = Math.round(it.transform[5] / 3);
        (rows[y] = rows[y] || []).push(it);
      });
      Object.keys(rows).map(Number).sort(function (a, b) { return b - a; }).forEach(function (y) {
        out += rows[y].sort(function (a, b) { return a.transform[4] - b.transform[4]; })
          .map(function (it) { return it.str; }).join('') + '\n';
      });
    }
    return normalize(out);
  } finally {
    task.destroy();
  }
}

/* ---------- 拆解謄本 ---------- */
function shortNo(no) {
  var p = no.split('-').map(Number);
  return p[1] ? p[0] + '-' + p[1] : String(p[0]);
}
function gcd(a, b) { return b ? gcd(b, a % b) : a; }
function sumFractions(list) {
  var n = 0n, d = 1n;
  list.forEach(function (f) {
    var fd = BigInt(f.den);
    n = n * fd + BigInt(f.num) * d; d = d * fd;
    var g = gcd(n, d) || 1n; n /= g; d /= g;
  });
  return { num: n, den: d };
}
function pick(re, s) { var m = re.exec(s); return m ? m[1] : ''; }

/** 姓名一律遮罩後才往外送。公司、銀行、政府機關保留全名。 */
function maskName(name) {
  var n = name.replace(/([*])[0-9A-Z]{2}$/, '$1').replace(/\*/g, '＊');
  if (!n || n.indexOf('＊') >= 0) return n;
  if (/公司|銀行|農會|漁會|合作社|信用|政府|機關|中華民國|法人|學校|公所|署$|局$|會$|寺$|宮$|廟$|公業|號$|[市縣鄉鎮]$/.test(n)) return n;
  return n.charAt(0) + '＊＊';
}
function rocDate(s) {
  var m = /民國(\d+)年(\d+)月(\d+)日/.exec(s || '');
  return m ? (Number(m[1]) + 1911) + '-' + pad(m[2]) + '-' + pad(m[3]) : '';
}
function number(s) { return s ? Number(s.replace(/,/g, '')) : null; }

function parseTranscript(text) {
  var pages = text.split(/(?=(?:土地|建物)登記第[一二三]類謄本\()/).filter(function (p) { return /^(土地|建物)登記第/.test(p); });
  var parts = [];
  pages.forEach(function (p) {
    // 有些謄本每一頁都重印標題，第 2 頁起要接回前一筆
    var id = pageKey(p), last = parts[parts.length - 1];
    if (last && id && last.id === id && Number(pick(/頁次:0*(\d+)/, p)) > 1) last.text += '\n' + p.replace(/^[^\n]*\n[^\n]*\n/, '');
    else parts.push({ id: id, text: p });
  });
  return parts.map(function (part) { return parseOne(part.text); });
}
var HEAD = /\n(\S*?[區鄉鎮市])(\S+?段(?:\S+?小段)?)(\d{4}-\d{4}|\d{5}-\d{3})(地號|建號)/;
function pageKey(p) { var h = HEAD.exec(p); return h ? h.slice(1).join('|') : ''; }

function entries(section) {
  return section.split(/(?=\n(?:[0-9A-Z]{2})?\(\d{4}\)登記次序:)/).filter(function (e) { return /^\n(?:[0-9A-Z]{2})?\(\d{4}\)登記次序:/.test(e); });
}

function parseOne(p) {
  var title = /^(土地|建物)登記第([一二三])類謄本\(([^)\n]*)\)/.exec(p) || [];
  var head = HEAD.exec(p) || [];
  var price = /(\d+)年(\d+)月公告土地現值:\**([\d,.]+)/.exec(p);
  var ownerPart = pick(/所有權部\**([\s\S]*?)(?:他項權利部|謄本列印完畢|$)/, p);
  var rightPart = pick(/他項權利部\**([\s\S]*)/, p);
  var owners = entries(ownerPart).map(function (e) {
    var f = /\n(?:[0-9A-Z]{2})?權利範圍:[^\d\n]*?\**(\d+)分之(\d+)/.exec(e);
    return {
      order: pick(/登記次序:(\d+(?:-\d+)?)/, e), name: maskName(pick(/\n(?:[0-9A-Z]{2})?(?:所有權人|管理者):([^\n]*)/, e)),
      num: f ? f[2] : '', den: f ? f[1] : '', date: rocDate(pick(/登記日期:([^\n]*?日)/, e)), reason: pick(/登記原因:([^\n]*)/, e).replace(/[0-9A-Z]{2}$/, '')
    };
  });
  var rights = entries(rightPart).map(function (e) {
    return {
      order: pick(/登記次序:(\d+(?:-\d+)?)/, e), type: pick(/權利種類:([^\n]*)/, e).replace(/[0-9A-Z]{2}$/, ''), holder: maskName(pick(/\n(?:[0-9A-Z]{2})?權利人:([^\n]*)/, e)),
      amount: number(pick(/擔保債權總金額:[^\d\n]*([\d,]+)/, e)), date: rocDate(pick(/登記日期:([^\n]*?日)/, e)),
      receipt: pick(/收件年期:(民國\d+年)/, e) + pick(/字號:([^\n]*?第\d+號)/, e)
    };
  });
  var shares = owners.filter(function (o) { return o.den; });
  var sum = sumFractions(shares);
  return {
    kind: title[1] || '', cls: title[2] || '', scope: title[3] || '', partial: /個人/.test(title[3] || ''),
    code: pick(/謄本種類碼:([^,\n]+)/, p) || pick(/謄本檢查號:([^,\n]+)/, p),
    district: head[1] || '', section: head[2] || '', no: head[3] ? shortNo(head[3]) : '',
    date: rocDate(pick(/列印時間:([^\n]*?日)/, p)),
    area: number(title[1] === '建物' ? pick(/總面積:\**([\d,.]+)平方公尺/, p) : pick(/[^總]面積:\**([\d,.]+)平方公尺/, p)),
    price: price ? number(price[3]) : null, priceYm: price ? price[1] + '/' + price[2] : '',
    owners: owners, rights: rights,
    sumText: sum.num + '/' + sum.den, sumOk: shares.length > 0 && shares.length === owners.length && sum.num === 1n && sum.den === 1n,
    joint: /公同共有/.test(ownerPart),
    limited: /查封|假扣押|假處分|預告登記/.test(ownerPart)
  };
}
function pad(s) { return ('0' + Number(s)).slice(-2); }

/** 檔名：日期--地段地號.pdf，第一類在最後加 (一類) */
function suggestName(items) {
  var date = items.map(function (x) { return x.date; }).sort().pop() || '';
  var groups = [];
  items.forEach(function (x) {
    var key = x.section + (x.kind === '建物' ? '建號' : '');
    var g = groups.filter(function (o) { return o.key === key; })[0];
    if (!g) groups.push(g = { key: key, nos: [] });
    if (g.nos.indexOf(x.no) < 0) g.nos.push(x.no);
  });
  var label = groups.map(function (g) { return g.key + g.nos.join(','); }).join(',');
  if (label.length > 100) label = groups[0].key + groups[0].nos[0] + '等' + groups.reduce(function (n, g) { return n + g.nos.length; }, 0) + '筆';
  var first = items.some(function (x) { return x.cls === '一'; });
  return date + '--' + label + (first ? '(一類)' : '') + '.pdf';
}


return { text: pdfText, parse: parseTranscript, name: suggestName, rocDate: rocDate, shortNo: shortNo };
})();
var CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/', MAX_BYTES = 10 * 1024 * 1024;
var CHANGED = '雲端，內容已變動，先不要給仲介', UNCHECKED = '雲端，他項未核對';
var pdfLib = null;
/* 固定版本並核對雜湊值，程式被換掉就不會執行。 */
function loadPdf() {
  if (!pdfLib) {
    pdfLib = new Promise(function (ok, fail) {
      var s = el('script', { src: CDN + 'build/pdf.min.js', integrity: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e', crossorigin: 'anonymous', on: { load: ok, error: function () { fail(new Error('PDF 讀取程式載入失敗，請檢查網路後重新整理。')); } } });
      document.head.appendChild(s);
    }).then(function () { return fetch(CDN + 'build/pdf.worker.min.js', { integrity: 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2' }); }).then(function (r) {
      if (!r.ok) throw new Error('PDF 讀取程式載入失敗。');
      return r.blob();
    }).then(function (b) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
      return window.pdfjsLib;
    });
    pdfLib.catch(function () { pdfLib = null; });
  }
  return pdfLib;
}
function toBase64(file) {
  return new Promise(function (ok, fail) {
    var r = new FileReader();
    r.onload = function () { ok(String(r.result).split(',')[1] || ''); };
    r.onerror = function () { fail(new Error('讀不到這個檔案。')); };
    r.readAsDataURL(file);
  });
}

/** 1 第一類、2 第二類、3 第三類、0 地籍圖。掃描檔看檔名有沒有註記。 */
function docGroup(type, name) {
  if (type === '地籍圖') return 0;
  if (type.indexOf('第一類') === 0 || (type === '掃描謄本' && /[(（]一類/.test(name))) return 1;
  return type.indexOf('第三類') === 0 ? 3 : 2;
}
/** 新的那一份能不能取代舊的：二類可以取代全部，一類和三類只能取代同一類。 */
function covers(next, old) { return next.group === 2 || (next.group === old.group && !(next.type.indexOf('個人') >= 0 && old.type.indexOf('個人') < 0)); }
function newer(next, old) { return next.date > old.date || (next.date === old.date && old.type === '掃描謄本' && next.type !== '掃描謄本'); }
function onCloud(key) { return (DB.byKey[key] || []).filter(function (t) { return t.file.cloud && t.file.group; }); }

/** 裡面每一筆都有更新的謄本，這份才算舊檔。 */
function outdated() {
  return DB.docs.filter(function (f) {
    return f.cloud && f.group && f.targets.length && f.targets.every(function (t) {
      return onCloud(t.key).some(function (o) { return o.file !== f && covers(o.file, f) && o.file.date > f.date; });
    });
  });
}

function sameHolder(a, b) { return !a || !b || a === b || (/＊/.test(a + b) && a.charAt(0) === b.charAt(0)); }
/** 他項比對：登記次序、權利人、種類、擔保金額、收件字號。 */
function sameRights(a, b) {
  if (a.length !== b.length) return false;
  var left = b.slice();
  return a.every(function (x) {
    for (var i = 0; i < left.length; i++) {
      var y = left[i];
      if (x.order === y.order && x.type === y.type && Number(x.amount || 0) === Number(y.amount || 0) && x.receipt === y.receipt && sameHolder(x.holder, y.holder)) { left.splice(i, 1); return true; }
    }
    return false;
  });
}

/** 決定放不放雲端，以及線上的二類要怎麼標。 */
function decide(doc) {
  var copy = doc.code && DB.docs.filter(function (f) { return f.code === doc.code && f.date === doc.date && f.type === doc.type && f.state !== '已移除'; })[0];
  if (copy) return { stop: '這份已經存過了：' + copy.name + '。' };
  if (!doc.group) {
    var keys = function (list) { return list.map(function (x) { return x.key; }).sort().join(); };
    var same = DB.docs.filter(function (f) { return f.type === '地籍圖' && f.date === doc.date && f.state !== '已移除' && keys(f.targets) === keys(doc.items); })[0];
    if (same) return { stop: '同一天、同樣地號的地籍圖已經存過了：' + same.name + '。' };
  }
  if (!doc.group) return { cloud: true, why: '地籍圖放進專案的「圖」資料夾。', marks: [] };
  var beaten = doc.items.every(function (x) {
    return onCloud(x.key).some(function (o) { return covers(o.file, doc) && !newer(doc, o.file); });
  });
  if (beaten) return { stop: '雲端已經有同一天或更新的謄本，這份不用上傳。' };
  if (doc.group !== 1) return { cloud: true, why: '放進專案的「謄本」資料夾。', marks: [] };

  var marks = {}, need = false, notes = [], checked = {};
  doc.items.forEach(function (x) {
    var s = onCloud(x.key).filter(function (t) { return t.file.group === 2; }).sort(function (a, b) { return a.file.date < b.file.date ? 1 : -1; })[0];
    if (!s) { need = true; notes.push(x.title + ' 線上沒有第二類'); return; }
    if (newer(s.file, doc)) return;
    var id = s.file.id;
    if (s.area === '' || x.area === '') { need = true; marks[id] = marks[id] || UNCHECKED; notes.push(x.title + ' 是掃描檔，沒辦法比對'); return; }
    var area = Math.abs(s.area - x.area) < 0.005;
    if (doc.partial) {
      if (area) marks[id] = marks[id] || UNCHECKED;
      else { marks[id] = CHANGED; notes.push(x.title + ' 面積和線上的第二類不同'); }
      return;
    }
    if (area && sameRights(x.rights, s.rights)) { checked[s.id] = true; return; }
    need = true; marks[id] = CHANGED; notes.push(x.title + (area ? ' 他項' : ' 面積') + '和線上的第二類不同');
  });
  var list = [];
  DB.docs.forEach(function (f) {
    if (marks[f.id]) { if (f.state !== CHANGED && f.state !== marks[f.id]) list.push([f.id, marks[f.id], f.name]); }
    else if (f.cloud && f.state !== '雲端' && f.targets.length && f.targets.every(function (t) { return checked[t.id]; })) list.push([f.id, '雲端', f.name]);
  });
  return { cloud: need, marks: list,
    why: need ? '第一類放進「謄本」資料夾，檔名加「(一類)」；線上的第二類保留。' + notes.join('；') + '。' :
      doc.partial ? '這是個人謄本，看不到他項，所以不放雲端，只記錄內容。線上的第二類保留。' + (notes.length ? notes.join('；') + '。' : '') :
      '面積和他項都和線上的第二類相同，不更換。這份留在你的電腦，只記錄內容。' };
}

/** PDF 讀到的一筆，換成存檔和比對用的樣子。 */
function toItem(x) {
  var no = (x.kind === '建物' ? '建號 ' : '') + x.no, key = x.section + '|' + no, a = DB.assetByKey[key];
  var rights = (x.rights || []).map(function (r) { return { order: r.order, holder: r.holder, type: r.type, amount: r.amount === null ? '' : r.amount, date: r.date, receipt: r.receipt }; });
  return { key: key, title: x.section + ' ' + no, section: x.section, no: no, asset: a, x: x, area: x.area === null || x.area === undefined ? '' : x.area, rights: rights };
}
function checkText(doc, it) {
  if (!doc.group) return doc.auto ? '地籍圖' : '地籍圖，手動輸入地號';
  if (it.area === '') return '掃描檔，手動輸入地號';
  var out = [!it.asset ? '不在 Access' : it.asset.area !== '' && Math.abs(it.asset.area - it.area) > 0.005 ? '面積不同：Access ' + it.asset.area : '面積相符'];
  if (doc.partial) out.push('個人謄本');
  else if (!it.x.sumOk) out.push(it.x.joint ? '有公同共有' : '持分加總 ' + it.x.sumText);
  return out.join('；');
}
function payload(doc, plan, base64) {
  return { type: doc.type, first: doc.group === 1, code: doc.code, date: doc.date, cloud: plan.cloud, base64: plan.cloud ? base64 : '', marks: plan.marks.map(function (m) { return [m[0], m[1]]; }),
    items: doc.items.map(function (it) {
      var x = it.x;
      return { row: [it.asset ? it.asset.id : '', it.section, it.no, it.area, x.priceYm || '', x.price === null || x.price === undefined ? '' : x.price, x.limited ? '有' : '', checkText(doc, it)],
        owners: (x.owners || []).map(function (o) { return [o.order, o.name, o.num, o.den, o.date, o.reason]; }),
        rights: it.rights.map(function (r) { return [r.order, r.holder, r.type, r.amount, r.date, r.receipt]; }) };
    }) };
}
/** 掃描檔沒有文字，先用檔名猜地號，人再核對。猜不到完整的地段和地號就留白。 */
function guessNumbers(name) {
  var m = /(?:^|--?-?|_)([^\d\s_(（-]{1,8}段)(\d[\d,\-]*)(?=[(（_\s]|$)/.exec(String(name).normalize('NFKC').replace(/\.pdf$/i, '').replace(/^\d{4}-\d{2}-\d{2}-*/, ''));
  if (!m) return '';
  var list = readNumbers(m[1] + m[2]);
  return list.length && !list.bad ? m[1] + m[2] : '';
}
/** 「秀山段81,81-1、81-9」拆成一筆一筆。 */
function readNumbers(text) {
  var section = '', out = [];
  String(text).normalize('NFKC').replace(/地號/g, '').replace(/之(?=\d)/g, '-').split(/[\s,、;]+/).forEach(function (w) {
    var m = /^(.*段)?(建號)?(\d+(?:-\d+)?)$/.exec(w);
    if (!m) { if (/段$/.test(w)) section = w; else if (w) out.bad = w; return; }
    if (m[1]) section = m[1];
    if (section) out.push({ section: section, no: PDF.shortNo(m[3]), kind: m[2] ? '建物' : '土地' }); else out.bad = w;
  });
  return out;
}
function readMap(text) {
  var m = /土地坐落:(\S+?段(?:\S+?小段)?)([\d,\-\s]+)地號/.exec(text);
  if (!m) return null;
  var section = m[1].replace(/^(?:\S{2}[縣市])?(?:\S{1,3}?[區鄉鎮市])?/, '');
  return { date: PDF.rocDate(text), code: (/謄本種類碼:([^,\n]+)/.exec(text) || [])[1] || '', list: m[2].replace(/\s/g, '').split(',').filter(Boolean).map(function (n) { return { section: section, no: PDF.shortNo(n), kind: '土地' }; }) };
}

function shareSet(list) { return list.map(function (s) { var g = gcd(Number(s.num), Number(s.den)) || 1; return s.num / g + '/' + s.den / g; }).sort().join('、'); }
function shareList(list) {
  var shown = list.slice(0, 8).map(function (s) { return el('div', { text: (s.name || '姓名讀不到') + ' ' + s.num + '/' + s.den }); });
  if (list.length > 8) shown.push(el('div', { class: 'small', text: '另外 ' + (list.length - 8) + ' 人' }));
  return shown;
}
function rightList(list) { return list.length ? list.map(function (r) { return el('div', { text: r.holder + ' ' + r.type + (r.amount === '' ? '' : ' ' + price(r.amount) + ' 元') }); }) : '沒有'; }
function bad(text) { return el('span', { class: 'tag red', text: text }); }

function itemTable(doc, it) {
  var a = it.asset, x = it.x, rows = [];
  if (it.area === '') return '';
  rows.push(['面積 ㎡', m2(it.area), a ? m2(a.area) : '不在 Access', !a ? '' : Math.abs(a.area - it.area) > 0.005 ? bad('不同') : '相符']);
  if (x.owners.length) {
    var holds = a ? a.holds.map(function (h) { return { name: ownerName(h), num: h.num, den: h.den }; }) : [];
    var other = doc.partial ? '個人謄本，只有一人' : !holds.length ? '' : shareSet(x.owners) === shareSet(holds) ? '相符' : bad('不同，請確認');
    rows.push(['持分', shareList(x.owners), shareList(holds), other]);
    if (!doc.partial) rows.push(['持分加總', x.sumText, '', x.sumOk ? '檢查通過' : x.joint ? '有公同共有，請看謄本' : bad('不等於 1，讀取可能有誤')]);
  }
  if (x.price !== null) {
    var p = a && a.prices[0];
    rows.push(['公告現值／㎡', price(x.price) + '（' + x.priceYm + '）', p ? price(p.unit) + '（' + (p.ym || p.source + ' ' + roc(p.date)) + '）' : '', !p ? '' : p.unit === x.price ? '相符' : '存檔後改用謄本']);
  }
  if (!doc.partial) {
    var last = (DB.byKey[it.key] || []).filter(function (t) { return t.file.group && t.area !== '' && t.file.type.indexOf('個人') < 0 && t.file.state !== '已移除'; }).sort(function (p1, p2) { return p1.file.date < p2.file.date ? 1 : -1; })[0];
    rows.push(['抵押等他項', rightList(it.rights), last ? [rightList(last.rights), el('div', { class: 'small', text: '謄本 ' + roc(last.file.date) })] : '沒有謄本', last ? (sameRights(it.rights, last.rights) ? '相符' : bad('有變動')) : '']);
  }
  if (x.limited) rows.push(['限制登記', '有', '', bad('查封、假扣押、假處分或預告登記，請看謄本')]);
  // 不同的項目寫在標題列，收合時也看得到
  var diff = rows.filter(function (r) { return typeof r[3] === 'object'; }).map(function (r) { return r[0]; });
  return fold(it.title, diff.length ? bad(diff.join('、') + '要確認') : '沒有要確認的', function () { return table(['項目', '謄本上', '目前資料', '結果'], rows); }, { free: true, open: doc.items.length === 1 });
}

function showUpload() {
  var pick = el('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, class: 'drop', 'aria-label': '選擇謄本 PDF' });
  var jobs = el('div', {}), old = el('section', { style: 'margin-top:36px' });
  main.append(el('h1', { text: '上傳謄本' }), pick, el('p', { class: 'small', text: '可以一次選或拖進多個 PDF，每個 10 MB 以內。先核對內容，按確認才會存檔。' }), jobs, old);
  drawOld();
  pick.addEventListener('change', async function () {
    var files = [].slice.call(pick.files); pick.value = '';
    for (var i = 0; i < files.length; i++) await addJob(files[i]);
  });

  async function addJob(file) {
    var box = el('section', { class: 'job' }, el('h2', { text: file.name })), body = el('div', {}, el('p', { role: 'status', text: '讀取中…' }));
    box.append(body); jobs.append(box);
    try {
      if (file.size > MAX_BYTES) throw new Error('檔案超過 10 MB。');
      var text = await PDF.text(await loadPdf(), new Uint8Array(await file.arrayBuffer())), base64 = await toBase64(file);
      var items = PDF.parse(text), map = /地籍圖謄本/.test(text) ? readMap(text) : null;
      if (items.length && items.every(function (x) { return x.no && x.date; })) {
        var one = items[0], partial = items.some(function (x) { return x.partial; });
        review(body, file, base64, { type: '第' + one.cls + '類謄本' + (partial ? '（個人）' : ''), partial: partial, code: one.code, date: items.map(function (x) { return x.date; }).sort().pop(), auto: true, items: items.map(toItem) });
      } else manual(body, file, base64, map, items.length ? '這份謄本有地號讀不出來。' : /權狀/.test(text + file.name) ? '看起來是權狀。權狀不放進系統，留在電腦就好。' : text.trim() ? '認不出登記謄本，請自己選類型和地號。' : '這份沒有文字，是掃描檔，請自己選類型和地號。');
    } catch (e) { body.textContent = ''; body.append(el('p', { class: 'warn', text: '讀取失敗：' + reason(e) })); }
  }

  /* 掃描檔和地籍圖：類型、日期、地號由人輸入。 */
  function manual(body, file, base64, map, why) {
    var named = /(\d{4})-(\d{2})-(\d{2})/.exec(file.name);
    var type = el('select', {}, [['2', '掃描的第二類謄本'], ['1', '掃描的第一類謄本'], ['0', '地籍圖']].map(function (o) { return el('option', { value: o[0], selected: o[0] === (map || /地籍圖/.test(file.name) ? '0' : /一類/.test(file.name) ? '1' : '2'), text: o[1] }); }));
    var date = el('input', { type: 'date' }), nos = el('input', { type: 'text', placeholder: '例如：秀山段81,81-1' }), next = el('button', { type: 'button', class: 'go', text: '下一步' }), msg = el('p', { role: 'status' });
    date.value = map && map.date || (named ? named[0] : '');
    nos.value = map ? map.list.map(function (n, i) { return (i ? '' : n.section) + n.no; }).join(',') : guessNumbers(file.name);
    var guessed = !map && nos.value;
    next.addEventListener('click', function () {
      var list = readNumbers(nos.value);
      msg.className = 'warn';
      if (!date.value) { msg.textContent = '請填列印日期。'; return; }
      if (list.bad || !list.length) { msg.textContent = list.bad ? '看不懂「' + list.bad + '」，請寫成「秀山段81,81-1」。' : '請填地號。'; return; }
      var group = Number(type.value);
      review(body, file, base64, { type: group ? '掃描謄本' : '地籍圖', first: group === 1, auto: !group && !!map, code: !group && map ? map.code : '', date: date.value, items: list.map(function (n) { return toItem({ section: n.section, no: n.no, kind: n.kind, cls: group === 1 ? '一' : '', date: date.value }); }) });
    });
    body.textContent = '';
    body.append(el('p', { text: map ? '地籍圖，請確認日期和地號。' : why + (guessed ? '地號先照檔名填，請對照內容。' : '') }), el('div', { class: 'form' }, el('label', {}, '類型', type), el('label', {}, '列印日期', date), el('label', { class: 'grow' }, '地號', nos)), next, msg);
  }

  function review(body, file, base64, doc) {
    doc.group = doc.first ? 1 : docGroup(doc.type, '');
    var plan = decide(doc), missing = doc.items.filter(function (x) { return !x.asset; });
    body.textContent = '';
    body.append(el('p', { text: (doc.first ? '掃描的第一類謄本' : doc.type) + '，列印 ' + roc(doc.date) + '，' + doc.items.length + ' 筆：' + doc.items.map(function (x) { return x.title; }).join('、') }));
    if (plan.stop) { body.append(el('p', { class: 'warn', text: plan.stop })); return; }
    if (missing.length) body.append(el('p', { class: 'warn', text: '不在 Access：' + missing.map(function (x) { return x.title; }).join('、') + '。會存檔，但查詢畫面查不到。' }));
    var details = doc.items.map(function (it) { return itemTable(doc, it); }).filter(Boolean);
    if (details.length) body.append(el('div', { style: 'margin:16px 0' }, details));
    body.append(el('p', {}, el('b', { text: plan.cloud ? '放雲端。' : '不放雲端。' }), plan.why));
    plan.marks.forEach(function (m) { body.append(el('p', { text: '「' + m[2] + '」會改標示：' + (m[1] === '雲端' ? '已核對，沒有變動' : m[1].replace('雲端，', '')) })); });

    var count = {}, best = '';
    doc.items.forEach(function (x) { (x.asset ? x.asset.projects : []).forEach(function (p) { count[p.id] = (count[p.id] || 0) + 1; }); });
    // 地號不在 Access 時，同地段只屬於一個專案就用那個專案
    if (!Object.keys(count).length) {
      var near = {};
      DB.assets.forEach(function (a) { if (doc.items.some(function (x) { return x.section === a.section; })) a.projects.forEach(function (p) { near[p.id] = 1; }); });
      if (Object.keys(near).length === 1) count = near;
    }
    DB.projects.forEach(function (p) { if (count[p.id] && (best === '' || count[p.id] > count[best])) best = p.id; });
    var name = el('input', { type: 'text' }), project = el('select', {}, [el('option', { value: '', text: '請選專案' })].concat(DB.projects.map(function (p) { return el('option', { value: p.id, selected: p.id === best, text: p.title }); })));
    name.value = PDF.name(doc.items.map(function (x) { return x.x; }).map(function (x) { return { date: doc.date, section: x.section, kind: x.kind, no: x.no, cls: doc.group === 1 ? '一' : '' }; }));
    if (!doc.group) name.value = name.value.replace(/\.pdf$/, ' 地籍圖.pdf');
    var save = el('button', { type: 'button', class: 'go', text: plan.cloud ? '確認並歸檔' : '確認，只記錄內容' }), skip = link('不存這份', function () { if (!busy) body.parentNode.remove(); }), msg = el('p', { role: 'status' });
    body.append(el('div', { class: 'form' }, el('label', { class: 'grow' }, '檔名', name), el('label', {}, '專案', project)), el('div', { class: 'actions' }, save, skip), msg);
    save.addEventListener('click', async function () {
      if (busy) return;
      msg.className = 'warn';
      if (!project.value) { msg.textContent = '請選專案。'; return; }
      // 同一批前面剛存過的檔案可能改變結果，按下時再判斷一次
      var now = decide(doc);
      if (now.stop || now.cloud !== plan.cloud) { review(body, file, base64, doc); return; }
      busy = true; save.disabled = name.disabled = project.disabled = true; msg.className = ''; msg.textContent = '存檔中，請不要關掉網頁…';
      try {
        var input = payload(doc, now, base64); input.name = name.value; input.project = Number(project.value);
        var r = await server('saveDoc', input);
        body.textContent = '';
        body.append(el('p', { class: 'good', role: 'status' }, now.cloud ? '已歸檔：' : '內容已記錄：', r.url ? el('a', { href: r.url, target: '_blank', rel: 'noopener', text: r.name }) : r.name));
        try { DB = build(await server('getData')); drawOld(); }
        catch (e) { body.append(el('p', { class: 'warn', text: '檔案已經存好，但重新讀取資料失敗，請重新整理網頁。' })); }
      } catch (e) { msg.className = 'warn'; msg.textContent = '沒有存成功：' + reason(e); save.disabled = name.disabled = project.disabled = false; }
      busy = false;
    });
  }

  function drawOld() {
    var rows = outdated();
    old.textContent = '';
    if (!rows.length) return;
    old.append(fold('可移除的舊檔', rows.length + ' 份', function () { return [el('p', { class: 'small', text: '裡面每一筆地號，雲端都有更新的謄本。先下載到電腦，再按移除，檔案會進雲端垃圾桶，30 天內可以救回。讀到的資料會留著。' }),
      list('old', ['檔名', '專案', '上傳人', ''], rows, function (f) {
        var msg = el('span', { class: 'small', role: 'status' });
        var remove = link('移除', async function () {
          if (busy) return;
          busy = true; remove.disabled = true; msg.textContent = '處理中…';
          try { await server('removeDoc', f.id); DB = build(await server('getData')); drawOld(); }
          catch (e) { msg.textContent = reason(e); remove.disabled = false; }
          busy = false;
        });
        return [driveLink(f), DB.project[f.project] ? DB.project[f.project].title : '', f.by, [DB.can.owner ? el('a', { href: gUrl('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(f.file)), target: '_blank', rel: 'noopener', text: '下載' }) : '', ' ', remove, ' ', msg]];
      })]; }));
  }
}


/* ---------- 更新資料 ---------- */
/* 財產.accdb 在瀏覽器裡讀，只送出需要的欄位；證號、統編和電話不會離開電腦。 */
function fromAccess(db) {
  function rows(name) { return db.getTable(name).getData(); }
  function map(name, key, val) { var m = {}; rows(name).forEach(function (r) { m[r[key]] = val ? r[val] : r; }); return m; }
  function day(d) { return d instanceof Date ? d.toISOString().slice(0, 10) : ''; }
  function num(v) { return v === null || v === undefined || v === '' ? '' : Number(v); }
  var kind = map('資產類別', '資產別ID', '資產別'), plan = map('策略定位表', '策略定位ID', '名稱'), deal = map('取得合約', '合約ID'), cost = map('費用類別表', '費用類別ID', '名稱');
  var T = {
    '專案': rows('專案主表').map(function (r) { return [r['專案ID'], r['專案名稱'], r['專案狀態'], plan[r['策略定位ID']], r['備註'], '', num(r['每坪開價']), '']; }),
    '資產': rows('資產').map(function (r) { return [r['資產ID'], kind[r['資產別ID']], r['縣市'], r['鄉鎮市區'], r['地段'], r['地號'], '', r['座落地址'], num(r['總面積']), r['使用分區'], r['使用地類別'], r['現況狀態'], r['備註']]; }),
    '持有明細': rows('合約土地').map(function (r) { var c = deal[r['合約ID']] || {}; return [r['明細ID'], r['土地ID'], c['專案ID'], c['合約編號'], r['所有人ID'], num(r['分子']), num(r['分母']), num(r['取得面積'])]; }),
    '所有人': rows('所有人').map(function (r) { return [r['所有人ID'], r['姓名'], r['遮罩姓名']]; }),
    '地價紀錄': rows('地價紀錄').map(function (r) { return [r['紀錄ID'], r['資產ID'], r['資料來源'], day(r['更新日期']), r['公告現值年月'], num(r['公告現值單價']), num(r['公告現值總額']), r['申報地價年月'], num(r['申報地價單價']), r['謄本種類碼'], r['備註'], '']; }),
    '借款': rows('聯徵借款').map(function (r) { return [r['聯徵ID'], r['所有人ID'], r['機構'], r['資料月份'], num(r['訂約金額']), num(r['借款餘額']), num(r['逾期金額']), r['科目'], r['資金用途'], r['設定ID'], r['備註'], num(r['利率']), r['利率來源']]; }),
    '還款明細': rows('還款明細').map(function (r) { return [r['還款ID'], r['聯徵ID'], r['期別'], day(r['還款日']), num(r['應繳']), num(r['本金']), num(r['利息']), num(r['餘額']), r['來源']]; }),
    '抵押設定': rows('抵押設定').map(function (r) { return [r['設定ID'], r['銀行'], r['權利種類'], num(r['設定金額']), r['收件字號'], r['證明書字號'], day(r['設定日期']), day(r['確定期日']), day(r['塗銷日期']), r['備註'], r['塗銷原因']]; }),
    '擔保物': rows('貸款擔保物').map(function (r) { return [r['擔保ID'], r['資產ID'], day(r['解除日期']), r['設定ID'], r['順位手填']]; }),
    '取得合約': rows('取得合約').map(function (r) { return [r['合約ID'], r['專案ID'], r['合約編號'], r['賣方姓名'], day(r['簽約日期']), day(r['過戶日期']), num(r['合約總價']), num(r['代書費']), num(r['仲介費']), num(r['契稅']), num(r['土地增值稅']), num(r['土地價格']), num(r['房屋價格']), r['備註']]; }),
    '費用': rows('費用主表').map(function (r) { return [r['費用ID'], r['專案ID'], r['廠商名稱'], num(r['合約金額']), day(r['簽約日期']), day(r['完成日期']), r['備註'], cost[r['費用類別ID']], r['指定所有人ID']]; })
  };
  Object.keys(T).forEach(function (n) { T[n] = T[n].map(function (r) { return r.map(function (v) { return v === null || v === undefined ? '' : v; }); }); });
  return T;
}
var reader = null;
function loadReader() {
  if (!reader) {
    reader = HOST.readerUrl().then(function (url) {
      return new Promise(function (ok, fail) {
        document.head.appendChild(el('script', { src: url, on: { load: function () { ok(window.readAccess); }, error: function () { fail(new Error('讀檔程式載入失敗，請重新整理。')); } } }));
      });
    });
    reader.catch(function () { reader = null; });
  }
  return reader;
}
function showUpdate() {
  var pick = el('input', { type: 'file', accept: '.accdb', 'aria-label': '選擇財產.accdb' }), out = el('div', { style: 'margin-top:20px' }), auto = el('p', { role: 'status', text: '正在找雲端的 Access 副本…' }), turn = 0;
  main.append(el('h1', { text: '更新資料' }), el('p', { text: '先看差異，按確認才會更新。Access 檔不會被修改。' }), auto, el('p', {}, el('label', {}, '自己選檔：', pick)), out,
    el('p', { class: 'small', style: 'margin-top:28px' }, DB.updated.replace(/試算表欄是公式.*$/, '')));
  function say(text, cls) { out.textContent = ''; out.append(el('p', { class: cls || null, role: 'status', text: text })); }
  function stamp(ms) { var d = new Date(ms), two = function (n) { return ('0' + n).slice(-2); }; return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); }
  async function compare(name, time, load) {
    var mine = ++turn;
    say('讀取和比對中…');
    try {
      var read = await loadReader(), tables;
      try { tables = fromAccess(read(await load())); }
      catch (e) { throw new Error('讀不出這個檔案，請確認選的是財產.accdb。如果 Access 正開著，請先關掉再選。（' + reason(e) + '）'); }
      var input = { tables: tables, fileName: name, fileTime: time }, plan = await server('previewImport', input);
      if (mine === turn) showPlan(input, plan);
    } catch (e) { if (mine === turn) say(reason(e), 'warn'); }
  }
  pick.addEventListener('change', function () {
    var f = pick.files[0];
    if (!f) { turn++; out.textContent = ''; return; }
    compare(f.name, stamp(f.lastModified), function () { return f.arrayBuffer(); });
  });
  server('getAccessCopy').then(function (c) {
    if (!c) { auto.textContent = '雲端沒有 Access 副本，請選電腦裡的財產.accdb。'; return; }
    auto.textContent = '找到雲端副本：' + c.name + '，' + c.time + ' 存檔。';
    if (turn) return;   // 已經自己選檔了
    return compare(c.name, c.time, function () { return Uint8Array.from(atob(c.base64), function (x) { return x.charCodeAt(0); }).buffer; });
  }).catch(function (e) { auto.textContent = '讀不到雲端副本（' + reason(e) + '），請選電腦裡的財產.accdb。'; });
  function showPlan(input, plan) {
    var c = plan.changes, n = c.added.length + c.changed.length + c.deleted.length;
    out.textContent = '';
    if (!n) out.append(el('p', { class: 'good', role: 'status', text: '和試算表完全相同，沒有要更新的資料。' }));
    else out.append(el('p', { role: 'status', text: '新增 ' + c.added.length + ' 筆、修改 ' + c.changed.length + ' 格、Access 已刪除 ' + c.deleted.length + ' 筆。' }));
    var next = {}; Object.keys(input.tables).forEach(function (t) { next[t] = {}; input.tables[t].forEach(function (r) { next[t][r[0]] = r; }); });
    var old = { '專案': DB.project, '資產': DB.asset, '所有人': DB.owner };
    function asset(id) { var r = next['資產'][id]; if (r) return (r[4] + ' ' + r[5]).trim() || r[7]; return DB.asset[id] ? DB.asset[id].title : '資產ID ' + id; }
    function name(t, id) {
      var r = next[t][id];
      if (t === '資產') return asset(id);
      if (t === '專案' || t === '所有人') return r ? r[1] : old[t][id] ? old[t][id].name : 'ID ' + id;
      if (r && t === '借款') return r[2] + '（ID ' + id + '）';
      if (r && t === '還款明細') { var l = next['借款'][r[1]]; return (l ? l[2] : '借款 ' + r[1]) + ' 第 ' + r[2] + ' 期'; }
      if (r && t === '抵押設定') return r[1] + '（ID ' + id + '）';
      if (r && (t === '取得合約' || t === '費用')) return r[2] + '（ID ' + id + '）';
      return r ? asset(r[1]) + '（ID ' + id + '）' : 'ID ' + id;
    }
    function part(title, heads, items, row) { if (items.length) out.append(fold(title, items.length + (title === '修改' ? ' 格' : ' 筆'), function () { return list(title, heads, items, row, 10); }, { free: true })); }
    seen().shown = {};
    part('修改', ['標的', '資料表', '欄位', '試算表現在', 'Access'], c.changed, function (x) { return [name(x[0], x[1]), x[0], x[2], String(x[3]) || '空白', String(x[4]) || '空白']; });
    part('新增', ['標的', '資料表'], c.added, function (x) { return [name(x[0], x[1]), x[0]]; });
    part('Access 已刪除', ['標的', '資料表'], c.deleted, function (x) { return [name(x[0], x[1]), x[0]]; });
    var remove = el('input', { type: 'checkbox' });
    if (c.deleted.length) out.append(el('p', {}, el('label', {}, remove, ' 同時從試算表移除這 ' + c.deleted.length + ' 筆（不勾就先保留）')));
    var btn = el('button', { type: 'button', class: 'go', style: 'margin-top:16px', text: n ? '確認更新' : '重做核對表' }), msg = el('p', { role: 'status' });
    btn.addEventListener('click', async function () {
      if (busy) return;
      busy = true; btn.disabled = pick.disabled = remove.disabled = true; msg.className = ''; msg.textContent = '更新中，請不要關掉網頁…';
      try {
        var r = await server('applyImport', input, plan.token, remove.checked);
        DB = build(await server('getData'));
        say('更新完成：' + r.note + '。更新後比對 ' + r.cells.toLocaleString('en-US') + ' 格，' + (r.diff ? '有 ' + r.diff + ' 格不同，請看核對表。' : '和 Access 完全相同。'), r.diff ? 'warn' : 'good');
        pick.value = '';
      } catch (e) { msg.className = 'warn'; msg.textContent = '沒有更新成功：' + reason(e); btn.disabled = remove.disabled = false; }
      busy = false; pick.disabled = false;
    });
    out.append(btn, msg);
  }
}

/* ---------- 切換畫面 ---------- */
var VIEWS = { search: showSearch, projects: showProjects, upload: showUpload, project: function () { showProject(view.id); }, asset: function () { showAsset(view.id); }, finance: showFinance, shares: showShares, todos: showTodos, building: showBuilding, guests: showGuests, notebook: showNotebook, learn: showLearn, loan: function () { showLoan(view.id); }, print: function () { showPrint(view.id); }, update: showUpdate, access: showAccessIdle };
function draw() {
  if (!allowed(view.name)) view = { name: 'search' };
  main.textContent = '';
  VIEWS[view.name]();
  var tab = { asset: 'search', project: 'projects', print: 'projects', loan: 'finance' }[view.name] || view.name;
  document.querySelectorAll('[data-go]').forEach(function (b) { if (b.dataset.go === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  window.scrollTo(0, view.scroll || 0);
  mark('看' + (main.querySelector('h1') || {}).textContent);
}
function mark(name) { if (HOST.step) HOST.step(name); }
function go(next) {
  if (!DB || busy) return;
  view.scroll = window.scrollY;
  HOST.go(view, next);
  view = next; draw();
}
document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { if (busy) return; SEEN = {}; go({ name: b.dataset.go }); }); });
HOST.onBack(function (state) { if (!DB || busy) return; view = state && VIEWS[state.name] ? state : { name: 'search' }; draw(); });

server('getData').then(function (data) {
  document.getElementById('who').textContent = '登入者：' + data.name;
  HOST.ready();
  DB = build(data); setTimeout(startBook, 0);
  document.querySelectorAll('[data-go]').forEach(function (b) { b.hidden = !allowed(b.dataset.go); });
  if (FIN && !DB.can.fin) { main.textContent = ''; main.append(el('p', { class: 'warn', text: '這個帳號沒有開放這裡的資料。' })); return; }
  draw(); if (allowed('guests')) loadGuests(); mark('資料讀完'); resumeShots(); startIdle(); if (FIN) { ; if (HOST.hello) HOST.hello(main); }
}).catch(function (e) {
  main.textContent = ''; main.append(el('p', { class: 'warn', text: '資料讀取失敗：' + reason(e) }), el('button', { type: 'button', class: 'go', text: '再試一次', on: { click: function () { location.reload(); } } }));
});
})();
