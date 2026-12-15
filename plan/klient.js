/* MNK Plánovač pre klienta: tajný odkaz /plan/<kód>/, bez účtu. Dáta cez /api/plan/verejne. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var SIETE = { ig: 'Instagram', fb: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn' };
  var TYPY = { post: 'Post', karusel: 'Karusel', reels: 'Reels', story: 'Story', video: 'Video', text: 'Len text' };
  var STAVY = { klient: ['caka', 'Čaká na vás'], uprava: ['uprava', 'Na úpravu'], schvalene: ['schvalene', 'Schválené'], zverejnene: ['schvalene', 'Zverejnené'] };
  var MESIACE = ['Január', 'Február', 'Marec', 'Apríl', 'Máj', 'Jún', 'Júl', 'August', 'September', 'Október', 'November', 'December'];
  var DNI = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
  var kod = (location.pathname.split('/')[2] || '').toLowerCase();
  var params = new URLSearchParams(location.search);
  var s = { pin: {}, cit: {}, mesiac: '', kampan: params.get('kampan') || '', filter: '', klient: null, posty: [], vybrane: (params.get('posty') || '').split(',').filter(function (x) { return /^[a-z0-9-]{3,40}$/.test(x); }) };

  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var tt;
  function toast(t) { var el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(tt); tt = setTimeout(function () { el.hidden = true; }, 3500); }
  function sprava(t, chyba) { $('sprava').textContent = t || ''; $('sprava').classList.toggle('chyba', !!chyba); }
  function kedy(x) { try { return new Date(x).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function postov(n) { return n + (n === 1 ? ' post' : n >= 2 && n <= 4 ? ' posty' : ' postov'); }
  function jeVideo(f) { return /\.(mp4|webm|mov)$/i.test(f); }

  function api(method, body) {
    var o = { method: method, cache: 'no-store', headers: {} };
    if (body) { o.body = JSON.stringify(body); o.headers['Content-Type'] = 'application/json'; }
    var url = '/api/plan/verejne?kod=' + encodeURIComponent(kod) + (method === 'GET' ? '&mesiac=' + s.mesiac : '');
    return fetch(url, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.chyba || ('Chyba ' + r.status));
        return j;
      });
    });
  }

  // meno schvaľovateľa
  $('meno').value = ls('mnk-plan-meno') || '';
  $('meno').addEventListener('input', function () { ls('mnk-plan-meno', this.value.trim()); this.classList.remove('chyba'); });
  function meno() {
    var m = $('meno').value.trim();
    if (!m) { $('meno').classList.add('chyba'); $('meno').focus(); toast('Najprv napíšte hore svoje meno.'); }
    return m;
  }

  // mesiac
  var m0 = params.get('m');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m0 || '')) { var d = new Date(); m0 = d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  s.mesiac = m0;
  function posun(o) {
    var p = s.mesiac.split('-').map(Number), d = new Date(p[0], p[1] - 1 + o, 1);
    s.mesiac = d.getFullYear() + '-' + pad(d.getMonth() + 1); nacitaj();
  }
  $('m-pred').addEventListener('click', function () { posun(-1); });
  $('m-dalsi').addEventListener('click', function () { posun(1); });
  $('f-kampan').addEventListener('change', function () { s.kampan = this.value; kresli(); });
  document.querySelectorAll('[data-filter]').forEach(function (b) {
    b.addEventListener('click', function () { s.filter = s.filter === b.dataset.filter ? '' : b.dataset.filter; kresli(); });
  });

  function nacitaj() {
    var p = s.mesiac.split('-').map(Number);
    $('m-nazov').textContent = MESIACE[p[1] - 1] + ' ' + p[0];
    var mes = s.mesiac;
    sprava('Načítavam plán…');
    return api('GET').then(function (j) {
      if (mes !== s.mesiac) return;
      s.klient = j.klient; s.posty = j.posty; sprava('');
      $('kontakty-zoznam').innerHTML = (j.klient.kontakty || []).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
      $('titul').textContent = 'Plán postov · ' + j.klient.nazov;
      document.title = 'Plán postov ' + j.klient.nazov + ' | Marketing na kľúč';
      kresli();
    }).catch(function (err) { sprava(err.message, true); $('posty').innerHTML = ''; });
  }

  function kampan(id) { return s.klient.kampane.filter(function (c) { return c.id === id; })[0]; }
  function ucty(siete) {
    return siete.map(function (n) {
      var u = s.klient.kanaly.filter(function (c) { return c.siet === n && c.nazov; }).map(function (c) { return c.nazov; });
      return u.length ? u.join(', ') : '';
    }).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(' · ');
  }

  function kresli() {
    // filter kampaní: len tie, ktoré majú v mesiaci posty
    var pouzite = s.klient.kampane.filter(function (c) { return s.posty.some(function (x) { return x.kampan === c.id; }); });
    if (s.kampan && !pouzite.some(function (c) { return c.id === s.kampan; })) s.kampan = '';
    $('f-kampan-obal').hidden = pouzite.length < 2;
    $('f-kampan').innerHTML = '<option value="">Všetky kampane</option>' + pouzite.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === s.kampan ? ' selected' : '') + '>' + esc(c.nazov) + '</option>';
    }).join('');

    var vsetky = s.posty.filter(function (x) { return (!s.kampan || x.kampan === s.kampan) && (!s.vybrane.length || s.vybrane.indexOf(x.id) >= 0); });
    $('vyber-info').hidden = !s.vybrane.length;
    if (s.vybrane.length) $('vyber-text').textContent = s.vybrane.length === 1 ? 'Zobrazuje sa jeden post, ktorý sme vám poslali.' : 'Zobrazujú sa vybrané posty (' + vsetky.length + '), ktoré sme vám poslali.';
    var pocet = function (st) { return vsetky.filter(function (x) { return st.indexOf(x.stav) >= 0; }).length; };
    var caka = pocet(['klient']);
    $('n-caka').textContent = caka; $('n-uprava').textContent = pocet(['uprava']); $('n-ok').textContent = pocet(['schvalene', 'zverejnene']);
    document.querySelectorAll('[data-filter]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.filter === s.filter)); });
    $('schvalit-plan').disabled = !caka;
    var nazovTl = s.vybrane.length ? (s.vybrane.length === 1 ? 'Schváliť post' : 'Schváliť vybrané') : 'Schváliť celý plán';
    $('schvalit-plan').textContent = caka ? nazovTl + (s.vybrane.length === 1 ? '' : ' (' + caka + ')') : nazovTl;

    var zoznam = vsetky.filter(function (x) { return !s.filter || x.stav === s.filter || (s.filter === 'schvalene' && x.stav === 'zverejnene'); });
    if (!zoznam.length) {
      $('posty').innerHTML = '<div class="s-empty"><h2 class="bb">' + (vsetky.length ? 'Nič v tomto stave' : s.vybrane.length ? 'Tento výber už nie je aktuálny' : 'V tomto mesiaci zatiaľ nič') + '</h2>' +
        (vsetky.length ? 'Kliknite na zvýraznený filter hore, aby ste videli všetky posty.' : s.vybrane.length ? 'Posty z odkazu sme medzitým presunuli alebo zmenili. Kliknite na Zobraziť celý plán.' : 'Plán na tento mesiac vám pošleme na schválenie. Skúste šípkami iný mesiac.') + '</div>';
      return;
    }
    var html = '', den = '';
    zoznam.forEach(function (x) {
      if (x.datum !== den) {
        den = x.datum; var p = den.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]);
        html += '<h3 class="kp-den">' + DNI[d.getDay()] + ' ' + p[2] + '. ' + p[1] + '. ' + p[0] + '</h3>';
      }
      html += karta(x);
    });
    $('posty').innerHTML = html;
  }

  function karta(x) {
    var c = kampan(x.kampan), st = STAVY[x.stav] || STAVY.klient, m = x.media || [];
    var media = m.length
      ? '<div class="kp-slides">' + m.map(function (f, i) {
        if (jeVideo(f)) return '<div class="kp-sl"><video src="' + esc(f) + '#t=0.1" controls playsinline preload="metadata"></video></div>';
        var piny = (x.komentare || []).map(function (k, ki) { return k.miesto && k.miesto.m === i ? pin(k.miesto, ki + 1) : ''; }).join('');
        var nov = s.pin[x.id] && s.pin[x.id].m === i ? pin(s.pin[x.id], '+', 'novy') : '';
        return '<div class="kp-sl" data-m="' + i + '"><img src="' + esc(f) + '" alt="" loading="lazy" draggable="false">' + piny + nov + '</div>';
      }).join('') + '</div>' + (m.length > 1 ? '<span class="kp-cnt">1/' + m.length + '</span><button class="kp-sip vl" type="button" data-sip="-1" aria-label="Predchádzajúci">‹</button><button class="kp-sip vp" type="button" data-sip="1" aria-label="Ďalší">›</button>' : '')
      : '<div class="kp-bez">' + (x.typ === 'text' ? 'Len text' : 'Vizuál pripravujeme') + '</div>';
    var kom = (x.komentare || []).map(function (k, ki) {
      return '<div class="kp-k ' + (k.strana === 'klient' ? 'klient' : 'tim') + '">' + (k.miesto ? '<span class="kp-pin-c">' + (ki + 1) + '</span>' : '') +
        '<b>' + esc(k.meno) + '</b>' + (k.strana === 'tim' ? ' <small>Marketing na kľúč</small>' : '') +
        '<small>' + esc(kedy(k.cas)) + (k.miesto && m.length > 1 ? ' · vizuál ' + (k.miesto.m + 1) : '') + '</small>' +
        (k.citat ? '<q>' + esc(k.citat) + '</q>' : '') + '<p>' + esc(k.text) + '</p></div>';
    }).join('');
    var pend = (s.pin[x.id] ? '<span class="kp-chip">📍 Miesto vo vizuáli' + (m.length > 1 ? ' ' + (s.pin[x.id].m + 1) : '') + ' <button type="button" data-zrus="pin" aria-label="Zrušiť miesto">×</button></span>' : '') +
      (s.cit[x.id] ? '<span class="kp-chip">„' + esc(s.cit[x.id].length > 60 ? s.cit[x.id].slice(0, 60) + '…' : s.cit[x.id]) + '“ <button type="button" data-zrus="cit" aria-label="Zrušiť citát">×</button></span>' : '');
    var mozeSchvalit = x.stav === 'klient' || x.stav === 'uprava';
    return '<article class="kp-post" data-id="' + esc(x.id) + '" data-stav="' + esc(x.stav) + '" style="--farba:' + esc((c && c.farba) || '#226D6E') + '">' +
      '<div class="kp-media">' + media + '</div>' +
      '<div class="kp-body"><div class="kp-hd">' + (x.cas ? '<span class="kp-cas">' + esc(x.cas) + '</span>' : '') +
      x.kanaly.map(function (n) { return '<span class="kp-s ' + n + '">' + SIETE[n] + '</span>'; }).join('') +
      '<span class="kp-typ">' + esc(TYPY[x.typ] || '') + (m.length > 1 ? ', ' + m.length + ' vizuálov' : '') + '</span>' +
      (c ? '<span class="kp-kampan">· ' + esc(c.nazov) + '</span>' : '') +
      '<span class="pill ' + st[0] + '">' + st[1] + '</span></div>' +
      (ucty(x.kanaly) ? '<div class="kp-ucty">' + esc(ucty(x.kanaly)) + '</div>' : '') +
      (x.text_fb ? '<div class="kp-tlbl">' + esc(x.kanaly.filter(function (n) { return n !== 'fb'; }).map(function (n) { return SIETE[n]; }).join(', ')) + '</div><div class="kp-text">' + esc(x.text) + '</div>' +
        '<div class="kp-tlbl">Facebook</div><div class="kp-text">' + esc(x.text_fb) + '</div>'
        : '<div class="kp-text">' + esc(x.text) + '</div>') +
      '<div class="kp-kom">' + kom + '</div>' +
      (x.stav === 'zverejnene' ? '' : '<form class="kp-form"><p class="kp-tip">Ak sa komentár týka konkrétneho miesta, kliknite naň vo vizuáli alebo označte časť textu.</p>' +
        (pend ? '<div class="kp-chips">' + pend + '</div>' : '') + '<textarea name="text" maxlength="3000" placeholder="Komentár alebo čo upraviť (nepovinné pri schválení)" aria-label="Komentár"></textarea>' +
        '<div class="kp-btns">' + (mozeSchvalit ? '<button class="btn schvalit" type="button" data-a="schvalit">Schváliť</button>' : '<span class="kp-ok">Schválené, ďakujeme.</span>') +
        '<button class="btn upravit" type="button" data-a="uprava">Chcem úpravu</button>' +
        '<button class="btn link" type="button" data-a="komentar">Len pridať komentár</button></div></form>') +
      '</div></article>';
  }

  function pin(mi, n, trieda) {
    return '<span class="kp-pin' + (trieda ? ' ' + trieda : '') + '" style="left:' + mi.x + '%;top:' + mi.y + '%">' + n + '</span>';
  }
  function zachovajText(id, fn) {
    var t = document.querySelector('[data-id="' + id + '"] textarea'), v = t ? t.value : '';
    fn(); kresli();
    t = document.querySelector('[data-id="' + id + '"] textarea'); if (t) { t.value = v; t.focus(); }
  }
  $('vyber-vsetko').addEventListener('click', function (e) {
    e.preventDefault(); s.vybrane = []; params.delete('posty');
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params.toString() : '')); kresli();
  });
  $('pdf').addEventListener('click', function () {
    window.open('/plan/pdf/?kod=' + encodeURIComponent(kod) + '&m=' + s.mesiac + (s.kampan ? '&kampan=' + encodeURIComponent(s.kampan) : '') + (s.vybrane.length ? '&posty=' + s.vybrane.join(',') : '') + '&tlac=1', '_blank');
  });
  $('posty').addEventListener('mouseup', function (e) {
    var tx = e.target.closest('.kp-text'); if (!tx) return;
    var sel = String(window.getSelection() || '').trim(); if (!sel) return;
    var id = tx.closest('[data-id]').dataset.id;
    if (!document.querySelector('[data-id="' + id + '"] textarea')) return;
    zachovajText(id, function () { s.cit[id] = sel.slice(0, 300); });
  });
  $('posty').addEventListener('click', function (e) {
    var img = e.target.closest('.kp-sl img');
    if (img) {
      var id = img.closest('[data-id]').dataset.id;
      if (!document.querySelector('[data-id="' + id + '"] textarea')) return;
      var r = img.getBoundingClientRect(), sl = img.closest('.kp-slides'), left = sl.scrollLeft;
      var mi = { m: Number(img.parentNode.dataset.m), x: Math.round((e.clientX - r.left) / r.width * 1000) / 10, y: Math.round((e.clientY - r.top) / r.height * 1000) / 10 };
      zachovajText(id, function () { s.pin[id] = mi; });
      var nsl = document.querySelector('[data-id="' + id + '"] .kp-slides'); if (nsl) nsl.scrollLeft = left;
      return;
    }
    var zr = e.target.closest('[data-zrus]');
    if (zr) { var zid = zr.closest('[data-id]').dataset.id; zachovajText(zid, function () { delete s[zr.dataset.zrus][zid]; }); return; }
    var sip = e.target.closest('[data-sip]');
    if (sip) {
      var sl = sip.parentNode.querySelector('.kp-slides');
      sl.scrollBy({ left: Number(sip.dataset.sip) * sl.clientWidth, behavior: 'smooth' });
      return;
    }
    var b = e.target.closest('[data-a]'); if (!b) return;
    var karta = b.closest('[data-id]'), text = karta.querySelector('textarea').value.trim(), a = b.dataset.a;
    var kto = meno(); if (!kto) return;
    if ((a === 'uprava' || a === 'komentar') && !text) { toast(a === 'uprava' ? 'Napíšte, čo upraviť.' : 'Napíšte komentár.'); karta.querySelector('textarea').focus(); return; }
    b.disabled = true;
    var pid = karta.dataset.id;
    api('POST', { akcia: a, id: pid, meno: kto, text: text, miesto: text ? s.pin[pid] : undefined, citat: text ? s.cit[pid] : undefined }).then(function (j) {
      delete s.pin[pid]; delete s.cit[pid];
      s.posty = s.posty.map(function (x) { return x.id === j.post.id ? j.post : x; });
      kresli();
      toast(a === 'schvalit' ? 'Schválené, ďakujeme.' : a === 'uprava' ? 'Poslané na úpravu.' : 'Komentár je pridaný.');
    }).catch(function (err) { toast(err.message); b.disabled = false; });
  });
  $('posty').addEventListener('scroll', function (e) {
    var sl = e.target; if (!sl.classList || !sl.classList.contains('kp-slides')) return;
    var cnt = sl.parentNode.querySelector('.kp-cnt');
    if (cnt) cnt.textContent = (Math.round(sl.scrollLeft / sl.clientWidth) + 1) + '/' + sl.children.length;
  }, true);

  $('schvalit-plan').addEventListener('click', function () {
    var kto = meno(); if (!kto) return;
    var c = s.kampan && kampan(s.kampan);
    var n = s.posty.filter(function (x) { return x.stav === 'klient' && (!s.kampan || x.kampan === s.kampan) && (!s.vybrane.length || s.vybrane.indexOf(x.id) >= 0); }).length;
    if (!confirm('Schváliť ' + (n === 1 ? 'post, ktorý čaká' : 'všetky ' + postov(n) + ', ktoré čakajú') + (c ? ' v kampani ' + c.nazov : '') + ' (' + $('m-nazov').textContent + ')?')) return;
    this.disabled = true;
    api('POST', { akcia: 'schvalit-plan', mesiac: s.mesiac, kampan: s.kampan, ids: s.vybrane, meno: kto })
      .then(function (j) { toast('Schválené: ' + postov(j.pocet) + '. Ďakujeme.'); return nacitaj(); })
      .catch(function (err) { toast(err.message); kresli(); });
  });

  if (!/^[a-z0-9]{12,40}$/.test(kod)) { sprava('Tento odkaz neplatí. Vyžiadajte si nový od Marketingu na kľúč.', true); return; }
  nacitaj();
})();
