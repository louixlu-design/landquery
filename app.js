(function () {
'use strict';
if (window.top !== window.self) return;
var main = document.getElementById('main');
var DB = null, view = { name: 'search' }, query = { q: '', owner: '', kind: '', state: '' }, busy = false;
var PING = 0.3025;

/* GitHub 版：先用 Google 登入拿到身分憑證，每次呼叫後端都帶上。憑證只放在記憶體，關掉網頁就沒了。 */
var HOST = (function () {
  var CFG = window.APP_CONFIG, token = '', claims = {}, waiting = null, started = false;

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
  /* 登入畫面蓋在上面，不清掉後面的內容；憑證一小時到期時，正在核對的謄本不會不見。 */
  function signIn(note) {
    if (waiting) return waiting;
    waiting = gsi().then(function (id) {
      return new Promise(function (ok) {
        var spot = el('div', { class: 'gbtn' });
        var box = el('div', { class: 'gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': '登入' }, el('div', {}, el('h1', { text: '財產查詢' }), el('p', { text: note || '請用名單上的 Google 帳號登入。' }), spot));
        document.body.append(box);
        function done(r) {
          token = r.credential; claims = read(token);
          box.remove(); waiting = null; ok();
        }
        HOST.done = done;
        if (!started) { started = true; id.initialize({ client_id: CFG.clientId, callback: function (r) { HOST.done(r); }, auto_select: true, cancel_on_tap_outside: false }); }
        id.renderButton(spot, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', locale: 'zh_TW' });
        id.prompt();
      });
    });
    waiting.catch(function () { waiting = null; });
    return waiting;
  }
  async function send(fn, args) {
    var res;
    try {
      // 不帶 cookie：同時登入幾個 Google 帳號都不影響
      res = await fetch(CFG.api, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: token, fn: fn, args: args }) });
    } catch (e) { throw new Error('連不上資料，請檢查網路再試一次。'); }
    var text = await res.text(), out;
    try { out = JSON.parse(text); } catch (e) { throw new Error('資料伺服器沒有正常回應，請稍後再試。'); }
    return out;
  }
  async function call(fn, args) {
    if (!valid()) await signIn(token ? '登入時間到了，請再登入一次。剛才的內容還在。' : '');
    var out = await send(fn, args);
    if (out.login) { token = ''; await signIn('登入已失效，請再登入一次。'); out = await send(fn, args); }
    if (out.denied) { var who = claims.email; google.accounts.id.disableAutoSelect(); token = ''; await signIn(who + ' 不能使用本系統，請換名單上的帳號。'); return call(fn, args); }
    if (out.error) throw new Error(out.error);
    return out.value;
  }
  return {
    call: call,
    go: function (now, next) { history.replaceState(now, ''); history.pushState(next, ''); },
    onBack: function (fn) { window.addEventListener('popstate', function (e) { fn(e.state); }); },
    readerUrl: function () { return Promise.resolve('access-reader.js'); },
    sheet: function (db) { return db.sheet; },
    email: function () { return claims.email || ''; },
    ready: function () {
      var who = document.getElementById('who');
      who.append(' ', link('登出', function () { google.accounts.id.disableAutoSelect(); location.reload(); }));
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
  '專案': ['id', 'name', 'state', 'strategy', 'note', 'folder'],
  '資產': ['id', 'kind', 'city', 'town', 'section', 'no', 'bno', 'address', 'area', 'zone', 'use', 'status', 'note'],
  '持有明細': ['id', 'asset', 'project', 'contract', 'owner', 'num', 'den', 'held'],
  '所有人': ['id', 'name', 'mask'],
  '地價紀錄': ['id', 'asset', 'source', 'date', 'ym', 'unit', 'total', 'ym2', 'unit2', 'code', 'note', 'doc'],
  '謄本檔案': ['id', 'type', 'code', 'date', 'name', 'file', 'project', 'by', 'at', 'state'],
  '謄本標的': ['id', 'doc', 'asset', 'section', 'no', 'area', 'ym', 'unit', 'limited', 'check'],
  '謄本抵押': ['target', 'order', 'holder', 'type', 'amount', 'date', 'receipt']
};
function build(data) {
  var T = {}, db = { edit: data.edit !== false, updated: data.updated, sheet: data.sheet || '', byKey: {}, assetByKey: {} };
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
    p.oldest = p.lands.map(function (a) { return a.date; }).filter(Boolean).sort()[0] || '';
  });
  db.assets.sort(byPlace);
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
  main.append(el('h1', { text: '查物件、地號、面積' }),
    el('div', { class: 'filters' }, field('地段、地號、專案、門牌都可以打', box),
      field('所有人', select('owner', [['', '全部']].concat(DB.owners.map(function (o) { return [String(o.id), o.name]; })))),
      field('類別', select('kind', [['', '全部'], ['land', '土地'], ['房屋', '房屋'], ['車輛', '車輛']])),
      field('謄本狀態', select('state', [['', '全部'], ['y1', '1 年內'], ['y3', '1 到 3 年'], ['old', '超過 3 年'], ['none', '沒有謄本']]))), out);
  function results() {
    var rows = find(), land = total(rows, true), house = total(rows, false);
    out.textContent = '';
    out.append(el('div', { class: 'stats', role: 'status' }, stat('符合筆數', rows.length + ' 筆'),
      land ? stat('持有土地', m2(land) + ' ㎡') : '', land ? stat('土地坪數', ping(land) + ' 坪') : '', house ? stat('持有房屋', m2(house) + ' ㎡，' + ping(house) + ' 坪') : ''));
    if (!rows.length) { out.append(el('p', { text: '找不到。試試只打地段或地號，或把篩選改成「全部」。' })); return; }
    var foot = [];
    if (land) foot.push(['土地合計', '', '', '', '', m2(land), ping(land), '', '']);
    if (house) foot.push(['房屋合計', '', '', '', '', m2(house), ping(house), '', '']);
    var wide = table(['地號', '地段', '專案', '>總面積 ㎡', '>持分', '>持有 ㎡', '>持有坪', '>公告現值／㎡', '謄本日期'], rows.map(function (r) {
      var a = r.a;
      return [link(a.no || a.address, function () { go({ name: 'asset', id: a.id }); }), a.section || a.kind, a.projects.map(function (p) { return p.title; }).join('、'),
        m2(a.area), r.share, m2(r.held), ping(r.held), priceCell(a), a.kind === '車輛' ? '' : docTag(a.date)];
    }), foot);
    wide.classList.add('wide');
    out.append(wide, el('div', { class: 'cards' }, rows.map(function (r) {
      var a = r.a;
      return el('button', { type: 'button', class: 'card', on: { click: function () { go({ name: 'asset', id: a.id }); } } },
        el('div', {}, el('b', { text: a.title }), a.kind === '車輛' ? '' : docTag(a.date)),
        el('span', { text: r.held === '' ? '沒有持有資料' : '持有 ' + m2(r.held) + ' ㎡，' + ping(r.held) + ' 坪' }), el('br'),
        el('span', { class: 'small', text: '總面積 ' + m2(a.area) + ' ㎡，持分 ' + r.share }));
    })), el('p', { class: 'small', text: '點地號看持有人、地價紀錄和謄本檔案。公告現值下面是來源和日期。坪數＝㎡ × 0.3025。' }));
  }
  results();
}

/* ---------- 地號明細 ---------- */
function fileLink(f) {
  if (!f.cloud) return f.name + '（沒有放雲端，在電腦）';
  var a = driveLink(f), mark = f.state.replace(/^雲端，?/, '');
  return mark ? [a, el('br'), el('span', { class: 'tag red', text: mark })] : a;
}
/* 網址帶上登入的帳號，同時登入多個帳號時才不會用錯。 */
function gUrl(url) { return HOST.email() ? url + (url.indexOf('?') < 0 ? '?' : '&') + 'authuser=' + encodeURIComponent(HOST.email()) : url; }
function driveLink(f) { return !DB.edit ? link(f.name, function () { openPdf(f, this); }) : el('a', { href: gUrl('https://drive.google.com/file/d/' + encodeURIComponent(f.file) + '/view'), target: '_blank', rel: 'noopener', text: f.name }); }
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
  main.append(el('div', { class: 'cols' },
    el('section', {}, el('h2', { text: '持有人' }), a.holds.length ? table(['所有人', '>持分', '>㎡', '>坪'], a.holds.map(function (h) { return [ownerName(h), h.num + '/' + h.den, m2(h.held), ping(h.held)]; }),
      [['合計', addShares(a.holds), m2(held), ping(held)]]) : el('p', { text: 'Access 沒有持有資料。' })),
    el('section', {}, el('h2', { text: '地價紀錄' }), a.prices.length ? table(['公告年月', '>公告現值／㎡', '來源'], a.prices.map(function (x) { return [x.ym || '沒有記錄', price(x.unit), x.source + ' ' + roc(x.date)]; })) : el('p', { text: '沒有紀錄。' }),
      a.prices.some(function (x) { return x.source === '財產清單'; }) && a.holds.some(function (h) { return h.num !== h.den; }) ? el('p', { class: 'small', text: '財產清單的單價只算一個人的持分，會比實際低。' }) : ''),
    a.kind === '車輛' ? '' : el('section', {}, el('h2', { text: '謄本上的抵押' + (t ? '（' + roc(t.file.date) + '）' : '') }), rights),
    el('section', {}, el('h2', { text: '檔案' }), files.length ? table(['檔名', '類型'], files.map(function (x) { return [fileLink(x.file), x.file.type]; })) : el('p', { text: '雲端沒有檔案。' }),
      files.some(function (x) { return /一類/.test(x.file.type + x.file.name); }) ? el('p', { class: 'small', text: '第一類謄本有完整姓名和身分證字號，不要給仲介。' }) : '')));
  if (a.note) main.append(el('h2', { text: '備註', style: 'margin-top:28px' }), el('p', { text: a.note }));
}
function ownerName(h) { return DB.owner[h.owner] ? DB.owner[h.owner].name : '不明'; }

/* ---------- 專案 ---------- */
function projectState(p) {
  if (!p.lands.length) return ['', ''];
  if (p.missing.length === p.lands.length) return ['gray', '沒有謄本'];
  if (p.missing.length) return ['purple', '缺 ' + p.missing.length + ' 筆'];
  return AGE[age(p.oldest)];
}
function showProjects() {
  main.append(el('h1', { text: '專案和謄本狀態' }), el('div', { class: 'legend' },
    [['green', '綠', '到齊，1 年內'], ['blue', '藍', '到齊，1 到 3 年'], ['red', '紅', '到齊，超過 3 年'], ['purple', '紫', '只有部分地號'], ['gray', '灰', '沒有謄本']]
      .map(function (x) { return el('span', {}, el('span', { class: 'tag ' + x[0], text: x[1] }), ' ' + x[2]); })),
    table(['專案', '>地號數', '>有謄本', '最舊一份', '狀態'].concat(DB.edit ? ['雲端資料夾'] : []), DB.projects.map(function (p) {
      var s = projectState(p), have = p.lands.length - p.missing.length;
      return [link(p.title, function () { go({ name: 'project', id: p.id }); }), String(p.lands.length), String(have), p.missing.length && have ? '不齊' : roc(p.oldest),
        s[1] ? el('span', { class: 'tag ' + s[0], text: s[1] }) : '沒有土地', p.folder ? el('a', { href: gUrl('https://drive.google.com/drive/folders/' + encodeURIComponent(p.folder)), target: '_blank', rel: 'noopener', text: '開啟' }) : ''].slice(0, DB.edit ? 6 : 5);
    })), el('p', { class: 'small', text: '點專案看缺哪些地號。狀態照雲端資料夾的分色規則計算，只看土地。' }));
}
function showProject(id) {
  var p = DB.project[id];
  if (!p) { go({ name: 'projects' }); return; }
  main.append(link('回專案', function () { go({ name: 'projects' }); }), el('h1', { text: p.title }));
  if (p.missing.length) main.append(el('h2', { text: '缺謄本的地號（' + p.missing.length + ' 筆）' }), el('p', { text: p.missing.map(function (a) { return a.title; }).join('、') }));
  if (p.assets.length) main.append(table(['標的', '>總面積 ㎡', '>本專案持有 ㎡', '>坪', '謄本日期'], p.assets.map(function (a) {
    var held = a.holds.filter(function (h) { return h.project === p.id; }).reduce(function (s, h) { return s + Number(h.held || 0); }, 0);
    return [link(a.title, function () { go({ name: 'asset', id: a.id }); }), m2(a.area), m2(held), ping(held), a.kind === '車輛' ? '' : docTag(a.date)];
  }))); else main.append(el('p', { text: '這個專案在 Access 沒有持有明細。' }));
  var files = DB.docs.filter(function (d) { return d.project === p.id && d.state !== '已移除'; });
  if (files.length) main.append(el('h2', { text: '檔案', style: 'margin-top:28px' }), table(['檔名', '類型'], files.map(function (f) { return [fileLink(f), f.type]; })));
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
  return el('section', {}, el('h3', { text: it.title }), table(['項目', '謄本上', '目前資料', '結果'], rows));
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
    if (details.length) body.append(el('div', { class: 'cols' }, details));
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
    var list = outdated();
    old.textContent = '';
    if (!list.length) return;
    old.append(el('h2', { text: '可移除的舊檔（' + list.length + ' 份）' }), el('p', { class: 'small', text: '裡面每一筆地號，雲端都有更新的謄本。先下載到電腦，再按移除，檔案會進雲端垃圾桶，30 天內可以救回。讀到的資料會留著。' }),
      table(['檔名', '專案', '上傳人', ''], list.map(function (f) {
        var msg = el('span', { class: 'small', role: 'status' });
        var remove = link('移除', async function () {
          if (busy) return;
          busy = true; remove.disabled = true; msg.textContent = '處理中…';
          try { await server('removeDoc', f.id); DB = build(await server('getData')); drawOld(); }
          catch (e) { msg.textContent = reason(e); remove.disabled = false; }
          busy = false;
        });
        return [driveLink(f), DB.project[f.project] ? DB.project[f.project].title : '', f.by, [el('a', { href: gUrl('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(f.file)), target: '_blank', rel: 'noopener', text: '下載' }), ' ', remove, ' ', msg]];
      })));
  }
}


/* ---------- 更新資料 ---------- */
/* 財產.accdb 在瀏覽器裡讀，只送出需要的欄位；證號、合約金額和借款不會離開電腦。 */
function fromAccess(db) {
  function rows(name) { return db.getTable(name).getData(); }
  function map(name, key, val) { var m = {}; rows(name).forEach(function (r) { m[r[key]] = val ? r[val] : r; }); return m; }
  function day(d) { return d instanceof Date ? d.toISOString().slice(0, 10) : ''; }
  function num(v) { return v === null || v === undefined || v === '' ? '' : Number(v); }
  var kind = map('資產類別', '資產別ID', '資產別'), plan = map('策略定位表', '策略定位ID', '名稱'), deal = map('取得合約', '合約ID');
  var T = {
    '專案': rows('專案主表').map(function (r) { return [r['專案ID'], r['專案名稱'], r['專案狀態'], plan[r['策略定位ID']], r['備註'], '']; }),
    '資產': rows('資產').map(function (r) { return [r['資產ID'], kind[r['資產別ID']], r['縣市'], r['鄉鎮市區'], r['地段'], r['地號'], '', r['座落地址'], num(r['總面積']), r['使用分區'], r['使用地類別'], r['現況狀態'], r['備註']]; }),
    '持有明細': rows('合約土地').map(function (r) { var c = deal[r['合約ID']] || {}; return [r['明細ID'], r['土地ID'], c['專案ID'], c['合約編號'], r['所有人ID'], num(r['分子']), num(r['分母']), num(r['取得面積'])]; }),
    '所有人': rows('所有人').map(function (r) { return [r['所有人ID'], r['姓名'], r['遮罩姓名']]; }),
    '地價紀錄': rows('地價紀錄').map(function (r) { return [r['紀錄ID'], r['資產ID'], r['資料來源'], day(r['更新日期']), r['公告現值年月'], num(r['公告現值單價']), num(r['公告現值總額']), r['申報地價年月'], num(r['申報地價單價']), r['謄本種類碼'], r['備註'], '']; })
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
    el('p', { class: 'small', style: 'margin-top:28px' }, DB.updated.replace(/試算表欄是公式.*$/, ''), el('br'), el('a', { href: gUrl('https://docs.google.com/spreadsheets/d/' + encodeURIComponent(HOST.sheet(DB)) + '/edit'), target: '_blank', rel: 'noopener', text: '打開試算表的核對表' })));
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
      return r ? asset(r[1]) + '（ID ' + id + '）' : 'ID ' + id;
    }
    function part(title, heads, rows) { if (rows.length) out.append(el('h2', { text: title, style: 'margin-top:20px' }), table(heads, rows.slice(0, 300)), rows.length > 300 ? el('p', { class: 'small', text: '只列前 300 筆，共 ' + rows.length + ' 筆。' }) : ''); }
    part('修改', ['標的', '資料表', '欄位', '試算表現在', 'Access'], c.changed.map(function (x) { return [name(x[0], x[1]), x[0], x[2], String(x[3]) || '空白', String(x[4]) || '空白']; }));
    part('新增', ['標的', '資料表'], c.added.map(function (x) { return [name(x[0], x[1]), x[0]]; }));
    part('Access 已刪除', ['標的', '資料表'], c.deleted.map(function (x) { return [name(x[0], x[1]), x[0]]; }));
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
var VIEWS = { search: showSearch, projects: showProjects, upload: showUpload, project: function () { showProject(view.id); }, asset: function () { showAsset(view.id); }, update: showUpdate };
function draw() {
  if (!DB.edit && (view.name === 'upload' || view.name === 'update')) view = { name: 'search' };
  main.textContent = '';
  VIEWS[view.name]();
  var tab = { asset: 'search', project: 'projects' }[view.name] || view.name;
  document.querySelectorAll('[data-go]').forEach(function (b) { if (b.dataset.go === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  window.scrollTo(0, view.scroll || 0);
}
function go(next) {
  if (!DB || busy) return;
  view.scroll = window.scrollY;
  HOST.go(view, next);
  view = next; draw();
}
document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { go({ name: b.dataset.go }); }); });
HOST.onBack(function (state) { if (!DB || busy) return; view = state && VIEWS[state.name] ? state : { name: 'search' }; draw(); });

server('getData').then(function (data) {
  document.getElementById('who').textContent = '登入者：' + data.name;
  HOST.ready();
  DB = build(data);
  document.querySelectorAll('[data-go=upload], [data-go=update]').forEach(function (b) { b.hidden = !DB.edit; });
  draw();
}).catch(function (e) {
  main.textContent = ''; main.append(el('p', { class: 'warn', text: '資料讀取失敗：' + reason(e) }));
});
})();
