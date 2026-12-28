/* 拿到分享網址的人看的網頁，版面照 Access 的報表。代碼在網址 # 後面，不會送到放網頁的主機；資料由後端查過代碼才給。 */
(function () {
'use strict';
if (window.top !== window.self) return;
var main = document.getElementById('main');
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
  main.append(el('h1', { text: '土地資料', style: 'margin-bottom:4px' }), el('p', { class: 'sub', text: '提供給：' + v.to + '　資料日期 ' + day(v.date) }),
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

function say(text) {
  main.textContent = '';
  var h = document.createElement('h1'), p = document.createElement('p');
  h.textContent = '土地資料'; p.textContent = text; p.className = 'warn'; p.setAttribute('role', 'status');
  main.append(h, p);
}
/* 固定內容的 PDF。一頁是一張圖（見 send.js 的 pdfFile），直接拿出來顯示，手機和 LINE 裡面都看得到，不用另外的程式。 */
function showFile(f) {
  var bytes = Uint8Array.from(atob(f.base64), function (c) { return c.charCodeAt(0); }), text = new TextDecoder('latin1').decode(bytes), find = /\/DCTDecode\/Length (\d+)>>\nstream\n/g, m, n = 0;
  function make(tag, cls, words) { var e = document.createElement(tag); if (cls) e.className = cls; if (words) e.textContent = words; return e; }
  var top = make('div', 'filetop'), down = make('a', 'go', '下載 PDF');
  down.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); down.download = f.name;
  main.textContent = ''; top.append(make('p', '', (f.to ? '提供給：' + f.to + '　' : '') + '資料日期 ' + f.name.slice(0, 10).replace(/-/g, '/')), down); main.append(top);
  while ((m = find.exec(text))) {
    var from = m.index + m[0].length, img = make('img', 'filepage');
    img.alt = '第 ' + (++n) + ' 頁'; img.src = URL.createObjectURL(new Blob([bytes.subarray(from, from + Number(m[1]))], { type: 'image/jpeg' })); main.append(img);
    find.lastIndex = from + Number(m[1]);
  }
  main.append(make('p', 'small', '僅供參考，實際以地政機關最新謄本為準。這個網址到 ' + f.until.replace(/-/g, '/') + ' 為止，每次開啟會留下時間紀錄。'));
}
/* 列印時不能少資料：全部打開再印 */
window.addEventListener('beforeprint', function () { document.querySelectorAll('details').forEach(function (d) { d.open = true; }); document.querySelectorAll('.in .link').forEach(function (b) { b.click(); }); });
async function load() {
  var code = location.hash.slice(1);
  if (!/^[0-9a-f]{64}$/.test(code)) return say('網址不完整，請向提供網址的人再要一次。');
  var own = false;
  try { own = localStorage.getItem('test-own') === '1'; } catch (e) { own = false; }   // 登入過後台的瀏覽器，不算對方開啟
  try {
    var res = await fetch(window.APP_CONFIG.api, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(own ? { share: code, own: true } : { share: code }) });
    var out = JSON.parse(await res.text());
    if (out.error) throw new Error(out.error);
    if (!out.value) return say('這個網址已停用或過期，請向提供網址的人再要一次。');
    if (out.value.file) showFile(out.value.file); else shareShow(main, out.value);
  } catch (e) { say('資料讀取失敗，請稍後再試。'); }
}
window.addEventListener('hashchange', load);
load();
})();
