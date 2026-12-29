(function () {
  var P = {"plan":[["2026-12-01","聖誕"],["2026-12-31","新年"],["2027-01-11","平常"],["2027-02-04","除夕"],["2027-02-06","過年"],["2027-02-09","初四"],["2027-02-11","開工"],["2027-02-18","元宵"],["2027-02-22","平常"],["2027-05-03","母親節"],["2027-05-10","平常"],["2027-06-05","端午"],["2027-06-10","平常"]],"sets":{"聖誕":{"alt":"時光樹語 聖誕快樂，樹譽建設與您共築幸福家園","square":{"spot":[81.5,3.67,16.11,11.64],"hat":["hatback.png?v=652664902a","hat.png?v=a032b27144"],"w":1254,"h":1254,"src":"poster.jpg?v=f4c075a022"}},"新年":{"alt":"時光樹語 新年快樂，樹譽建設與您共築幸福家園","wide":{"spot":[55.6,80.2,7.2,9.6],"w":1920,"h":1080,"src":"p-newyear-wide.jpg?v=e41b7ad129","hat":0},"tall":{"spot":[26.2,80.6,11.6,11.7],"w":1080,"h":1920,"src":"p-newyear-tall.jpg?v=76e1641be0","hat":0}},"平常":{"alt":"時光樹語 歡迎回家，樹譽建設與您共築幸福家園","wide":{"spot":[65.0,81.4,8.7,9.0],"w":1920,"h":1080,"src":"p-home-wide.jpg?v=dd7be834a6","hat":0},"tall":{"spot":[37.8,88.4,16.5,5.5],"w":1080,"h":1920,"src":"p-home-tall.jpg?v=f0550bebb8","hat":0}},"除夕":{"alt":"時光樹語 除夕團圓，樹譽建設與您共築幸福家園","wide":{"spot":[89.9,75.7,6.8,13.3],"w":1920,"h":1080,"src":"p-eve-wide.jpg?v=6d59164d03","hat":0},"tall":{"spot":[85.2,84.8,12.8,8.6],"w":1080,"h":1920,"src":"p-eve-tall.jpg?v=5ef8295a1b","hat":0}},"過年":{"alt":"時光樹語 恭賀新禧，樹譽建設與您共築幸福家園","wide":{"spot":[89.7,0.0,10.1,16.0],"w":1920,"h":1080,"src":"p-cny-wide.jpg?v=bd10985b73","hat":0},"tall":{"spot":[78.8,0.0,16.8,8.2],"w":1080,"h":1920,"src":"p-cny-tall.jpg?v=2b72ed574b","hat":0}},"初四":{"alt":"時光樹語 迎春接福，樹譽建設與您共築幸福家園","wide":{"spot":[63.9,81.0,8.9,7.2],"w":1920,"h":1080,"src":"p-fortune-wide.jpg?v=ab94a0a9ed","hat":0},"tall":{"spot":[25.8,86.4,19.8,5.0],"w":1080,"h":1920,"src":"p-fortune-tall.jpg?v=47cd0bb6a6","hat":0}},"開工":{"alt":"時光樹語 開工大吉，樹譽建設與您共築幸福家園","wide":{"spot":[93.2,81.5,4.1,7.1],"w":1920,"h":1080,"src":"p-work-wide.jpg?v=fbf7e27602","hat":0},"tall":{"spot":[91.0,86.8,9.0,6.2],"w":1080,"h":1920,"src":"p-work-tall.jpg?v=f94433bead","hat":0}},"元宵":{"alt":"時光樹語 元宵快樂，樹譽建設與您共築幸福家園","wide":{"spot":[64.3,82.1,4.5,8.6],"w":1920,"h":1080,"src":"p-lantern-wide.jpg?v=e6ea8bd9e3","hat":0},"tall":{"spot":[36.5,88.8,8.5,5.2],"w":1080,"h":1920,"src":"p-lantern-tall.jpg?v=04888d87d9","hat":0}},"母親節":{"alt":"時光樹語 母親節快樂，樹譽建設與您共築幸福家園","wide":{"spot":[63.3,83.9,3.8,6.1],"w":1920,"h":1080,"src":"p-mother-wide.jpg?v=f0c8624c83","hat":0},"tall":{"spot":[34.4,89.9,7.2,3.7],"w":1080,"h":1920,"src":"p-mother-tall.jpg?v=b890e0eeca","hat":0}},"端午":{"alt":"時光樹語 端午快樂，樹譽建設與您共築幸福家園","wide":{"spot":[70.4,79.7,4.3,9.4],"w":1920,"h":1080,"src":"p-dragon-wide.jpg?v=8823a560a4","hat":0},"tall":{"spot":[48.1,87.4,8.1,5.5],"w":1080,"h":1920,"src":"p-dragon-tall.jpg?v=0454f03bb1","hat":0}}}}, cover = document.getElementById('cover'), hero = cover.querySelector('.hero');
  var pic = hero.querySelector('.pic1'), img = hero.querySelector('.poster'), back = hero.querySelector('.back'), spot = hero.querySelector('.giftbtn'), try_ = '';
  function today() { return try_ || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
  function setOf(day) { return P.plan.reduce(function (now, p) { return p[0] <= day ? p[1] : now; }, P.plan[0][1]); }
  function lay() {
    var w = hero.clientWidth, h = hero.clientHeight, set = P.sets[setOf(today())];
    if (!w || !h) return;
    var form = [set.square, set.wide, set.tall].filter(Boolean).sort(function (a, b) { return size(b) - size(a); })[0], r = form.w / form.h;
    function size(f) { var x = Math.min(w, h * f.w / f.h); return x * x * f.h / f.w; }
    var side = (w - h * r) / 2, mode = side >= 110 ? 'sides' + (side >= 170 ? ' roomy' : '') : h - w / r >= 144 ? 'bands' : 'bar';
    hero.className = 'hero ' + mode;
    pic.style.width = Math.floor(mode === 'bar' ? Math.min(w, (h - 64) * r) : Math.min(w, h * r)) + 'px';
    if (img.getAttribute('src') === form.src) return;
    img.width = form.w; img.height = form.h; img.alt = set.alt; img.src = back.src = form.src;
    ['left', 'top', 'width', 'height'].forEach(function (k, i) { spot.style[k] = form.spot[i] + '%'; });
    spot.classList.toggle('hatted', !!form.hat); spot.textContent = '';
    (form.hat || []).forEach(function (src, i) { var e = document.createElement('img'); e.alt = ''; e.className = i ? 'hat' : 'hatback'; e.src = src; spot.append(e); });
  }
  lay();
  new ResizeObserver(lay).observe(hero);
  setInterval(lay, 60000); document.addEventListener('visibilitychange', lay);
  var band = document.querySelector('.testband');
  if (!band) return;
  var pick = document.createElement('select'); pick.setAttribute('aria-label', '預覽首頁的圖');
  pick.append(new Option('預覽：今天', ''));
  P.plan.forEach(function (p) { pick.append(new Option(p[0].slice(2).replace(/-/g, '/') + ' 起　' + p[1], p[0])); });
  pick.onchange = function () { try_ = pick.value; scrollTo(0, 0); lay(); };
  band.append(pick);
})();
(function () {
  var form = document.getElementById('ask');
  if (!form) return;
  var btn = form.querySelector('[type=submit]'), msg = form.querySelector('.askmsg'), id = '';
  function newId() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function say(text, bad) { msg.textContent = text; msg.className = 'askmsg' + (bad ? ' bad' : ''); }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    var f = form.elements;
    id = id || newId();
    btn.disabled = true; say('送出中…');
    fetch("https://script.google.com/macros/s/AKfycbzUlDaVCVmTbHH3__r1o4sNKwt_2UbtfXkptfYn6Iqjp6HhaNPpmj_quuryjC7wXtWF2w/exec", { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ guest: { id: id, name: f.who.value, phone: f.phone.value, ask: f.ask.value, web: f.web.value } }) })
      .then(function (r) { return r.json(); }).then(function (out) {
        if (!out.value || !out.value.ok) { say(out.value && out.value.say || '沒有送出去，請直接打電話給我們。', true); return; }
        id = ''; form.reset(); say('收到了，謝謝你。我們會打電話跟你聯絡。');
      }).catch(function () { say('沒有送出去，請檢查網路再按一次。', true); })
      .then(function () { btn.disabled = false; });
  });
})();
(function () {
  var box = document.getElementById('gift'), cover = document.getElementById('cover');
  if (!box || !box.showModal) return;
  var wishes = JSON.parse(cover.getAttribute('data-wishes')), before = -1, entry = cover.querySelector('.giftbtn');
  function $(s) { return box.querySelector(s); }
  function show() {
    box.classList.remove('open'); $('.wish').textContent = '';
    $('.giftbox').disabled = false; $('.giftopen').hidden = false; $('.giftsay').hidden = true;
    if (!box.open) box.showModal();
    $('.giftopen').focus();
  }
  function unwrap() {
    if (box.classList.contains('open')) return;
    var n = Math.floor(Math.random() * (wishes.length - (before < 0 ? 0 : 1)));
    if (before >= 0 && n >= before) n++;
    before = n;
    $('.wish').textContent = wishes[n]; box.classList.add('open');
    $('.giftbox').disabled = true; $('.giftopen').hidden = true; $('.giftsay').hidden = false; $('.giftsay').focus();
  }
  entry.hidden = false;
  entry.addEventListener('click', show);
  $('.giftbox').addEventListener('click', unwrap);
  $('.giftopen').addEventListener('click', unwrap);
  $('.giftx').addEventListener('click', function () { box.close(); });
  $('.giftsay').addEventListener('click', function () { box.close(); document.getElementById('ask').scrollIntoView(); });
})();
