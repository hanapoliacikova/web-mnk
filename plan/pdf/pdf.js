// MNK Plánovač: tlačová verzia plánu (Uložiť ako PDF). Tím: ?klient=&m=&kampan=  Klient: ?kod=&m=&kampan=
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var q = new URLSearchParams(location.search);
  var kod = q.get('kod') || '', klientId = q.get('klient') || '', mesiac = q.get('m') || '', kampan = q.get('kampan') || '', vybrane = (q.get('posty') || '').split(',').filter(Boolean);
  var SIETE = { ig: 'Instagram', fb: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn' };
  var TYPY = { post: 'Post', karusel: 'Karusel', reels: 'Reels', story: 'Story', video: 'Video', text: 'Len text' };
  var STAVY = { koncept: 'Koncept', interna: 'Interná kontrola', klient: 'Na schválenie', uprava: 'Na úpravu', schvalene: 'Schválené', zverejnene: 'Zverejnené' };
  var MESIACE = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
  var DNI = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function jeVideo(f) { return /\.(mp4|mov|webm)$/i.test(f); }
  function chyba(t) { $('stav').textContent = t; $('posty').innerHTML = '<p class="prazdne">' + esc(t) + '</p>'; }
  function get(url, hdr) {
    return fetch(url, { headers: hdr || {}, cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.chyba || 'Plán sa nepodarilo načítať.'); return j; });
    });
  }
  if (!/^\d{4}-\d{2}$/.test(mesiac)) { chyba('Chýba mesiac.'); return; }
  var nacitaj;
  if (kod) {
    nacitaj = get('/api/plan/verejne?kod=' + encodeURIComponent(kod) + '&mesiac=' + mesiac).then(function (j) { return { klient: j.klient, posty: j.posty }; });
  } else {
    var token = ''; try { token = localStorage.getItem('mnk-plan-token') || ''; } catch (e) { /* */ }
    if (!token || !klientId) { chyba('Otvorte export z MNK Plánovača po prihlásení a vybraní klienta.'); return; }
    var h = { Authorization: 'Bearer ' + token };
    nacitaj = Promise.all([get('/api/plan/klienti', h), get('/api/plan/posty?mesiac=' + mesiac + '&klient=' + encodeURIComponent(klientId), h)])
      .then(function (r) { return { klient: (r[0].klienti || []).filter(function (k) { return k.id === klientId; })[0], posty: r[1].posty }; });
  }
  nacitaj.then(function (d) {
    var k = d.klient || { nazov: '', kampane: [] };
    var posty = (d.posty || []).filter(function (p) { return (!kampan || p.kampan === kampan) && (!vybrane.length || vybrane.indexOf(p.id) >= 0); });
    var kamp = (k.kampane || []).filter(function (c) { return c.id === kampan; })[0];
    var mp = mesiac.split('-').map(Number);
    var obdobie = MESIACE[mp[1] - 1] + ' ' + mp[0];
    $('titul').textContent = 'Plán postov · ' + k.nazov;
    $('podtitul').textContent = (kamp ? kamp.nazov + ' · ' : '') + obdobie.charAt(0).toUpperCase() + obdobie.slice(1) + ' · ' + posty.length + ' ' + (posty.length === 1 ? 'post' : posty.length < 5 && posty.length ? 'posty' : 'postov');
    document.title = 'Plán postov ' + k.nazov + ' ' + obdobie + ' | Marketing na kľúč';
    var kampane = {}; (k.kampane || []).forEach(function (c) { kampane[c.id] = c.nazov; });
    $('posty').innerHTML = posty.length ? posty.map(function (p) {
      var m = p.media || [], d0 = new Date(p.datum + 'T12:00:00');
      var hl = m[0] ? (jeVideo(m[0]) ? '<video src="' + esc(m[0]) + '#t=0.1" preload="auto" muted playsinline></video><span class="znacka">Video</span>' : '<img src="' + esc(m[0]) + '" alt="">') : (p.typ === 'text' ? 'Len text' : 'Vizuál pripravujeme');
      if (m.length > 1) hl += '<span class="znacka">1/' + m.length + '</span>';
      var nahl = m.length > 1 ? '<div class="nahlady">' + m.slice(1, 11).map(function (f) { return '<div>' + (jeVideo(f) ? 'Video' : '<img src="' + esc(f) + '" alt="">') + '</div>'; }).join('') + '</div>' : '';
      var ine = p.text_fb ? p.kanaly.filter(function (n) { return n !== 'fb'; }).map(function (n) { return SIETE[n]; }).join(', ') : '';
      var texty = p.text_fb
        ? '<div class="lbl">Text ' + esc(ine) + '</div><div class="text">' + esc(p.text) + '</div><div class="lbl">Text Facebook</div><div class="text">' + esc(p.text_fb) + '</div>'
        : '<div class="lbl">Text</div><div class="text">' + esc(p.text || '') + '</div>';
      return '<article class="post"><div class="vizual"><div class="hlavny' + (p.typ === 'story' || p.typ === 'reels' ? ' r916' : '') + '">' + hl + '</div>' + nahl + '</div>' +
        '<div class="info"><div class="riadok"><span class="datum">' + DNI[d0.getDay()] + ' ' + d0.getDate() + '. ' + (d0.getMonth() + 1) + '. ' + d0.getFullYear() + (p.cas ? ', ' + esc(p.cas) : '') + '</span>' +
        (p.kanaly || []).map(function (n) { return '<span class="siet ' + n + '">' + SIETE[n] + '</span>'; }).join('') +
        '<span class="stav ' + esc(p.stav) + '">' + (STAVY[p.stav] || '') + '</span></div>' +
        '<div class="meta">' + (TYPY[p.typ] || '') + (m.length > 1 ? ', ' + m.length + ' vizuálov' : '') + (kampane[p.kampan] ? ' · ' + esc(kampane[p.kampan]) : '') + '</div>' +
        texty + '</div></article>';
    }).join('') : '<p class="prazdne">V tomto mesiaci zatiaľ nie sú žiadne posty.</p>';
    var obr = Array.prototype.slice.call(document.querySelectorAll('#posty img'));
    var hotovo = function () { $('stav').textContent = 'Plán je pripravený. V okne tlače zvoľte Uložiť ako PDF.'; $('tlac').disabled = false; };
    Promise.all(obr.map(function (i) { return i.complete ? 0 : new Promise(function (r) { i.onload = i.onerror = r; }); }))
      .then(function () { return document.fonts ? document.fonts.ready : 0; })
      .then(function () { hotovo(); if (q.get('tlac') === '1' && posty.length) setTimeout(function () { window.print(); }, 300); });
  }).catch(function (e) { chyba(e.message); });
  $('tlac').addEventListener('click', function () { window.print(); });
})();
