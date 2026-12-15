/* MNK Plánovač: kalendár postov pre tím. Dáta cez /api/plan (netlify/functions/plan.mjs). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var SIETE = { ig: 'Instagram', fb: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn' };
  var SKRATKY = { ig: 'IG', fb: 'FB', tiktok: 'TT', linkedin: 'IN' };
  var STAVY = { koncept: 'Koncept', interna: 'Interná kontrola', klient: 'U klienta', uprava: 'Na úpravu', schvalene: 'Schválené', zverejnene: 'Zverejnené' };
  var MESIACE = ['Január', 'Február', 'Marec', 'Apríl', 'Máj', 'Jún', 'Júl', 'August', 'September', 'Október', 'November', 'December'];
  var DNI = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
  var DNI_CELE = ['pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota', 'nedeľa'];
  var KUS = 4 * 1024 * 1024; // musí sedieť s KUS v netlify/functions/plan.mjs
  var MAX_STRANA = 2400;     // väčšie fotky sa pri nahrávaní zmenšia
  var s = { meta: null, token: '', ja: null, klienti: [], posty: [], mesiac: '', timHeslo: '', post: null, media: [], nahrava: 0, nahladSiet: 'ig' };

  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  var tt;
  // hláška musí byť v otvorenom okne, inak ju okno (dialog) prekryje
  function toast(t) { var el = $('toast'), d = document.querySelector('dialog[open]'); (d || document.body).appendChild(el); el.textContent = t; el.hidden = false; clearTimeout(tt); tt = setTimeout(function () { el.hidden = true; }, 3200); }
  function sprava(t, chyba) { $('sprava').textContent = t || ''; $('sprava').classList.toggle('chyba', !!chyba); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dnes() { return iso(new Date()); }
  function kedy(x) { try { return new Date(x).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }

  function postov(n) { return n + (n === 1 ? ' post' : n >= 2 && n <= 4 ? ' posty' : ' postov'); }
  function jeVideo(f) { return /\.(mp4|webm|mov)$/i.test(f); }
  function nahodne(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function api(method, path, body, extra) {
    var o = { method: method, headers: {}, cache: 'no-store' };
    if (s.token) o.headers.Authorization = 'Bearer ' + s.token;
    if (extra) Object.keys(extra).forEach(function (k) { o.headers[k] = extra[k]; });
    if (body instanceof Blob) o.body = body;
    else if (body !== undefined) { o.body = JSON.stringify(body); o.headers['Content-Type'] = 'application/json'; }
    return fetch(path, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && path.indexOf('/api/plan/prihlasit') !== 0) { odhlas('Prihlásenie vypršalo, prihláste sa znova.'); }
        if (!r.ok) { var e = new Error(j.chyba || ('Chyba ' + r.status)); e.status = r.status; e.data = j; throw e; }
        return j;
      });
    });
  }

  // ---------- prihlásenie ----------
  function odhlas(msg) {
    ls('mnk-plan-token', null); s.token = ''; s.ja = null;
    $('nav').hidden = true;
    ['v-kalendar', 'v-klienti'].forEach(function (id) { $(id).hidden = true; });
    if (location.hash === '#tim') { route(); } else { $('v-tim').hidden = true; $('login').hidden = false; }
    $('login-msg').textContent = msg || ''; $('login-msg').classList.toggle('chyba', !!msg);
  }
  function prihlaseny(ja) {
    s.ja = ja; $('ja').textContent = ja.meno; $('nav').hidden = false; $('login').hidden = true;
    return nacitajKlientov().then(function () {
      var q = new URLSearchParams(location.search), ciel = q.get('post'), m = q.get('m');
      if (!ciel) return route();
      history.replaceState(null, '', location.pathname + '#kalendar');
      if (/^\d{4}-\d{2}$/.test(m || '')) nastavMesiac(m);
      var cast = ciel.split('/');
      return kalendar().then(function () {
        var x = s.posty.filter(function (p) { return p.klient === cast[0] && p.id === cast[1]; })[0];
        if (x) otvorPost(x); else toast('Post sa nenašiel, možno ho niekto zmazal alebo je pod iným filtrom klienta.');
      });
    });
  }
  $('login').addEventListener('submit', function (e) {
    e.preventDefault();
    api('POST', '/api/plan/prihlasit', { login: $('l-login').value, heslo: $('l-heslo').value })
      .then(function (j) { s.token = j.token; ls('mnk-plan-token', j.token); $('l-heslo').value = ''; return prihlaseny(j.ja); })
      .catch(function (err) { $('login-msg').textContent = err.message; $('login-msg').classList.add('chyba'); });
  });
  $('export-pdf').addEventListener('click', function () {
    var kid = $('f-klient').value;
    if (!kid) { toast('Najprv vo filtri vyberte klienta.'); $('f-klient').focus(); return; }
    window.open('/plan/pdf/?klient=' + encodeURIComponent(kid) + '&m=' + s.mesiac + ($('f-kampan').value ? '&kampan=' + encodeURIComponent($('f-kampan').value) : '') + '&tlac=1', '_blank');
  });
  $('test-mail').addEventListener('click', function () {
    var info = function (titul, t) { $('info-titul').textContent = titul; $('info-text').textContent = t; $('dlg-info').showModal(); };
    var b = $('test-mail'); b.disabled = true; toast('Posielam testovací e-mail…');
    api('POST', '/api/plan/test-mail', {}).then(function (j) { info('E-mail odišiel', 'Testovací e-mail odišiel na ' + j.komu + ' (odosielateľ ' + j.od + ').\n\nAk nepríde do pár minút, pozrite spam a v Resend časť Emails.'); })
      .catch(function (err) { info('E-mail neodišiel', err.message); })
      .then(function () { b.disabled = false; });
  });
  $('odhlasit').addEventListener('click', function () { api('POST', '/api/plan/odhlasit').catch(function () {}).then(function () { odhlas(''); }); });
  $('zmena-hesla').addEventListener('click', function () { $('f-heslo').reset(); $('dlg-heslo').showModal(); });
  $('f-heslo').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target;
    api('POST', '/api/plan/heslo', { stare: f.stare.value, nove: f.nove.value })
      .then(function () { $('dlg-heslo').close(); toast('Heslo je zmenené.'); })
      .catch(function (err) { toast(err.message); });
  });
  document.querySelectorAll('[data-zavriet]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });

  // ---------- smerovanie ----------
  function route() {
    var v = (location.hash || '#kalendar').slice(1);
    if (!/^(kalendar|klienti|tim)$/.test(v)) v = 'kalendar';
    if (!s.ja && v !== 'tim') { $('login').hidden = false; return; }
    $('login').hidden = true;
    ['kalendar', 'klienti', 'tim'].forEach(function (x) { $('v-' + x).hidden = x !== v; });
    document.querySelectorAll('#nav a').forEach(function (a) { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    sprava('');
    if (v === 'kalendar') kalendar();
    if (v === 'klienti') nacitajMeta().then(function () { kresliKlientov(); });
    if (v === 'tim') tim();
  }
  window.addEventListener('hashchange', route);

  // ---------- klienti ----------
  function nacitajKlientov() {
    return api('GET', '/api/plan/klienti').then(function (j) { s.klienti = j.klienti; filtre(); });
  }
  function klient(id) { return s.klienti.filter(function (k) { return k.id === id; })[0]; }
  function kampan(k, id) { return k ? k.kampane.filter(function (c) { return c.id === id; })[0] : null; }

  function moznosti(zoznam, vybrane, prazdna) {
    return (prazdna ? '<option value="">' + esc(prazdna) + '</option>' : '') + zoznam.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === vybrane ? ' selected' : '') + '>' + esc(x.nazov) + '</option>';
    }).join('');
  }
  function filtre() {
    var fk = ls('mnk-plan-klient') || '';
    if (fk && !klient(fk)) fk = '';
    $('f-klient').innerHTML = moznosti(s.klienti, fk, 'Všetci klienti');
    var k = klient(fk), fc = ls('mnk-plan-kampan') || '';
    $('f-kampan').innerHTML = moznosti(k ? k.kampane.filter(function (c) { return !c.archiv; }) : [], fc, 'Všetky kampane');
    $('f-kampan').disabled = !k;
  }
  $('f-klient').addEventListener('change', function () { ls('mnk-plan-klient', this.value); ls('mnk-plan-kampan', ''); filtre(); kalendar(); });
  $('f-kampan').addEventListener('change', function () { ls('mnk-plan-kampan', this.value); kresliKalendar(); });

  $('novy-klient').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target;
    api('POST', '/api/plan/klienti', { nazov: f.nazov.value }).then(function (j) {
      f.reset(); s.klienti.push(j.klient); s.klienti.sort(function (a, b) { return a.nazov.localeCompare(b.nazov, 'sk'); });
      filtre(); kresliKlientov(j.klient.id);
    }).catch(function (err) { toast(err.message); });
  });

  function riadokKanal(c) {
    return '<div class="p-riadok" data-id="' + esc(c.id || '') + '"><select data-f="siet">' +
      Object.keys(SIETE).map(function (k) { return '<option value="' + k + '"' + (c.siet === k ? ' selected' : '') + '>' + SIETE[k] + '</option>'; }).join('') +
      '</select><input type="text" data-f="nazov" maxlength="80" placeholder="Názov účtu, napr. CinemArt SK" value="' + esc(c.nazov) + '">' +
      metaVyber(c) +
      '<button class="p-x" type="button" data-zmaz aria-label="Odstrániť">×</button></div>';
  }
  function metaVyber(c) {
    if (!s.meta || !s.meta.nastavene) return '';
    var ucty = s.meta.ucty.filter(function (u) { return u.siet === c.siet; });
    if (c.siet !== 'ig' && c.siet !== 'fb') return '';
    return '<select data-f="meta_id" class="p-meta" aria-label="Prepojený účet na zverejňovanie"><option value="">Neprepojené</option>' +
      ucty.map(function (u) { return '<option value="' + esc(u.id) + '"' + (u.id === c.meta_id ? ' selected' : '') + '>' + esc(u.nazov) + '</option>'; }).join('') +
      (c.meta_id && !ucty.some(function (u) { return u.id === c.meta_id; }) ? '<option value="' + esc(c.meta_id) + '" selected>Účet ' + esc(c.meta_id) + ' (bez prístupu)</option>' : '') + '</select>';
  }
  function nacitajMeta() {
    if (s.meta) return Promise.resolve();
    return api('GET', '/api/plan/meta').then(function (j) { s.meta = j; if (j.chyba) toast(j.chyba); }).catch(function () { s.meta = { nastavene: false, ucty: [] }; });
  }
  function riadokKampan(c) {
    return '<div class="p-riadok" data-id="' + esc(c.id || '') + '"><input type="color" data-f="farba" value="' + esc(c.farba || '#2B988F') + '" aria-label="Farba v kalendári">' +
      '<input type="text" data-f="nazov" maxlength="120" placeholder="Napr. DILEMA" value="' + esc(c.nazov) + '">' +
      '<label><input type="checkbox" data-f="archiv"' + (c.archiv ? ' checked' : '') + '> skončená</label>' +
      '<button class="p-x" type="button" data-zmaz aria-label="Odstrániť">×</button></div>';
  }
  function riadokKontakt(o) {
    return '<div class="p-riadok" data-id="' + esc(o.id || '') + '"><input type="text" data-f="meno" maxlength="80" placeholder="Meno, napr. Jana Nováková" value="' + esc(o.meno || '') + '">' +
      '<input type="email" data-f="email" maxlength="120" placeholder="e-mail" value="' + esc(o.email || '') + '">' +
      '<button class="p-x" type="button" data-zmaz aria-label="Odstrániť">×</button></div>';
  }
  function kresliKlientov(otvorit) {
    var el = $('klienti');
    if (!s.klienti.length) { el.innerHTML = '<div class="s-empty"><h2 class="bb">Zatiaľ žiadni klienti</h2>Pridajte prvého hore.</div>'; return; }
    el.innerHTML = s.klienti.map(function (k) {
      return '<form class="p-card p-klient" data-id="' + esc(k.id) + '">' +
        '<div class="p-klient-hd"><label class="e-f"><span class="lbl">Klient</span><input name="nazov" maxlength="120" required value="' + esc(k.nazov) + '"></label></div>' +
        '<div class="p-cols"><div><h4>Účty na sieťach</h4><div data-zoznam="kanaly">' + k.kanaly.map(riadokKanal).join('') + '</div>' +
        '<button class="btn link" type="button" data-pridaj="kanaly">+ Pridať účet</button></div>' +
        '<div><h4>Kampane (napr. filmy)</h4><div data-zoznam="kampane">' + k.kampane.map(riadokKampan).join('') + '</div>' +
        '<button class="btn link" type="button" data-pridaj="kampane">+ Pridať kampaň</button></div>' +
        '<div><h4>Kontaktné osoby klienta</h4><p class="e-hint" style="margin:0 0 6px">Dostanú e-mail s plánom na schválenie.</p><div data-zoznam="kontakty">' + (k.kontakty || []).map(riadokKontakt).join('') + '</div>' +
        '<button class="btn link" type="button" data-pridaj="kontakty">+ Pridať osobu</button></div></div>' +
        '<div class="p-odkaz">' + (k.kod
          ? '<span class="lbl">Odkaz pre klienta</span><code>' + esc(odkaz(k)) + '</code><button class="btn" type="button" data-kopiruj>Kopírovať</button>' +
            '<button class="btn link" type="button" data-novy-odkaz>Vytvoriť nový odkaz</button>'
          : '<span class="lbl">Odkaz pre klienta</span><button class="btn" type="button" data-novy-odkaz>Vytvoriť odkaz</button>') + '</div>' +
        '<div class="p-klient-btns"><button class="btn primary" type="submit">Uložiť</button>' +
        '<span class="e-hint" style="margin:0">Upravené ' + esc(kedy(k.upravene)) + '</span><span class="p-grow"></span>' +
        '<button class="btn link" type="button" data-zmaz-klienta>Zmazať klienta</button></div></form>';
    }).join('');
    if (otvorit) { var f = el.querySelector('[data-id="' + otvorit + '"]'); if (f) { f.scrollIntoView({ block: 'center' }); f.nazov.focus(); } }
  }
  $('klienti').addEventListener('click', function (e) {
    var t = e.target, f = t.closest('form');
    if (t.matches('[data-zmaz]')) t.closest('.p-riadok').remove();
    if (t.matches('[data-pridaj]')) {
      var z = f.querySelector('[data-zoznam="' + t.dataset.pridaj + '"]');
      z.insertAdjacentHTML('beforeend', t.dataset.pridaj === 'kanaly' ? riadokKanal({ siet: 'ig', nazov: '' }) : t.dataset.pridaj === 'kontakty' ? riadokKontakt({}) : riadokKampan({ nazov: '', farba: '#2B988F' }));
      z.lastElementChild.querySelector('input[type="text"]').focus();
    }
    if (t.matches('[data-kopiruj]')) kopiruj(odkaz(klient(f.dataset.id)));
    if (t.matches('[data-novy-odkaz]')) {
      var kk = klient(f.dataset.id);
      if (kk.kod && !confirm('Vytvoriť nový odkaz? Starý odkaz prestane fungovať, klientovi treba poslať nový.')) return;
      api('POST', '/api/plan/odkaz?klient=' + encodeURIComponent(kk.id)).then(function (j) {
        s.klienti = s.klienti.map(function (x) { return x.id === kk.id ? j.klient : x; }); kresliKlientov(); toast('Nový odkaz je pripravený.');
      }).catch(function (err) { toast(err.message); });
    }
    if (t.matches('[data-zmaz-klienta]')) {
      var k = klient(f.dataset.id);
      if (!confirm('Zmazať klienta ' + k.nazov + ' aj so všetkými jeho postami? Toto sa nedá vrátiť.')) return;
      api('DELETE', '/api/plan/klienti?id=' + encodeURIComponent(k.id)).then(function () {
        s.klienti = s.klienti.filter(function (x) { return x.id !== k.id; }); filtre(); kresliKlientov(); toast('Klient je zmazaný.');
      }).catch(function (err) { toast(err.message); });
    }
  });
  $('klienti').addEventListener('change', function (e) {
    var t = e.target; if (t.dataset.f !== 'siet') return;
    var r = t.closest('.p-riadok'), stary = r.querySelector('[data-f="meta_id"]');
    if (stary) stary.remove();
    t.parentNode.querySelector('input[type="text"]').insertAdjacentHTML('afterend', metaVyber({ siet: t.value }));
  });
  $('klienti').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target, k = klient(f.dataset.id);
    var citaj = function (zoznam) {
      return Array.prototype.map.call(f.querySelectorAll('[data-zoznam="' + zoznam + '"] .p-riadok'), function (r) {
        var o = { id: r.dataset.id || undefined };
        r.querySelectorAll('[data-f]').forEach(function (i) { o[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value; });
        return o;
      });
    };
    var kanaly = citaj('kanaly').map(function (c) {
      if (c.meta_id === undefined) { var st = k.kanaly.filter(function (x) { return x.id === c.id && x.siet === c.siet; })[0]; if (st && st.meta_id) c.meta_id = st.meta_id; }
      return c;
    });
    var kontakty = citaj('kontakty').filter(function (o) { return o.meno.trim() || o.email.trim(); });
    var zly = kontakty.filter(function (o) { return !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(o.email.trim()); })[0];
    f.querySelectorAll('[data-zoznam="kontakty"] .zle').forEach(function (i) { i.classList.remove('zle'); });
    if (zly) {
      var riadky = f.querySelectorAll('[data-zoznam="kontakty"] .p-riadok');
      Array.prototype.forEach.call(riadky, function (r) { var em = r.querySelector('[data-f="email"]'); if (em.value.trim() === zly.email && r.querySelector('[data-f="meno"]').value === zly.meno) { em.classList.add('zle'); em.focus(); } });
      toast(zly.email.trim() ? 'E-mail ' + zly.email.trim() + ' nie je v správnom tvare.' : 'Doplňte e-mail pre ' + zly.meno + '.'); return;
    }
    var data = { nazov: f.nazov.value, farba: k.farba, kanaly: kanaly, kampane: citaj('kampane'), kontakty: kontakty, upravene: k.upravene };
    api('PUT', '/api/plan/klienti?id=' + encodeURIComponent(k.id), data).then(function (j) {
      s.klienti = s.klienti.map(function (x) { return x.id === k.id ? j.klient : x; });
      filtre(); kresliKlientov(); toast('Uložené.');
    }).catch(function (err) { toast(err.message); });
  });

  // ---------- kalendár ----------
  function nastavMesiac(m) { s.mesiac = m; ls('mnk-plan-mesiac', m); }
  function posunMesiac(o) {
    var p = s.mesiac.split('-').map(Number), d = new Date(p[0], p[1] - 1 + o, 1);
    nastavMesiac(d.getFullYear() + '-' + pad(d.getMonth() + 1)); kalendar();
  }
  $('m-pred').addEventListener('click', function () { posunMesiac(-1); });
  $('m-dalsi').addEventListener('click', function () { posunMesiac(1); });
  $('m-dnes').addEventListener('click', function () { nastavMesiac(dnes().slice(0, 7)); kalendar(); });

  function kalendar() {
    if (!s.mesiac) nastavMesiac(ls('mnk-plan-mesiac') || dnes().slice(0, 7));
    var p = s.mesiac.split('-').map(Number);
    $('m-nazov').textContent = MESIACE[p[1] - 1] + ' ' + p[0];
    var fk = $('f-klient').value, mes = s.mesiac;
    sprava('Načítavam…');
    return api('GET', '/api/plan/posty?mesiac=' + mes + (fk ? '&klient=' + encodeURIComponent(fk) : '')).then(function (j) {
      if (mes !== s.mesiac) return;
      s.posty = j.posty; sprava(''); kresliKalendar();
    }).catch(function (err) { sprava(err.message, true); });
  }

  function kresliKalendar() {
    var p = s.mesiac.split('-').map(Number);
    var prvy = new Date(p[0], p[1] - 1, 1), posun = (prvy.getDay() + 6) % 7;
    var start = new Date(p[0], p[1] - 1, 1 - posun);
    var pocetDni = new Date(p[0], p[1], 0).getDate();
    var tyzdne = Math.ceil((posun + pocetDni) / 7);
    var fc = $('f-kampan').value, dnesD = dnes();
    var posty = s.posty.filter(function (x) { return !fc || x.kampan === fc; });
    var poDnoch = {};
    posty.forEach(function (x) { (poDnoch[x.datum] = poDnoch[x.datum] || []).push(x); });
    var html = DNI.map(function (d) { return '<div class="p-hd">' + d + '</div>'; }).join('');
    for (var i = 0; i < tyzdne * 7; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), di = iso(d);
      var mimo = d.getMonth() !== p[1] - 1, zoz = poDnoch[di] || [];
      html += '<div class="p-den' + (mimo ? ' mimo' : '') + (di === dnesD ? ' dnes' : '') + (zoz.length ? '' : ' prazdny') + '" data-datum="' + di + '">' +
        '<div class="p-den-hd"><span class="p-cislo">' + d.getDate() + '</span><span class="p-den-nazov">' + DNI_CELE[(d.getDay() + 6) % 7] + '</span>' +
        '<button class="p-plus" type="button" data-novy="' + di + '" aria-label="Nový post ' + d.getDate() + '. ' + (d.getMonth() + 1) + '.">+</button></div>' +
        zoz.map(chip).join('') + '</div>';
    }
    if (!posty.length) html += '<div class="s-empty p-prazdny-mobil">V tomto mesiaci zatiaľ nie sú žiadne posty.</div>';
    $('kal').innerHTML = html;
  }
  function chip(x) {
    var k = klient(x.klient), c = kampan(k, x.kampan);
    var farba = (c && c.farba) || (k && k.farba) || '#226D6E';
    var titul = x.nazov || (x.text || '').split('\n')[0] || 'Bez textu';
    var popis = [k && !$('f-klient').value ? k.nazov : '', c ? c.nazov : ''].filter(Boolean).join(' · ');
    var kom = (x.komentare || []).length, posl = kom && x.komentare[kom - 1];
    return '<button class="p-post st-' + esc(x.stav) + (s.vyber && s.vyber.indexOf(x.id) >= 0 ? ' vybrany' : '') + '" type="button" draggable="true" data-post="' + esc(x.id) + '" style="--farba:' + esc(farba) + '" title="' + esc(STAVY[x.stav] || '') + '">' +
      '<span class="p-post-meta">' + (x.media && x.media[0] ? (jeVideo(x.media[0]) ? '<video class="p-post-img" src="' + esc(x.media[0]) + '#t=0.1" muted preload="metadata"></video>' : '<img class="p-post-img" src="' + esc(x.media[0]) + '" alt="" loading="lazy">') : '') +
      (x.cas ? '<b>' + esc(x.cas) + '</b>' : '') +
      x.kanaly.map(function (n) { return '<span class="p-s ' + n + '">' + SKRATKY[n] + '</span>'; }).join('') +
      (kom ? '<span class="p-kc' + (posl.strana === 'klient' ? ' od-klienta' : '') + '" title="Komentáre: ' + kom + '">' + kom + '</span>' : '') +
      pubIkona(x) + '<span class="p-st" aria-label="' + esc(STAVY[x.stav] || '') + '"></span></span>' +
      '<span class="p-post-t">' + esc(titul) + '</span>' + (popis ? '<span class="p-post-k">' + esc(popis) + '</span>' : '') + '</button>';
  }

  function pubStav(x) {
    var pub = x.publikovanie; if (!pub) return '';
    var v = Object.keys(pub.siete).map(function (k) { return pub.siete[k].stav; });
    if (v.indexOf('chyba') >= 0) return 'chyba';
    if (v.every(function (a) { return a === 'hotovo'; })) return 'hotovo';
    if (v.indexOf('spracuva') >= 0 || v.indexOf('hotovo') >= 0) return 'spracuva';
    return 'caka';
  }
  function pubIkona(x) {
    var st = pubStav(x); if (!st) return '';
    var t = { caka: ['⏱', 'Naplánované na zverejnenie'], spracuva: ['⏳', 'Zverejňuje sa'], hotovo: ['✓', 'Zverejnené automaticky'], chyba: ['!', 'Zverejnenie zlyhalo'] }[st];
    return '<span class="p-pubi ' + st + '" title="' + t[1] + '">' + t[0] + '</span>';
  }
  $('kal').addEventListener('click', function (e) {
    var b = e.target.closest('[data-post]');
    if (b && s.vyber) {
      var i = s.vyber.indexOf(b.dataset.post);
      if (i >= 0) s.vyber.splice(i, 1); else s.vyber.push(b.dataset.post);
      b.classList.toggle('vybrany', i < 0); kresliVyber(); return;
    }
    if (b) { otvorPost(s.posty.filter(function (x) { return x.id === b.dataset.post; })[0]); return; }
    if (s.vyber) return;
    var den = e.target.closest('[data-datum]');
    if (den) otvorPost(null, den.dataset.datum);
  });
  // ---------- výber postov (na schválenie a do PDF) ----------
  function kresliVyber() {
    var on = !!s.vyber;
    $('vyber-lista').hidden = !on; $('kal').classList.toggle('vyberam', on);
    $('vybrat').textContent = on ? 'Hotovo' : 'Vybrať posty';
    if (!on) return;
    var n = s.vyber.length;
    $('vyber-pocet').textContent = n ? 'Vybraté: ' + postov(n) : 'Kliknite na posty, ktoré chcete vybrať.';
    $('vyber-poslat').disabled = $('vyber-pdf').disabled = !n;
  }
  $('vybrat').addEventListener('click', function () { s.vyber = s.vyber ? null : []; kresliKalendar(); kresliVyber(); });
  $('vyber-zrusit').addEventListener('click', function () { s.vyber = null; kresliKalendar(); kresliVyber(); });
  function vybranePosty() { return s.posty.filter(function (x) { return s.vyber.indexOf(x.id) >= 0; }); }
  function jedenKlient(zoz) {
    var k = zoz.map(function (x) { return x.klient; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    if (k.length !== 1) { toast('Vyberte posty len jedného klienta.'); return null; }
    return klient(k[0]);
  }
  $('vyber-poslat').addEventListener('click', function () {
    var zoz = vybranePosty(), k = jedenKlient(zoz); if (!k) return;
    posliVybrane(k, zoz, s.mesiac);
  });
  $('vyber-pdf').addEventListener('click', function () {
    var zoz = vybranePosty(), k = jedenKlient(zoz); if (!k) return;
    window.open('/plan/pdf/?klient=' + encodeURIComponent(k.id) + '&m=' + s.mesiac + '&posty=' + zoz.map(function (x) { return x.id; }).join(',') + '&tlac=1', '_blank');
  });
  // pošle vybrané posty klientovi: koncepty a posty na úpravu prepne na U klienta a ukáže okno s odkazom a e-mailom
  function posliVybrane(k, zoz, mesiac) {
    var ids = zoz.map(function (x) { return x.id; });
    var zmenit = zoz.filter(function (x) { return x.stav === 'koncept' || x.stav === 'interna' || x.stav === 'uprava'; }).map(function (x) { return x.id; });
    var krok = zmenit.length ? api('POST', '/api/plan/stav', { klient: k.id, ids: zmenit, stav: 'klient' }) : Promise.resolve();
    return krok.then(function () { return zabezpecKod(k); }).then(function (k2) {
      var url = odkaz(k2, mesiac) + '&posty=' + ids.join(',');
      ukazOdkaz(url, (ids.length === 1 ? 'Post je pripravený pre klienta.' : 'Vybrané posty (' + ids.length + ') sú pripravené pre klienta.') +
        (zmenit.length ? ' Stav: U klienta.' : '') + ' Klient uvidí len ' + (ids.length === 1 ? 'tento post.' : 'tieto posty.'), k2, mesiac, '', ids);
      s.vyber = null; kresliVyber(); kalendar();
    }).catch(function (err) { toast(err.message); });
  }
  $('post-poslat').addEventListener('click', function () {
    var x = s.post; if (!x) return;
    if (fp.text.value !== x.text || fp.datum.value !== x.datum) { toast('Najprv post uložte.'); return; }
    $('dlg-post').close();
    posliVybrane(klient(x.klient), [x], x.datum.slice(0, 7));
  });

  $('novy-post').addEventListener('click', function () {
    var d = dnes(); otvorPost(null, d.slice(0, 7) === s.mesiac ? d : s.mesiac + '-01');
  });

  // presun potiahnutím
  var tahany = null;
  $('kal').addEventListener('dragstart', function (e) {
    var b = e.target.closest('[data-post]'); if (!b) return;
    tahany = b.dataset.post; b.classList.add('tahany');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tahany);
  });
  $('kal').addEventListener('dragend', function (e) { var b = e.target.closest('[data-post]'); if (b) b.classList.remove('tahany'); });
  $('kal').addEventListener('dragover', function (e) {
    var den = e.target.closest('[data-datum]'); if (!den || !tahany) return;
    e.preventDefault(); document.querySelectorAll('.p-den.ciel').forEach(function (x) { if (x !== den) x.classList.remove('ciel'); }); den.classList.add('ciel');
  });
  $('kal').addEventListener('dragleave', function (e) { var den = e.target.closest('[data-datum]'); if (den && !den.contains(e.relatedTarget)) den.classList.remove('ciel'); });
  $('kal').addEventListener('drop', function (e) {
    var den = e.target.closest('[data-datum]'); if (!den || !tahany) return;
    e.preventDefault(); den.classList.remove('ciel');
    var x = s.posty.filter(function (p) { return p.id === tahany; })[0]; tahany = null;
    if (!x || x.datum === den.dataset.datum) return;
    var novy = Object.assign({}, x, { datum: den.dataset.datum });
    x.datum = novy.datum; kresliKalendar();
    api('PUT', '/api/plan/posty?klient=' + encodeURIComponent(x.klient) + '&id=' + encodeURIComponent(x.id), novy)
      .then(function () { toast('Presunuté na ' + den.dataset.datum.split('-').reverse().join('.') + '.'); kalendar(); })
      .catch(function (err) { toast(err.message); kalendar(); });
  });

  // ---------- dialóg postu ----------
  var fp = $('f-post');
  function sieteKlienta(k, vybrane) {
    var mozne = Object.keys(SIETE);
    $('post-siete').innerHTML = mozne.map(function (n) {
      var ucet = k ? k.kanaly.filter(function (c) { return c.siet === n; }).map(function (c) { return c.nazov; }).filter(Boolean).join(', ') : '';
      return '<label><input type="checkbox" name="siet" value="' + n + '"' + (vybrane.indexOf(n) >= 0 ? ' checked' : '') + '> ' + SIETE[n] +
        (ucet ? '<small style="color:var(--seda)">' + esc(ucet) + '</small>' : '') + '</label>';
    }).join('');
  }
  function kampaneKlienta(k, vybrana) {
    fp.kampan.innerHTML = moznosti(k ? k.kampane.filter(function (c) { return !c.archiv || c.id === vybrana; }) : [], vybrana, 'Bez kampane');
  }
  function znaky() { var n = fp.text.value.length; $('post-znaky').textContent = n + ' znakov' + (n > 2200 ? ', Instagram zobrazí najviac 2 200' : ''); }
  fp.text.addEventListener('input', function () { znaky(); kresliNahlad(); });
  function bezHashtagov(t) {
    return t.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '$1').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  function fbBlok() {
    var fb = vybraneSiete().indexOf('fb') >= 0, ine = vybraneSiete().some(function (n) { return n !== 'fb'; });
    $('fb-blok').hidden = !(fb && ine);
    var on = fb && $('fb-iny').checked;
    $('fb-text-wrap').hidden = !on || !ine;
    $('text-lbl').textContent = on && ine ? 'Text postu (Instagram' + (vybraneSiete().length > 2 ? ' a ostatné siete' : '') + ')' : 'Text postu';
  }
  $('fb-iny').addEventListener('change', function () {
    if ($('fb-iny').checked && !fp.text_fb.value.trim()) fp.text_fb.value = bezHashtagov(fp.text.value);
    fbBlok(); kresliNahlad(); if ($('fb-iny').checked) fp.text_fb.focus();
  });
  fp.text_fb.addEventListener('input', kresliNahlad);
  $('fb-bez-hash').addEventListener('click', function () {
    if (fp.text_fb.value.trim() && !confirm('Prepísať text pre Facebook textom z Instagramu bez hashtagov?')) return;
    fp.text_fb.value = bezHashtagov(fp.text.value); kresliNahlad();
  });
  function textFb() { return !$('fb-blok').hidden && $('fb-iny').checked ? fp.text_fb.value : ''; }
  fp.typ.addEventListener('change', kresliNahlad);
  $('post-siete').addEventListener('change', function () { fbBlok(); kresliNahlad(); });
  fp.klient.addEventListener('change', function () {
    var k = klient(fp.klient.value);
    kampaneKlienta(k, '');
    sieteKlienta(k, k ? k.kanaly.map(function (c) { return c.siet; }) : ['ig', 'fb']);
    fbBlok();
    if (s.media.length && !confirm('Vizuály sa nahrávajú ku klientovi. Pri zmene klienta ich treba nahrať znova. Pokračovať?')) return;
    s.media = []; kresliMedia(); kresliNahlad();
  });

  function otvorPost(x, datum) {
    if (!s.klienti.length) { toast('Najprv pridajte klienta v časti Klienti a kampane.'); location.hash = 'klienti'; return; }
    s.post = x || null; s.dlg = (s.dlg || 0) + 1; s.kpin = null; s.kcit = ''; s.skusil = false; s.nahladIdx = 0; s.nahladCely = false; s.nahladFoto = false;
    var kid = x ? x.klient : ($('f-klient').value || (s.klienti.length === 1 ? s.klienti[0].id : ''));
    var k = klient(kid);
    fp.reset();
    fp.klient.innerHTML = moznosti(s.klienti, kid, kid ? '' : 'Vyberte klienta');
    fp.klient.disabled = !!x;
    kampaneKlienta(k, x ? x.kampan : $('f-kampan').value);
    sieteKlienta(k, x ? x.kanaly : (k && k.kanaly.length ? k.kanaly.map(function (c) { return c.siet; }) : ['ig', 'fb']));
    fp.datum.value = x ? x.datum : datum;
    fp.cas.value = x ? x.cas : '';
    fp.typ.value = x ? x.typ : 'post';
    fp.nazov.value = x ? x.nazov : '';
    fp.text.value = x ? x.text : '';
    fp.text_fb.value = x ? x.text_fb || '' : '';
    $('fb-iny').checked = !!(x && x.text_fb);
    fp.poznamka.value = x ? x.poznamka : '';
    fp.stav.value = x ? x.stav : 'koncept';
    kresliKomentare(); kresliPub();
    $('post-titul').textContent = x ? 'Upraviť post' : 'Nový post';
    $('post-stav').textContent = STAVY[x ? x.stav : 'koncept'];
    $('post-info').textContent = x ? 'Pripravil(a) ' + x.autor + ', naposledy upravil(a) ' + x.upravil + ' ' + kedy(x.upravene) + '.' : '';
    $('post-zmazat').hidden = !x;
    $('post-poslat').hidden = !x;
    s.media = x && x.media ? x.media.slice() : []; s.nahrava = 0; kresliMedia();
    znaky(); fbBlok(); kresliNahlad(); ukazKontrolu();
    $('dlg-post').showModal();
    (x ? fp.text : (kid ? fp.text : fp.klient)).focus();
  }
  $('post-zrusit').addEventListener('click', function () { $('dlg-post').close(); });
  $('dlg-post').addEventListener('close', function () { s.post = null; s.dlg = (s.dlg || 0) + 1; s.nahrava = 0; $('nahlad').innerHTML = ''; });
  // ---------- emoji ----------
  var EMOJI = {
    'Časté': '😊 😍 🥰 😂 🤩 😎 🙌 👏 👍 🔥 ✨ 💥 🎉 🎬 🍿 🎟️ 📽️ ❤️ 💛 💚 💙 🖤 🤍 ⭐ 🌟 ✅ 👉 👇 📍 📅 ⏰ 🎁 🛒 💸 📣 📸 🎥 🎶 🏆 💯',
    'Tváre': '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😜 🤪 😎 🤓 🧐 🤔 🤫 🤭 😏 😌 😴 🥳 🤯 😱 😳 🥺 😢 😭 😤 😡 🤗 🙃 😬',
    'Ruky a ľudia': '👋 🤚 ✋ 👌 🤌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 👏 🙌 👐 🤲 🙏 💪 👀 👶 👧 👦 👩 👨 👵 👴 👪 💃 🕺 🧑‍💻 🧑‍🍳 🧑‍🎨',
    'Srdcia': '❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ❤️‍🔥 🫶',
    'Príroda a jedlo': '🌸 🌷 🌹 🌻 🌼 🍀 🌿 🍁 🍂 ❄️ ☀️ 🌈 🌙 ⭐ 🌊 🎄 🌲 🐶 🐱 🦊 🐻 🍎 🍓 🍒 🍋 🍉 🥑 🍕 🍔 🍟 🍦 🍩 🍰 🎂 🍫 ☕ 🍷 🥂 🍾 🍸',
    'Predmety': '🎁 🎈 🎉 🎊 🎄 🎃 🛍️ 🛒 💳 💰 📦 📱 💻 📸 🎥 🎬 🎤 🎧 🎵 🎶 📚 ✏️ 📝 📌 📍 📅 ⏰ 🔔 💡 🔑 🏠 🚗 ✈️ 🏖️ ⚽ 🏆 🥇 👗 👟 💄',
    'Symboly': '✅ ☑️ ✔️ ❌ ❗ ❓ ⚠️ ➡️ ⬅️ ⬆️ ⬇️ ↗️ 🔝 🆕 🆓 🔥 ✨ 💥 💫 ⚡ 💯 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🔶 🔷 ▶️ ⏩ 🔁 ➕ ➖ 💬 📢 📣',
  };
  var emojiCiel = null;
  function kresliEmoji(kat) {
    $('emoji-tabs').innerHTML = Object.keys(EMOJI).map(function (k) { return '<button type="button" data-kat="' + esc(k) + '"' + (k === kat ? ' aria-pressed="true"' : '') + '>' + esc(k) + '</button>'; }).join('');
    $('emoji-grid').innerHTML = EMOJI[kat].split(' ').map(function (e) { return '<button type="button" data-e="' + e + '">' + e + '</button>'; }).join('');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-emoji]');
    if (b) {
      e.preventDefault();
      var p = $('emoji-panel');
      if (!p.hidden && emojiCiel === fp[b.dataset.emoji]) { p.hidden = true; return; }
      emojiCiel = fp[b.dataset.emoji]; kresliEmoji('Časté');
      // panel musí byť v otvorenom dialógu, inak by bol pod ním
      $('dlg-post').appendChild(p); p.hidden = false;
      var r = b.getBoundingClientRect(), dr = $('dlg-post').getBoundingClientRect();
      p.style.top = Math.max(8, r.top - dr.top - p.offsetHeight - 6 + $('dlg-post').scrollTop) + 'px';
      p.style.left = Math.max(8, Math.min(r.right - dr.left - p.offsetWidth, dr.width - p.offsetWidth - 8)) + 'px';
      return;
    }
    var k = e.target.closest('[data-kat]');
    if (k) { kresliEmoji(k.dataset.kat); return; }
    var em = e.target.closest('[data-e]');
    if (em && emojiCiel) {
      var t = emojiCiel, a = t.selectionStart, z = t.selectionEnd;
      t.value = t.value.slice(0, a) + em.dataset.e + t.value.slice(z);
      t.selectionStart = t.selectionEnd = a + em.dataset.e.length;
      t.dispatchEvent(new Event('input', { bubbles: true })); t.focus();
      return;
    }
    if (!e.target.closest('#emoji-panel')) $('emoji-panel').hidden = true;
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('emoji-panel').hidden) { e.preventDefault(); e.stopPropagation(); $('emoji-panel').hidden = true; } }, true);

  // ---------- kontrola vyplnenia ----------
  function kontrolaPostu() {
    var chyby = [], pozor = [], siete = vybraneSiete(), typ = fp.typ.value, m = s.media, text = fp.text.value;
    var videa = m.filter(jeVideo).length, fotky = m.length - videa, ig = siete.indexOf('ig') >= 0, fb = siete.indexOf('fb') >= 0;
    if (!fp.klient.value) chyby.push(['klient', 'Vyberte klienta.']);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fp.datum.value)) chyby.push(['datum', 'Zadajte dátum zverejnenia.']);
    if (!siete.length) chyby.push(['siete', 'Zaškrtnite aspoň jednu sieť.']);
    if (typ === 'text' && !text.trim()) chyby.push(['text', 'Post typu Len text potrebuje text.']);
    if (!$('fb-blok').hidden && $('fb-iny').checked && !fp.text_fb.value.trim()) chyby.push(['text_fb', 'Doplňte text pre Facebook, alebo zrušte zaškrtnutie „Iný text pre Facebook“.']);
    if (s.nahrava) chyby.push(['media', 'Počkajte, kým sa nahrajú všetky vizuály.']);
    if (fp.cas.value && !/^\d{2}:\d{2}$/.test(fp.cas.value)) chyby.push(['cas', 'Čas zadajte vo formáte hh:mm.']);
    // upozornenia: post sa dá uložiť, ale nezverejní sa alebo nebude vyzerať dobre
    if (typ !== 'text' && !m.length) pozor.push('Chýba vizuál.' + (ig ? ' Bez neho sa post na Instagram nezverejní.' : ''));
    if (typ === 'text' && ig) pozor.push('Instagram nedovoľuje post bez vizuálu. Zmeňte typ alebo odškrtnite Instagram.');
    if (typ === 'karusel' && m.length === 1) pozor.push('Karusel potrebuje aspoň 2 vizuály. S jedným vizuálom zvoľte typ Post.');
    if (typ !== 'karusel' && typ !== 'story' && m.length > 1) pozor.push('Máte ' + m.length + ' vizuály, zvoľte typ Karusel.');
    if ((typ === 'reels' || typ === 'video') && m.length && !videa) pozor.push('Typ ' + (typ === 'reels' ? 'Reels' : 'Video') + ' potrebuje video, nahrané sú len obrázky.');
    if (typ === 'post' && m.length === 1 && videa) pozor.push('Nahrané je video, zvoľte typ Reels alebo Video.');
    if (ig && m.length > 10) pozor.push('Instagram karusel má najviac 10 vizuálov, teraz ich je ' + m.length + '.');
    if (ig && text.length > 2200) pozor.push('Text pre Instagram má ' + text.length + ' znakov, Instagram dovolí najviac 2 200.');
    var hash = (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
    if (ig && hash > 30) pozor.push('Text má ' + hash + ' hashtagov, Instagram dovolí najviac 30.');
    if (typ === 'story' && m.length > 1) pozor.push('Story sa zverejňuje s jedným vizuálom. Pre viac vizuálov pridajte viac Story postov.');
    if (typ === 'story' && fb) pozor.push('Facebook Story sa automaticky nezverejní, treba ju dať ručne.');
    if (fb && videa && fotky) pozor.push('Facebook nespojí video a fotky do jedného postu.');
    if ((ig || fb) && !fp.cas.value) pozor.push('Bez času sa post nedá naplánovať na automatické zverejnenie.');
    if (fp.datum.value && fp.datum.value < dnes() && (!s.post || s.post.stav !== 'zverejnene')) pozor.push('Dátum je v minulosti.');
    return { chyby: chyby, pozor: pozor };
  }
  function ukazKontrolu() {
    var k = kontrolaPostu();
    Array.prototype.forEach.call(fp.querySelectorAll('.p-err'), function (el) { el.remove(); });
    Array.prototype.forEach.call(fp.querySelectorAll('.zle'), function (el) { el.classList.remove('zle'); el.removeAttribute('aria-invalid'); });
    if (s.skusil) k.chyby.forEach(function (c) {
      var pole = c[0] === 'siete' ? $('post-siete') : c[0] === 'media' ? $('post-media') : fp[c[0]];
      if (!pole) return;
      var obal = pole.closest('.e-f') || pole.parentNode;
      if (pole.tagName === 'INPUT' || pole.tagName === 'SELECT' || pole.tagName === 'TEXTAREA') { pole.classList.add('zle'); pole.setAttribute('aria-invalid', 'true'); }
      obal.insertAdjacentHTML('beforeend', '<span class="p-err">' + esc(c[1]) + '</span>');
    });
    $('post-kontrola').hidden = !k.pozor.length;
    $('post-kontrola').innerHTML = k.pozor.length ? '<b>Skontrolujte</b><ul>' + k.pozor.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '';
    return k;
  }
  fp.addEventListener('input', function () { ukazKontrolu(); });
  fp.addEventListener('change', function () { ukazKontrolu(); });

  fp.addEventListener('submit', function (e) {
    e.preventDefault();
    var x = s.post;
    var data = {
      klient: fp.klient.value, kampan: fp.kampan.value, datum: fp.datum.value, cas: fp.cas.value, typ: fp.typ.value,
      kanaly: Array.prototype.map.call(fp.querySelectorAll('[name="siet"]:checked'), function (i) { return i.value; }),
      nazov: fp.nazov.value, text: fp.text.value, text_fb: textFb(), poznamka: fp.poznamka.value,
    };
    if (!x) data.stav = fp.stav.value;
    s.skusil = true;
    var kon = ukazKontrolu();
    if (kon.chyby.length) {
      toast(kon.chyby.length === 1 ? kon.chyby[0][1] : 'Opravte ' + kon.chyby.length + ' označené polia.');
      var prve = fp.querySelector('.zle') || fp.querySelector('.p-err'); if (prve) { prve.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (prve.focus) prve.focus(); }
      return;
    }
    data.media = s.media.slice();
    var req = x
      ? api('PUT', '/api/plan/posty?klient=' + encodeURIComponent(x.klient) + '&id=' + encodeURIComponent(x.id), Object.assign(data, { upravene: x.upravene }))
      : api('POST', '/api/plan/posty', data);
    $('post-ulozit').disabled = true;
    req.then(function (j) {
      $('dlg-post').close(); toast('Uložené.');
      var m = j.post.datum.slice(0, 7);
      if (m !== s.mesiac) { nastavMesiac(m); }
      kalendar();
    }).catch(function (err) { toast(err.message); }).then(function () { $('post-ulozit').disabled = false; });
  });
  $('post-zmazat').addEventListener('click', function () {
    var x = s.post; if (!x || !confirm('Zmazať tento post?')) return;
    api('DELETE', '/api/plan/posty?klient=' + encodeURIComponent(x.klient) + '&id=' + encodeURIComponent(x.id))
      .then(function () { $('dlg-post').close(); toast('Post je zmazaný.'); kalendar(); })
      .catch(function (err) { toast(err.message); });
  });

  // ---------- stav a komentáre ----------
  fp.stav.addEventListener('change', function () {
    var x = s.post, st = fp.stav.value;
    $('post-stav').textContent = STAVY[st];
    if (!x) return;
    api('POST', '/api/plan/stav', { klient: x.klient, ids: [x.id], stav: st }).then(function (j) {
      if (j.posty[0]) { x.stav = j.posty[0].stav; x.historia = j.posty[0].historia; x.komentare = j.posty[0].komentare; }
      if (j.posty[0]) { if (j.posty[0].publikovanie) x.publikovanie = j.posty[0].publikovanie; else delete x.publikovanie; }
      toast('Stav: ' + STAVY[st] + '.'); kresliKomentare(); kresliPub(); kresliKalendar();
    }).catch(function (err) { toast(err.message); fp.stav.value = x.stav; $('post-stav').textContent = STAVY[x.stav]; });
  });
  function kresliPub() {
    var x = s.post, el = $('post-pub');
    var meta = x && x.kanaly.some(function (n) { return n === 'ig' || n === 'fb'; });
    el.hidden = !x || !meta || (x.stav !== 'schvalene' && !x.publikovanie);
    if (el.hidden) return;
    var pub = x.publikovanie, st = pubStav(x);
    var html = '';
    if (!pub) {
      html = '<p class="e-hint" style="margin:0">' + (x.cas ? 'Post je schválený. Naplánujte ho a ' + esc(x.datum.split('-').reverse().join('.')) + ' o ' + esc(x.cas) + ' sa sám zverejní na ' +
        x.kanaly.filter(function (n) { return n === 'ig' || n === 'fb'; }).map(function (n) { return SIETE[n]; }).join(' a ') + '.' : 'Na naplánovanie doplňte čas a uložte post.') +
        (x.kanaly.some(function (n) { return n === 'tiktok' || n === 'linkedin'; }) ? ' TikTok a LinkedIn treba zatiaľ zverejniť ručne.' : '') + '</p>';
    } else {
      html = '<ul class="p-pub-siete">' + Object.keys(pub.siete).map(function (n) {
        var z = pub.siete[n];
        var t = { caka: 'naplánované na ' + kedy(pub.cas_utc), spracuva: 'zverejňuje sa…', hotovo: 'zverejnené', chyba: 'nepodarilo sa' }[z.stav];
        return '<li class="' + z.stav + '"><b>' + SIETE[n] + ':</b> ' + t + (z.odkaz ? ' <a href="' + esc(z.odkaz) + '" target="_blank" rel="noopener">otvoriť príspevok</a>' : '') +
          (z.chyba ? '<br><small>' + esc(z.chyba) + '</small>' : '') + '</li>';
      }).join('') + '</ul>';
    }
    $('pub-info').innerHTML = html;
    var mozno = x.stav === 'schvalene' && (!pub || st === 'chyba' && Object.keys(pub.siete).every(function (n) { return pub.siete[n].stav !== 'hotovo'; }));
    $('pub-naplanovat').hidden = !mozno || !x.cas;
    $('pub-teraz').hidden = !mozno;
    $('pub-zrusit').hidden = st !== 'caka';
  }
  function pub(akcia) {
    var x = s.post; if (!x) return;
    if (akcia === 'teraz' && !confirm('Zverejniť tento post hneď teraz?')) return;
    var b = akcia === 'zrusit' ? { zrusit: true } : akcia === 'teraz' ? { teraz: true } : {};
    if (x.publikovanie && akcia !== 'zrusit') b.znova = true;
    ['pub-naplanovat', 'pub-teraz', 'pub-zrusit'].forEach(function (id) { $(id).disabled = true; });
    api('POST', '/api/plan/naplanovat?klient=' + encodeURIComponent(x.klient) + '&id=' + encodeURIComponent(x.id), b).then(function (j) {
      x = s.post = j.post; s.posty = s.posty.map(function (p) { return p.id === x.id ? x : p; });
      fp.stav.value = x.stav; $('post-stav').textContent = STAVY[x.stav];
      kresliPub(); kresliKomentare(); kresliKalendar();
      toast(akcia === 'zrusit' ? 'Naplánovanie je zrušené.' : akcia === 'teraz' ? (pubStav(x) === 'hotovo' ? 'Zverejnené.' : pubStav(x) === 'chyba' ? 'Zverejnenie zlyhalo, pozrite chybu.' : 'Zverejňuje sa, video môže trvať pár minút.') : 'Naplánované.');
    }).catch(function (err) {
      var msg = err.status === 502 || err.status === 504 ? 'Zverejňovanie trvá dlhšie. Beží ďalej na pozadí, o pár minút otvorte post znova.' : err.message;
      toast(msg);
      var c = document.createElement('p'); c.className = 'e-hint p-pub-chyba'; c.textContent = msg; $('pub-info').appendChild(c);
    }).then(function () {
      ['pub-naplanovat', 'pub-teraz', 'pub-zrusit'].forEach(function (id) { $(id).disabled = false; });
    });
  }
  $('pub-naplanovat').addEventListener('click', function () { pub('naplanovat'); });
  $('pub-teraz').addEventListener('click', function () { pub('teraz'); });
  $('pub-zrusit').addEventListener('click', function () { pub('zrusit'); });
  function kresliKomentare() {
    var x = s.post;
    $('post-kom-obal').hidden = !x;
    if (!x) return;
    var kom = x.komentare || [];
    $('post-kom').innerHTML = kom.length ? kom.map(function (k, ki) {
      return '<div class="p-k ' + (k.strana === 'klient' ? 'klient' : k.interny ? 'interny' : 'tim') + '"><div>' + (k.miesto ? '<span class="p-pin-c">' + (ki + 1) + '</span>' : '') + '<b>' + esc(k.meno) + '</b>' +
        '<small>' + (k.strana === 'klient' ? 'klient · ' : k.interny ? 'len pre tím · ' : '') + esc(kedy(k.cas)) + (k.miesto ? ' · vizuál ' + (k.miesto.m + 1) : '') + '</small>' +
        (k.strana !== 'klient' ? '<button type="button" class="p-x" data-zmaz-kom="' + esc(k.id) + '" aria-label="Zmazať komentár">×</button>' : '') +
        '</div>' + (k.citat ? '<q>' + esc(k.citat) + '</q>' : '') + '<p>' + esc(k.text) + '</p></div>';
    }).join('') : '<p class="e-hint" style="margin:0">Zatiaľ bez komentárov.</p>';
    kresliKomChips();
    $('kom-interny').checked = x.stav === 'koncept' || x.stav === 'interna';
    $('post-hist').innerHTML = (x.historia || []).slice().reverse().map(function (h) {
      return '<li><small>' + esc(kedy(h.cas)) + '</small> ' + esc(h.kto) + ': ' + esc(h.co) + '</li>';
    }).join('');
  }
  function poKomentari(j) {
    var x = s.post; if (!x || x.id !== j.post.id) return;
    x.komentare = j.post.komentare; s.kpin = null; s.kcit = ''; kresliKomentare(); kresliMedia();
    s.posty = s.posty.map(function (p) { return p.id === x.id ? Object.assign(p, { komentare: j.post.komentare }) : p; });
    kresliKalendar();
  }
  $('kom-pridat').addEventListener('click', function () {
    var x = s.post, text = $('kom-text').value.trim(); if (!x) return;
    if (!text) { toast('Napíšte komentár.'); $('kom-text').focus(); return; }
    api('POST', '/api/plan/komentar?klient=' + encodeURIComponent(x.klient) + '&id=' + encodeURIComponent(x.id), { text: text, interny: $('kom-interny').checked, miesto: s.kpin || undefined, citat: s.kcit || undefined })
      .then(function (j) { $('kom-text').value = ''; poKomentari(j); }).catch(function (err) { toast(err.message); });
  });
  function kresliKomChips() {
    var c = '';
    if (s.kpin) c += '<span class="p-chip">📍 Miesto vo vizuáli ' + (s.kpin.m + 1) + ' <button type="button" data-zrus-k="kpin" aria-label="Zrušiť miesto">×</button></span>';
    if (s.kcit) c += '<span class="p-chip">„' + esc(s.kcit.length > 60 ? s.kcit.slice(0, 60) + '…' : s.kcit) + '“ <button type="button" data-zrus-k="kcit" aria-label="Zrušiť citát">×</button></span>';
    $('kom-chips').innerHTML = c;
  }
  $('kom-chips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-zrus-k]'); if (!b) return;
    s[b.dataset.zrusK] = b.dataset.zrusK === 'kpin' ? null : ''; kresliKomChips(); kresliMedia();
  });
  function citatZTextu(e) {
    var t = e && e.target && e.target.name === 'text_fb' ? fp.text_fb : fp.text; if (!s.post) return;
    var v = t.value.slice(t.selectionStart, t.selectionEnd).trim();
    if (v) { s.kcit = v.slice(0, 300); kresliKomChips(); }
  }
  fp.text.addEventListener('mouseup', citatZTextu);
  fp.text.addEventListener('keyup', function (e) { if (e.shiftKey) citatZTextu(e); });
  fp.text_fb.addEventListener('mouseup', citatZTextu);
  fp.text_fb.addEventListener('keyup', function (e) { if (e.shiftKey) citatZTextu(e); });
  $('post-kom').addEventListener('click', function (e) {
    var b = e.target.closest('[data-zmaz-kom]'), x = s.post; if (!b || !x || !confirm('Zmazať komentár?')) return;
    api('DELETE', '/api/plan/komentar?klient=' + encodeURIComponent(x.klient) + '&id=' + encodeURIComponent(x.id) + '&k=' + encodeURIComponent(b.dataset.zmazKom))
      .then(poKomentari).catch(function (err) { toast(err.message); });
  });

  // ---------- odkaz pre klienta a poslanie na schválenie ----------
  function odkaz(k, mesiac, kampanId) {
    return location.origin + '/plan/' + k.kod + '/' + (mesiac ? '?m=' + mesiac + (kampanId ? '&kampan=' + encodeURIComponent(kampanId) : '') : '');
  }
  function zabezpecKod(k) {
    if (k.kod) return Promise.resolve(k);
    return api('POST', '/api/plan/odkaz?klient=' + encodeURIComponent(k.id)).then(function (j) {
      s.klienti = s.klienti.map(function (x) { return x.id === k.id ? j.klient : x; }); return j.klient;
    });
  }
  function ukazOdkaz(url, info, k, mesiac, kampanId, posty) {
    $('odkaz-info').textContent = info; $('odkaz-url').value = url; $('odkaz-otvorit').href = url;
    var ko = k ? (k.kontakty || []).filter(function (o) { return o.email; }) : [];
    s.odkazPre = k ? { klient: k.id, mesiac: mesiac || '', kampan: kampanId || '', posty: posty || [] } : null;
    $('odkaz-mail').hidden = !k;
    $('odkaz-komu').innerHTML = ko.length ? ko.map(function (o) {
      return '<label><input type="checkbox" value="' + esc(o.id) + '" checked> ' + esc(o.meno || o.email) + (o.meno ? ' <small>' + esc(o.email) + '</small>' : '') + '</label>';
    }).join('') : '<p class="e-hint" style="margin:0">Klient nemá kontaktné osoby. Pridajte ich v časti <a href="#klienti">Klienti a kampane</a>.</p>';
    $('odkaz-poslat').hidden = !ko.length; $('odkaz-sprava').parentNode.hidden = !ko.length; $('odkaz-sprava').value = '';
    $('dlg-odkaz').showModal(); $('odkaz-url').select();
  }
  function kopiruj(t) {
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Odkaz je skopírovaný.'); })
      .catch(function () { toast('Označte odkaz a skopírujte ho ručne.'); });
  }
  $('odkaz-kopirovat').addEventListener('click', function () { kopiruj($('odkaz-url').value); });
  $('odkaz-komu').addEventListener('click', function (e) { if (e.target.closest('a')) $('dlg-odkaz').close(); });
  $('odkaz-poslat').addEventListener('click', function () {
    var komu = Array.prototype.map.call($('odkaz-komu').querySelectorAll('input:checked'), function (i) { return i.value; });
    if (!komu.length) { toast('Vyberte, komu poslať e-mail.'); return; }
    var b = $('odkaz-poslat'); b.disabled = true;
    api('POST', '/api/plan/poslat-mail', Object.assign({ komu: komu, sprava: $('odkaz-sprava').value }, s.odkazPre)).then(function (j) {
      var ok = j.vysledok.filter(function (v) { return v.ok; }), zle = j.vysledok.filter(function (v) { return !v.ok; });
      if (!zle.length) { $('dlg-odkaz').close(); toast('E-mail odišiel: ' + ok.map(function (v) { return v.email; }).join(', ') + '.'); }
      else toast('Neodišlo na ' + zle.map(function (v) { return v.email; }).join(', ') + '. ' + zle[0].chyba);
    }).catch(function (err) { toast(err.message); }).then(function () { b.disabled = false; });
  });
  $('poslat').addEventListener('click', function () {
    var k = klient($('f-klient').value);
    if (!k) { toast('Najprv vo filtri vyberte klienta.'); $('f-klient').focus(); return; }
    var fc = $('f-kampan').value, c = kampan(k, fc);
    var na = s.posty.filter(function (x) { return x.klient === k.id && (!fc || x.kampan === fc) && (x.stav === 'koncept' || x.stav === 'interna'); });
    var popis = $('m-nazov').textContent + (c ? ', ' + c.nazov : '');
    var krok = Promise.resolve(0);
    if (na.length) {
      if (!confirm('Poslať klientovi ' + k.nazov + ' na schválenie ' + postov(na.length) + ' (' + popis + ')?')) return;
      krok = api('POST', '/api/plan/stav', { klient: k.id, ids: na.map(function (x) { return x.id; }), stav: 'klient' }).then(function (j) { return j.posty.length; });
    }
    krok.then(function (n) {
      return zabezpecKod(k).then(function (k2) {
        ukazOdkaz(odkaz(k2, s.mesiac, fc), (n ? 'Poslané na schválenie: ' + postov(n) + '. ' : 'Nie sú tu žiadne nové koncepty, posielam odkaz na plán. ') +
          'Pošlite klientovi e-mail alebo tento odkaz, otvorí sa na ' + popis + '.', k2, s.mesiac, fc);
        kalendar();
      });
    }).catch(function (err) { toast(err.message); });
  });

  // ---------- vizuály ----------
  function zmensi(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return Promise.resolve(file);
    return new Promise(function (ok) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, MAX_STRANA / Math.max(w, h));
        URL.revokeObjectURL(url);
        // Instagram cez API berie len JPG, preto PNG a WebP vždy prevedieme
        if (k === 1 && file.type === 'image/jpeg' && file.size <= 1.5 * 1024 * 1024) return ok(file);
        var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) { ok(b && (b.size < file.size || file.type !== 'image/jpeg') ? b : file); }, 'image/jpeg', 0.9);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ok(file); };
      img.src = url;
    });
  }
  function pripona(f) {
    var t = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }[f.type];
    if (t) return t;
    var m = /\.([a-z0-9]+)$/i.exec(f.name || ''), e = m ? m[1].toLowerCase() : '';
    return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'webm', 'mov'].indexOf(e) >= 0 ? e : null;
  }
  function nahraj(kid, blob, ext, priebeh) {
    var nazov = nahodne(8) + '.' + ext, spolu = Math.max(1, Math.ceil(blob.size / KUS)), i = 0;
    var dalsi = function () {
      if (i >= spolu) return Promise.resolve('/api/plan/subor/' + kid + '/' + nazov);
      var cast = blob.slice(i * KUS, Math.min(blob.size, (i + 1) * KUS));
      return api('PUT', '/api/plan/subor?klient=' + encodeURIComponent(kid) + '&nazov=' + nazov + '&cast=' + i + '&spolu=' + spolu + '&velkost=' + blob.size, cast)
        .then(function () { i++; priebeh(Math.round(i / spolu * 100)); return dalsi(); });
    };
    return dalsi();
  }
  function kresliMedia(percent) {
    $('post-media').innerHTML = s.media.map(function (f, i) {
      return '<div class="p-m"><span class="p-m-n">' + (i + 1) + '</span>' +
        (jeVideo(f) ? '<video src="' + esc(f) + '#t=0.1" muted preload="metadata"></video>' : '<img src="' + esc(f) + '" alt="" data-pin="' + i + '" draggable="false">' +
          (s.post ? (s.post.komentare || []).map(function (k, ki) { return k.miesto && k.miesto.m === i && s.post.media[i] === f ? '<span class="p-pin" style="left:' + k.miesto.x + '%;top:' + k.miesto.y + '%">' + (ki + 1) + '</span>' : ''; }).join('') : '') +
          (s.kpin && s.kpin.m === i ? '<span class="p-pin novy" style="left:' + s.kpin.x + '%;top:' + s.kpin.y + '%">+</span>' : '')) +
        '<div class="p-m-btns">' + (i ? '<button type="button" data-m="vlavo" data-i="' + i + '" aria-label="Posunúť dopredu">←</button>' : '') +
        (i < s.media.length - 1 ? '<button type="button" data-m="vpravo" data-i="' + i + '" aria-label="Posunúť dozadu">→</button>' : '') +
        '<button type="button" data-m="zmaz" data-i="' + i + '" aria-label="Odstrániť">×</button></div></div>';
    }).join('') + (s.nahrava ? '<div class="p-m nahrava">Nahrávam ' + s.nahrava + '…<br>' + (percent || 0) + ' %</div>' : '');
  }
  $('post-media').addEventListener('click', function (e) {
    var img = e.target.closest('img[data-pin]');
    if (img && s.post) {
      var r = img.getBoundingClientRect();
      s.kpin = { m: Number(img.dataset.pin), x: Math.round((e.clientX - r.left) / r.width * 1000) / 10, y: Math.round((e.clientY - r.top) / r.height * 1000) / 10 };
      kresliMedia(); kresliKomChips(); $('kom-text').focus(); return;
    }
    var b = e.target.closest('[data-m]'); if (!b) return;
    var i = Number(b.dataset.i), m = s.media;
    if (b.dataset.m === 'zmaz') m.splice(i, 1);
    if (b.dataset.m === 'vlavo') m.splice(i - 1, 0, m.splice(i, 1)[0]);
    if (b.dataset.m === 'vpravo') m.splice(i + 1, 0, m.splice(i, 1)[0]);
    kresliMedia(); kresliNahlad();
  });
  $('post-subory').addEventListener('change', function () {
    var kid = fp.klient.value, zoznam = Array.prototype.slice.call(this.files || []);
    this.value = '';
    if (!kid) { toast('Najprv vyberte klienta.'); return; }
    zoznam = zoznam.filter(function (f) { if (pripona(f)) return true; toast(f.name + ' nie je obrázok ani video.'); return false; });
    zoznam = zoznam.filter(function (f) { if (f.size <= 200 * 1024 * 1024) return true; toast(f.name + ' je väčší ako 200 MB.'); return false; });
    if (s.media.length + s.nahrava + zoznam.length > 20) { toast('Jeden post môže mať najviac 20 vizuálov.'); zoznam = zoznam.slice(0, Math.max(0, 20 - s.media.length - s.nahrava)); }
    if (!zoznam.length) return;
    s.nahrava += zoznam.length; kresliMedia(0);
    var poradie = Promise.resolve(), dlg = s.dlg;
    zoznam.forEach(function (f) {
      poradie = poradie.then(function () {
        return zmensi(f).then(function (b) {
          return nahraj(kid, b, b === f ? pripona(f) : 'jpg', function (p) { if (s.dlg === dlg) kresliMedia(p); });
        }).then(function (cesta) {
          if (s.dlg === dlg && $('dlg-post').open) { s.media.push(cesta); if (s.media.length > 1 && fp.typ.value === 'post') fp.typ.value = 'karusel'; if (jeVideo(cesta) && fp.typ.value === 'post') fp.typ.value = 'reels'; }
        }).catch(function (err) { toast('Nahrávanie ' + f.name + ' zlyhalo: ' + err.message); })
          .then(function () { s.nahrava = Math.max(0, s.nahrava - 1); kresliMedia(); kresliNahlad(); });
      });
    });
  });

  // ---------- náhľad ----------
  var IKONY = {
    srdce: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9.3-8.6C1.2 8.6 2.9 5 6.4 5c2 0 3.2 1.1 3.9 2.2h3.4C14.4 6.1 15.6 5 17.6 5c3.5 0 5.2 3.6 3.7 6.4C19 15.6 12 20 12 20z"/></svg>',
    bublina: '<svg viewBox="0 0 24 24"><path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5z"/></svg>',
    lietadlo: '<svg viewBox="0 0 24 24"><path d="M21 4 3 11l7 2 2 7 9-16zM10 13l11-9"/></svg>',
    zalozka: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-5-6 5z"/></svg>',
  };
  function vybraneSiete() { return Array.prototype.map.call(fp.querySelectorAll('[name="siet"]:checked'), function (i) { return i.value; }); }
  function ucet(siet) {
    var k = klient(fp.klient.value);
    var c = k && k.kanaly.filter(function (x) { return x.siet === siet && x.nazov; })[0];
    return c ? c.nazov : (k ? k.nazov : 'Účet klienta');
  }
  function inicialy(t) { return esc(String(t).split(/\s+/).map(function (w) { return w[0] || ''; }).join('').slice(0, 2).toUpperCase()); }
  function medium(f) { return jeVideo(f) ? '<video src="' + esc(f) + '" muted playsinline loop autoplay></video>' : '<img src="' + esc(f) + '" alt="">'; }
  function skrat(t, n, viac) { t = t || ''; return t.length > n && !s.nahladCely ? esc(t.slice(0, n).replace(/\s+\S*$/, '')) + '… <button type="button" class="n-viac">' + viac + '</button>' : esc(t); }
  function idx(m) { var i = Math.max(0, Math.min(s.nahladIdx || 0, m.length - 1)); s.nahladIdx = i; return i; }
  function sipky(i, n) {
    return n > 1 ? (i > 0 ? '<button type="button" class="n-sip vl" data-nsip="-1" aria-label="Predchádzajúci vizuál">‹</button>' : '') +
      (i < n - 1 ? '<button type="button" class="n-sip vp" data-nsip="1" aria-label="Ďalší vizuál">›</button>' : '') : '';
  }
  function nahladIg(typ, text, m) {
    var meno = ucet('ig');
    if (typ === 'story' || typ === 'reels') {
      var vi = typ === 'story' ? idx(m) : 0;
      return '<div class="n-vert">' + (m[vi] ? medium(m[vi]) : '<div class="n-prazdne">Bez vizuálu</div>') +
        (typ === 'story' ? '<div class="n-bar">' + (m.length > 1 ? m.map(function (f, j) { return '<i' + (j <= vi ? ' class="on"' : '') + '></i>'; }).join('') : '<i class="on"></i>') + '</div>' + sipky(vi, m.length) : '') +
        '<div class="n-vert-hd"><span class="n-av">' + inicialy(meno) + '</span><b>' + esc(meno) + '</b></div>' +
        (typ === 'reels' ? '<div class="n-vert-ft"><b>' + esc(meno) + '</b>' + skrat(text, 90, 'viac') + '</div>' : '') + '</div>';
    }
    return '<div class="n"><div class="n-hd"><span class="n-av">' + inicialy(meno) + '</span><b>' + esc(meno) + '</b></div>' +
      (typ === 'text' ? '' : (function () { var i = idx(m); return '<div class="n-med">' + (m[i] ? medium(m[i]) : '<div class="n-prazdne">Bez vizuálu</div>') +
        (m.length > 1 ? '<span class="n-cnt">' + (i + 1) + '/' + m.length + '</span>' : '') + sipky(i, m.length) + '</div>' +
        (m.length > 1 ? '<div class="n-dots">' + m.slice(0, 10).map(function (f, j) { return '<i' + (j === i ? ' class="on"' : '') + '></i>'; }).join('') + '</div>' : ''); })()) +
      '<div class="n-akc">' + IKONY.srdce + IKONY.bublina + IKONY.lietadlo + '<span class="n-save">' + IKONY.zalozka + '</span></div>' +
      '<div class="n-txt"><b>' + esc(meno) + '</b> ' + skrat(text, 125, 'viac') + '</div></div>';
  }
  function nahladFb(typ, text, m, siet) {
    var meno = ucet(siet), li = siet === 'linkedin';
    var obr = '';
    if (m.length === 1) obr = '<div class="n-med ' + (jeVideo(m[0]) && typ !== 'reels' ? 'r169' : typ === 'reels' || typ === 'story' ? 'r916' : '') + '">' + medium(m[0]) + '</div>';
    else if (m.length > 1 && s.nahladFoto) { var fi = idx(m); obr = '<div class="n-med n-foto">' + medium(m[fi]) + '<span class="n-cnt">' + (fi + 1) + '/' + m.length + '</span>' + sipky(fi, m.length) + '<button type="button" class="n-zavri" aria-label="Späť na mriežku">×</button></div>'; }
    else if (m.length > 1) obr = '<div class="n-grid">' + m.slice(0, 4).map(function (f, i) {
      return '<div data-nfoto="' + i + '">' + medium(f) + (i === 3 && m.length > 4 ? '<span class="n-plus">+' + (m.length - 4) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
    return '<div class="n"><div class="n-hd' + (li ? ' n-li-hd' : '') + '"><span class="n-av">' + inicialy(meno) + '</span><span><b>' + esc(meno) + '</b><small>' + (li ? 'Sledovatelia · Teraz' : 'Teraz · Verejné') + '</small></span></div>' +
      '<div class="n-fb-txt">' + skrat(text, li ? 210 : 480, li ? '…viac' : 'Zobraziť viac') + '</div>' + (typ === 'text' ? '' : obr) +
      '<div class="n-fb-akc"><span>' + (li ? 'Páči sa mi to' : 'Páči sa mi to') + '</span><span>Komentovať</span><span>' + (li ? 'Preposlať' : 'Zdieľať') + '</span></div></div>';
  }
  function nahladTt(text, m) {
    var meno = ucet('tiktok');
    return '<div class="n-vert">' + (m[0] ? medium(m[0]) : '<div class="n-prazdne">Bez videa</div>') +
      '<div class="n-vert-ft"><b>@' + esc(meno.replace(/\s+/g, '').toLowerCase()) + '</b>' + skrat(text, 100, 'viac') + '</div></div>';
  }
  function kresliNahlad() {
    if ($('dlg-post').open) setTimeout(ukazKontrolu, 0);
    var siete = vybraneSiete();
    if (siete.indexOf(s.nahladSiet) < 0) s.nahladSiet = siete[0] || '';
    $('nahlad-tabs').innerHTML = siete.map(function (n) {
      return '<button type="button" role="tab" data-siet="' + n + '" aria-selected="' + (n === s.nahladSiet) + '">' + SIETE[n] + '</button>';
    }).join('');
    var typ = fp.typ.value, text = fp.text.value, m = s.media, n = s.nahladSiet;
    $('nahlad').innerHTML = !n ? '<p class="e-hint">Vyberte sieť.</p>'
      : n === 'ig' ? nahladIg(typ, text, m)
      : n === 'tiktok' ? nahladTt(text, m)
      : nahladFb(typ, n === 'fb' && textFb().trim() ? textFb() : text, m, n);
  }
  $('nahlad-tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-siet]'); if (!b) return; s.nahladSiet = b.dataset.siet; s.nahladIdx = 0; s.nahladFoto = false; kresliNahlad();
  });
  $('nahlad').addEventListener('click', function (e) {
    var t = e.target.closest('[data-nsip], .n-viac, [data-nfoto], .n-zavri'); if (!t) return;
    if (t.dataset.nsip) s.nahladIdx = (s.nahladIdx || 0) + Number(t.dataset.nsip);
    else if (t.classList.contains('n-viac')) s.nahladCely = true;
    else if (t.dataset.nfoto) { s.nahladFoto = true; s.nahladIdx = Number(t.dataset.nfoto); }
    else { s.nahladFoto = false; }
    kresliNahlad();
  });
  // potiahnutie prstom v náhľade karuselu
  var tx0 = null;
  $('nahlad').addEventListener('pointerdown', function (e) { if (e.target.closest('.n-med, .n-vert')) tx0 = e.clientX; });
  $('nahlad').addEventListener('pointerup', function (e) {
    if (tx0 === null) return; var d = e.clientX - tx0; tx0 = null;
    if (Math.abs(d) > 40) { s.nahladIdx = (s.nahladIdx || 0) + (d < 0 ? 1 : -1); kresliNahlad(); }
  });

  // ---------- tím (správa účtov heslom tímu) ----------
  function tim() {
    if (!s.timHeslo) { $('tim-login').hidden = false; $('tim').hidden = true; return; }
    api('GET', '/api/plan/tim', undefined, { 'x-heslo': s.timHeslo }).then(function (j) {
      $('tim-login').hidden = true; $('tim').hidden = false;
      $('ludia').innerHTML = j.ludia.length ? j.ludia.map(function (u) {
        return '<div class="p-card p-clovek' + (u.aktivny ? '' : ' neaktivny') + '" data-login="' + esc(u.login) + '"><b>' + esc(u.meno) + '</b>' +
          '<span class="e-hint" style="margin:0">prihlasovacie meno: ' + esc(u.login) + (u.aktivny ? '' : ', vypnutý') + '<br>e-mail: ' + (u.email ? esc(u.email) : '<i>bez e-mailu, upozornenia nechodia</i>') + '</span>' +
          '<div class="p-klient-btns" style="margin-top:4px"><button class="btn link" type="button" data-email="' + esc(u.email || '') + '">' + (u.email ? 'Zmeniť e-mail' : 'Pridať e-mail') + '</button><button class="btn link" type="button" data-reset>Nastaviť nové heslo</button>' +
          '<button class="btn link" type="button" data-aktivny="' + (u.aktivny ? '0' : '1') + '">' + (u.aktivny ? 'Vypnúť účet' : 'Zapnúť účet') + '</button></div></div>';
      }).join('') : '<div class="s-empty"><h2 class="bb">Zatiaľ nikto</h2>Založte účty pre tím hore.</div>';
    }).catch(function (err) {
      if (err.status === 403) { s.timHeslo = ''; $('tim-login').hidden = false; $('tim').hidden = true; }
      sprava(err.message, true);
    });
  }
  $('tim-login').addEventListener('submit', function (e) { e.preventDefault(); s.timHeslo = $('tim-heslo').value; $('tim-heslo').value = ''; tim(); });
  $('novy-clovek').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target;
    api('POST', '/api/plan/tim', { meno: f.meno.value, login: f.login.value, email: f.email.value, heslo: f.heslo.value }, { 'x-heslo': s.timHeslo })
      .then(function (j) { f.reset(); toast('Účet ' + j.clovek.login + ' je založený.'); tim(); })
      .catch(function (err) { toast(err.message); });
  });
  $('novy-clovek').meno.addEventListener('input', function () {
    var f = $('novy-clovek'); if (f.login.dataset.rucne) return;
    f.login.value = f.meno.value.split(' ')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  });
  $('novy-clovek').login.addEventListener('input', function () { this.dataset.rucne = '1'; });
  $('ludia').addEventListener('click', function (e) {
    var t = e.target, c = t.closest('[data-login]'); if (!c) return;
    var login = c.dataset.login, body = null;
    if (t.matches('[data-reset]')) {
      var h = prompt('Nové heslo pre ' + login + ' (aspoň 8 znakov):'); if (!h) return; body = { heslo: h };
    } else if (t.matches('[data-email]')) {
      var em = prompt('E-mail pre ' + login + ' (sem prídu upozornenia na komentáre):', t.dataset.email); if (em === null) return; body = { email: em.trim() };
    } else if (t.matches('[data-aktivny]')) body = { aktivny: t.dataset.aktivny === '1' };
    if (!body) return;
    api('PUT', '/api/plan/tim?login=' + encodeURIComponent(login), body, { 'x-heslo': s.timHeslo })
      .then(function () { toast('Uložené.'); tim(); }).catch(function (err) { toast(err.message); });
  });

  // ---------- štart ----------
  s.token = ls('mnk-plan-token') || '';
  if (s.token) {
    api('GET', '/api/plan/ja').then(function (j) { return prihlaseny(j.ja); }).catch(function (err) { if (err.status !== 401) sprava(err.message, true); });
  } else odhlas('');
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/interne/plan/sw.js', { scope: '/interne/plan/' }).catch(function () {});
