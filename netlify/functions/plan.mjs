// MNK Plánovač: plánovanie postov na sociálne siete (náhrada Kontentina).
// Každý člen tímu má vlastné prihlásenie. Účty zakladá správca heslom tímu (TIM_HESLO).
// Uložené v Netlify Blobs, store "plan":
//   pouzivatelia/<login>                {login, meno, hash, sol, aktivny, vytvorene}
//   relacie/<sha256 tokenu>             {login, plati_do}
//   klienti/<id>                        {id, nazov, farba, kanaly[], kampane[], kod, vytvorene, upravene}
//   kody/<kod>                          id klienta, tajný odkaz /plan/<kod>/ pre klienta (bez účtu)
//   posty/<klient>/<YYYY-MM>/<id>       post
//   kde/<klient>/<id>                   "YYYY-MM", v ktorom mesiaci post leží
//
// Prihlásenie:
//   POST   /api/plan/prihlasit            {login, heslo} -> {token, ja}
//   POST   /api/plan/odhlasit             (Authorization: Bearer <token>)
//   GET    /api/plan/ja
//   POST   /api/plan/heslo                {stare, nove} zmena vlastného hesla
// Správa tímu (hlavička x-heslo = TIM_HESLO):
//   GET    /api/plan/tim
//   POST   /api/plan/tim                  {login, meno, heslo}
//   PUT    /api/plan/tim?login=           {meno, heslo?, aktivny}
// Pre prihlásených:
//   GET    /api/plan/klienti
//   POST   /api/plan/klienti              {nazov}
//   PUT    /api/plan/klienti?id=          celý klient (názov, farba, kanály, kampane)
//   DELETE /api/plan/klienti?id=          klient aj jeho posty
//   GET    /api/plan/posty?mesiac=YYYY-MM[&klient=id]
//   POST   /api/plan/posty                nový post
//   PUT    /api/plan/posty?klient=&id=    úprava postu (aj presun na iný deň)
//   DELETE /api/plan/posty?klient=&id=
//   PUT    /api/plan/subor?klient=&nazov=&cast=&spolu=&velkost=   nahrá kúsok vizuálu (po 4 MB)
//   POST   /api/plan/odkaz?klient=        nový tajný odkaz pre klienta (starý prestane fungovať)
//   POST   /api/plan/stav                 {klient, ids[], stav} zmena stavu postov (napr. poslať klientovi)
//   POST   /api/plan/komentar?klient=&id= {text, interny} komentár tímu (interný klient nevidí)
//   DELETE /api/plan/komentar?klient=&id=&k=
//   GET    /api/plan/meta                 FB stránky a IG účty, ku ktorým má META_TOKEN prístup
//   POST   /api/plan/naplanovat?klient=&id=  {teraz?, zrusit?} automatické zverejnenie na IG a FB
// Zverejňovanie: rad/<klient>/<id> = čas v UTC, netlify/functions/plan-publikuj.mjs ho spracuje každých 5 minút.
// Klient cez tajný odkaz (bez účtu, podpisuje sa menom):
//   GET    /api/plan/verejne?kod=&mesiac=YYYY-MM   posty poslané klientovi, bez interných poznámok
//   POST   /api/plan/verejne?kod=         {akcia: komentar | schvalit | uprava | schvalit-plan, meno, id?, text?, mesiac?, kampan?}
// Verejné (názov súboru je náhodný):
//   GET    /api/plan/subor/<klient>/<nazov>   obrázok alebo video, podporuje Range
//   subory/<klient>/<nazov>             popis súboru {typ, velkost, casti, kus, cas, hotovo}
//   subory/<klient>/<nazov>/c<i>        obsah súboru po kúskoch
import { getStore } from '@netlify/blobs';
import { randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto';
import { hesloOk, hesloNastavene } from '../tim-heslo.mjs';
import { posliMail } from '../plan-mail.mjs';
import { metaNastavene, zoznamUctov, casUtc, kontrola, krokZverejnenia, SIETE_META } from '../plan-meta.mjs';

export const config = {
  path: ['/api/plan', '/api/plan/:cast', '/api/plan/subor/:klient/:nazov'],
};

const LOGIN = /^[a-z0-9][a-z0-9._-]{1,31}$/;
const ID = /^[a-z0-9-]{3,60}$/;
const DATUM = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MESIAC = /^\d{4}-(0[1-9]|1[0-2])$/;
const CAS = /^([01]\d|2[0-3]):[0-5]\d$/;
const FARBA = /^#[0-9a-fA-F]{6}$/;
export const SIETE = ['ig', 'fb', 'tiktok', 'linkedin'];
export const TYPY = ['post', 'karusel', 'reels', 'story', 'video', 'text'];
export const STAVY = ['koncept', 'interna', 'klient', 'uprava', 'schvalene', 'zverejnene'];
const NAZOV = /^[a-z0-9]{8,40}\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)$/;
const TYPY_SUBOROV = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
};
export const KUS = 4 * 1024 * 1024; // musí sedieť s KUS v interne/plan/plan.js
const MAX_SUBOR = 200 * 1024 * 1024;
const MAX_MEDII = 20;
const RELACIA_DNI = 30;
const KOD = /^[a-z0-9]{12,40}$/;
const VIDI_KLIENT = ['klient', 'uprava', 'schvalene', 'zverejnene'];
const MAX_KOMENTAROV = 300;
const MAX_HISTORIA = 60;
const MIN_HESLO = 8;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const nove = (pred) => pred + '-' + randomBytes(5).toString('hex');
const sha = (x) => createHash('sha256').update(String(x)).digest('hex');

export function hashHesla(heslo, sol = randomBytes(16).toString('hex')) {
  return { sol, hash: scryptSync(String(heslo), sol, 32).toString('hex') };
}
function hesloSedi(heslo, u) {
  if (!u || !u.hash || !u.sol) return false;
  const a = Buffer.from(hashHesla(heslo, u.sol).hash, 'hex');
  const b = Buffer.from(u.hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const verejny = (u) => ({ login: u.login, meno: u.meno, email: u.email || '', aktivny: u.aktivny !== false });

async function telo(req, max = 200000) {
  const t = await req.text();
  if (t.length > max) throw Object.assign(new Error('Príliš veľa dát.'), { status: 413 });
  try { return JSON.parse(t || '{}'); } catch { throw Object.assign(new Error('Neplatné dáta.'), { status: 400 }); }
}

async function prihlaseny(req, store) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  const r = await store.get(`relacie/${sha(m[1])}`, { type: 'json' });
  if (!r || Date.parse(r.plati_do) < Date.now()) return null;
  const u = await store.get(`pouzivatelia/${r.login}`, { type: 'json' });
  if (!u || u.aktivny === false) return null;
  return { ...u, kluc: `relacie/${sha(m[1])}` };
}

// ---------- klienti ----------
function vycistiKlienta(b, pred) {
  const kanaly = (Array.isArray(b.kanaly) ? b.kanaly : []).slice(0, 20)
    .filter((k) => k && SIETE.includes(k.siet))
    .map((k) => {
      const c = { id: ID.test(k.id || '') ? k.id : nove('k'), siet: k.siet, nazov: txt(k.nazov, 80) };
      if (SIETE_META.includes(k.siet) && /^\d{5,30}$/.test(k.meta_id || '')) c.meta_id = k.meta_id;
      return c;
    });
  const kampane = (Array.isArray(b.kampane) ? b.kampane : []).slice(0, 100)
    .filter((k) => k && txt(k.nazov, 120))
    .map((k) => ({
      id: ID.test(k.id || '') ? k.id : nove('c'),
      nazov: txt(k.nazov, 120),
      farba: FARBA.test(k.farba || '') ? k.farba : '#2B988F',
      archiv: Boolean(k.archiv),
    }));
  const kontakty = (Array.isArray(b.kontakty) ? b.kontakty : []).slice(0, 10)
    .filter((k) => k && (txt(k.meno, 80) || txt(k.email, 120)))
    .map((k) => ({ id: ID.test(k.id || '') ? k.id : nove('o'), meno: txt(k.meno, 80), email: txt(k.email, 120).toLowerCase() }));
  return {
    id: pred.id,
    nazov: txt(b.nazov, 120) || pred.nazov,
    kontakty,
    farba: FARBA.test(b.farba || '') ? b.farba : (pred.farba || '#226D6E'),
    kanaly,
    kampane,
    kod: pred.kod || '',
    vytvorene: pred.vytvorene,
    upravene: new Date().toISOString(),
  };
}

// ---------- posty ----------
const STAV_SLOVOM = {
  koncept: 'Koncept', interna: 'Interná kontrola', klient: 'U klienta', uprava: 'Na úpravu', schvalene: 'Schválené', zverejnene: 'Zverejnené',
};
function zapis(historia, kto, co) {
  const h = Array.isArray(historia) ? historia.slice(-(MAX_HISTORIA - 1)) : [];
  const teraz = new Date().toISOString();
  const posledny = h[h.length - 1];
  // opakované ukladanie tým istým človekom do 10 minút sa zlúči do jedného záznamu
  if (posledny && posledny.kto === kto && posledny.co === co && co === 'upravil(a) post' && Date.now() - Date.parse(posledny.cas) < 6e5) {
    posledny.cas = teraz;
    return h;
  }
  h.push({ cas: teraz, kto, co });
  return h;
}
const novyKod = () => randomBytes(9).toString('hex');
async function najdiPost(store, kid, id) {
  if (!ID.test(kid || '') || !ID.test(id || '')) return null;
  const mes = await store.get(`kde/${kid}/${id}`);
  const p = mes && (await store.get(`posty/${kid}/${mes}/${id}`, { type: 'json' }));
  return p ? { p, kluc: `posty/${kid}/${mes}/${id}` } : null;
}
// miesto = {m: poradie vizuálu, x, y v %}, citat = označená časť textu postu
function kdeKomentar(b, p) {
  const o = {};
  const mi = b && b.miesto;
  if (mi && Number.isInteger(mi.m) && mi.m >= 0 && mi.m < (p.media || []).length) {
    const x = Number(mi.x), y = Number(mi.y);
    if (x >= 0 && x <= 100 && y >= 0 && y <= 100) o.miesto = { m: mi.m, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }
  const c = txt(b && b.citat, 300);
  if (c) o.citat = c;
  return o;
}
function pridajKomentar(p, meno, text, strana, interny, kde = {}) {
  p.komentare = (p.komentare || []).slice(-(MAX_KOMENTAROV - 1));
  const k = { id: randomBytes(5).toString('hex'), meno, text, cas: new Date().toISOString(), strana, ...kde };
  if (interny) k.interny = true;
  p.komentare.push(k);
  return k;
}
function zmenStav(p, stav, kto) {
  if (p.stav === stav) return false;
  p.stav = stav;
  p.historia = zapis(p.historia, kto, 'stav: ' + STAV_SLOVOM[stav]);
  return true;
}
// ---------- upozornenia e-mailom ----------
async function autorPostu(store, p) {
  if (p.autor_login) return store.get(`pouzivatelia/${p.autor_login}`, { type: 'json' });
  const { blobs } = await store.list({ prefix: 'pouzivatelia/' });
  for (const { key } of blobs) {
    const u = await store.get(key, { type: 'json' });
    if (u && u.meno === p.autor) return u;
  }
  return null;
}
function odkazNaPost(p) {
  const zaklad = (process.env.URL || 'https://marketingnakluc.sk').replace(/\/+$/, '');
  return `${zaklad}/interne/plan/?post=${encodeURIComponent(p.klient + '/' + p.id)}&m=${p.datum.slice(0, 7)}`;
}
const nazovPostu = (p) => p.nazov || (p.text || '').split('\n')[0].slice(0, 60) || 'post bez textu';
const datumSk = (d) => d.split('-').reverse().map(Number).join('. ');
// kto = {login?, meno}; co = 'komentar' | 'uprava' | 'schvalene'
async function upozorniAutora(store, p, kto, co, text) {
  try {
    const u = await autorPostu(store, p);
    if (!u || !u.email || u.aktivny === false || (kto.login && kto.login === u.login)) return;
    const klient = await store.get(`klienti/${p.klient}`, { type: 'json' });
    const kde = `${klient ? klient.nazov + ', ' : ''}${datumSk(p.datum)}${p.cas ? ' o ' + p.cas : ''}`;
    const predmet = { komentar: `Nový komentár: ${nazovPostu(p)}`, uprava: `Klient chce úpravu: ${nazovPostu(p)}`, schvalene: `Schválené: ${nazovPostu(p)}` }[co];
    const uvod = { komentar: `${kto.meno} komentoval(a) post „${nazovPostu(p)}“ (${kde}).`, uprava: `${kto.meno} poslal(a) post „${nazovPostu(p)}“ (${kde}) na úpravu.`, schvalene: `${kto.meno} schválil(a) post „${nazovPostu(p)}“ (${kde}).` }[co];
    await posliMail({ komu: u.email, predmet, riadky: [uvod, ...(text ? [text] : [])], odkaz: odkazNaPost(p), tlacidlo: 'Otvoriť post' });
  } catch (e) { console.error('upozornenie', e.message); }
}

// ---------- zverejňovanie ----------
const MAX_BEH_MS = 20000;
async function ulozRad(store, p) {
  const kluc = `rad/${p.klient}/${p.id}`;
  const pub = p.publikovanie;
  if (pub && Object.values(pub.siete).some((x) => x.stav === 'caka' || x.stav === 'spracuva')) await store.set(kluc, pub.cas_utc);
  else await store.delete(kluc);
}
function zacniPublikovanie(p, teraz) {
  const siete = p.kanaly.filter((n) => SIETE_META.includes(n));
  const pub = { cas_utc: teraz ? new Date().toISOString() : casUtc(p.datum, p.cas), siete: {} };
  for (const n of siete) pub.siete[n] = { stav: 'caka', krok: 'zaciatok' };
  return pub;
}
export async function spracujRad(store, teraz = Date.now(), { len, maxMs = MAX_BEH_MS } = {}) {
  const zaciatok = Date.now();
  const { blobs } = len ? { blobs: [{ key: len }] } : await store.list({ prefix: 'rad/' });
  const vysledky = [];
  for (const { key } of blobs) {
    if (Date.now() - zaciatok > maxMs) break;
    const [, kid, id] = key.split('/');
    const cas = await store.get(key);
    if (!cas || Date.parse(cas) > teraz) continue;
    const n = await najdiPost(store, kid, id);
    const klient = n && (await store.get(`klienti/${kid}`, { type: 'json' }));
    if (!n || !klient || !n.p.publikovanie) { await store.delete(key); continue; }
    const p = n.p;
    if (p.stav !== 'schvalene' && p.stav !== 'zverejnene') {
      for (const x of Object.values(p.publikovanie.siete)) if (x.stav === 'caka') { x.stav = 'chyba'; x.chyba = 'Post nebol v čase zverejnenia schválený.'; }
    } else {
      await krokZverejnenia(p, klient);
    }
    const siete = Object.values(p.publikovanie.siete);
    const hotovo = siete.every((x) => x.stav === 'hotovo' || x.stav === 'chyba');
    if (hotovo) {
      const ok = siete.filter((x) => x.stav === 'hotovo').length;
      if (ok && ok === siete.length) zmenStav(p, 'zverejnene', 'MNK Plánovač');
      p.historia = zapis(p.historia, 'MNK Plánovač', ok === siete.length ? 'zverejnené automaticky' : ok ? 'zverejnené len čiastočne, pozri chyby' : 'zverejnenie zlyhalo');
    }
    await store.setJSON(n.kluc, p);
    await ulozRad(store, p);
    vysledky.push({ id, siete: p.publikovanie.siete });
  }
  return vysledky;
}

// čo z postu uvidí klient
function preKlienta(p) {
  return {
    id: p.id, klient: p.klient, kampan: p.kampan, datum: p.datum, cas: p.cas, kanaly: p.kanaly, typ: p.typ,
    media: p.media, text: p.text, text_fb: p.text_fb || '', stav: p.stav,
    komentare: (p.komentare || []).filter((k) => !k.interny).map(({ id, meno, text, cas, strana, miesto, citat }) => ({ id, meno, text, cas, strana, miesto, citat })),
  };
}

function vycistiPost(b, klient, pred, kto) {
  const kanaly = (Array.isArray(b.kanaly) ? b.kanaly : []).filter((k) => SIETE.includes(k));
  const kampan = klient.kampane.some((k) => k.id === b.kampan) ? b.kampan : '';
  const teraz = new Date().toISOString();
  return {
    id: pred ? pred.id : nove('p'),
    klient: klient.id,
    kampan,
    datum: DATUM.test(b.datum || '') ? b.datum : (pred && pred.datum) || '',
    cas: CAS.test(b.cas || '') ? b.cas : '',
    kanaly: [...new Set(kanaly)],
    typ: TYPY.includes(b.typ) ? b.typ : 'post',
    nazov: txt(b.nazov, 120),
    media: (Array.isArray(b.media) ? b.media : []).map(String)
      .filter((f) => f.startsWith(`/api/plan/subor/${klient.id}/`) && NAZOV.test(f.split('/').pop()))
      .slice(0, MAX_MEDII),
    text: txt(b.text, 5000),
    text_fb: kanaly.includes('fb') ? txt(b.text_fb, 5000) : '',
    poznamka: txt(b.poznamka, 1000),
    stav: pred ? pred.stav : (STAVY.includes(b.stav) ? b.stav : 'koncept'),
    komentare: pred ? pred.komentare || [] : [],
    ...(pred && pred.publikovanie ? { publikovanie: pred.publikovanie } : {}),
    historia: zapis(pred ? pred.historia : [], kto.meno, pred ? 'upravil(a) post' : 'pripravil(a) post'),
    autor: pred ? pred.autor : kto.meno,
    autor_login: pred ? pred.autor_login || '' : kto.login || '',
    vytvorene: pred ? pred.vytvorene : teraz,
    upravene: teraz,
    upravil: kto.meno,
  };
}

async function zmazSubor(store, klientId, cesta) {
  const nazov = String(cesta).split('/').pop();
  if (!NAZOV.test(nazov)) return;
  const { blobs } = await store.list({ prefix: `subory/${klientId}/${nazov}` });
  await Promise.all(blobs.map(({ key }) => store.delete(key)));
}

async function servirujSubor(req, store, klientId, nazov) {
  if (!ID.test(klientId || '') || !NAZOV.test(nazov || '')) return new Response('Nenájdené', { status: 404 });
  const meta = await store.get(`subory/${klientId}/${nazov}`, { type: 'json' });
  if (!meta || !meta.hotovo) return new Response('Nenájdené', { status: 404 });
  const hlavicky = {
    'Content-Type': meta.typ, 'Accept-Ranges': 'bytes', 'X-Robots-Tag': 'noindex',
    'Cache-Control': 'public, max-age=31536000, immutable',
  };
  const kus = meta.kus || KUS;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    const od = range[1] ? Number(range[1]) : Math.max(0, meta.velkost - Number(range[2]));
    if (od >= meta.velkost) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${meta.velkost}` } });
    const i = Math.floor(od / kus);
    let po = range[1] && range[2] ? Number(range[2]) : meta.velkost - 1;
    po = Math.min(po, (i + 1) * kus - 1, meta.velkost - 1);
    const buf = await store.get(`subory/${klientId}/${nazov}/c${i}`, { type: 'arrayBuffer' });
    if (!buf) return new Response('Nenájdené', { status: 404 });
    const cast = buf.slice(od - i * kus, po - i * kus + 1);
    return new Response(cast, { status: 206, headers: { ...hlavicky, 'Content-Range': `bytes ${od}-${po}/${meta.velkost}`, 'Content-Length': String(cast.byteLength) } });
  }
  let i = 0;
  const stream = new ReadableStream({
    async pull(ctrl) {
      if (i >= meta.casti) { ctrl.close(); return; }
      const buf = await store.get(`subory/${klientId}/${nazov}/c${i++}`, { type: 'arrayBuffer' });
      ctrl.enqueue(new Uint8Array(buf));
    },
  });
  return new Response(stream, { status: 200, headers: { ...hlavicky, 'Content-Length': String(meta.velkost) } });
}

async function postyMesiaca(store, klientId, mesiac) {
  const { blobs } = await store.list({ prefix: `posty/${klientId}/${mesiac}/` });
  return (await Promise.all(blobs.map(({ key }) => store.get(key, { type: 'json' })))).filter(Boolean);
}

export async function handle(req, store) {
  const url = new URL(req.url);
  const cast = url.pathname.replace(/\/+$/, '').split('/')[3] || '';
  const q = (k) => url.searchParams.get(k) || '';
  const m = req.method;

  try {
    // ---------- vizuály (verejné, názov je náhodný) ----------
    if (cast === 'subor' && m === 'GET') {
      const [, , , , klientId, nazov] = url.pathname.split('/');
      return servirujSubor(req, store, klientId, nazov);
    }

    // ---------- prihlásenie ----------
    if (cast === 'prihlasit' && m === 'POST') {
      const b = await telo(req, 2000);
      const login = txt(b.login, 40).toLowerCase();
      const u = LOGIN.test(login) && (await store.get(`pouzivatelia/${login}`, { type: 'json' }));
      if (!u || u.aktivny === false || !hesloSedi(b.heslo || '', u)) {
        await new Promise((r) => setTimeout(r, 400));
        return json({ chyba: 'Nesprávne meno alebo heslo.' }, 401);
      }
      const token = randomBytes(32).toString('base64url');
      await store.setJSON(`relacie/${sha(token)}`, { login, plati_do: new Date(Date.now() + RELACIA_DNI * 864e5).toISOString() });
      return json({ token, ja: verejny(u) });
    }

    // ---------- klient cez tajný odkaz ----------
    if (cast === 'verejne') {
      const kod = q('kod');
      const kid = KOD.test(kod) && (await store.get(`kody/${kod}`));
      const klient = kid && (await store.get(`klienti/${kid}`, { type: 'json' }));
      if (!klient || klient.kod !== kod) {
        await new Promise((r) => setTimeout(r, 300));
        return json({ chyba: 'Tento odkaz neplatí. Vyžiadajte si nový od Marketingu na kľúč.' }, 404);
      }
      if (m === 'GET') {
        const mesiac = q('mesiac');
        if (!MESIAC.test(mesiac)) return json({ chyba: 'Chýba mesiac.' }, 400);
        const posty = (await postyMesiaca(store, kid, mesiac)).filter((p) => VIDI_KLIENT.includes(p.stav)).map(preKlienta);
        posty.sort((a, b) => (a.datum + (a.cas || '99')).localeCompare(b.datum + (b.cas || '99')));
        return json({
          klient: { nazov: klient.nazov, kontakty: (klient.kontakty || []).map((o) => o.meno).filter(Boolean), kanaly: klient.kanaly, kampane: klient.kampane.map(({ id, nazov, farba }) => ({ id, nazov, farba })) },
          posty,
        });
      }
      if (m !== 'POST') return json({ chyba: 'Nepodporovaná metóda.' }, 405);
      const b = await telo(req, 20000);
      const meno = txt(b.meno, 80);
      if (!meno) return json({ chyba: 'Napíšte, prosím, svoje meno.' }, 400);
      const kto = meno + ' (klient)';
      if (b.akcia === 'schvalit-plan') {
        const mesiac = txt(b.mesiac, 7);
        if (!MESIAC.test(mesiac)) return json({ chyba: 'Chýba mesiac.' }, 400);
        const kampan = txt(b.kampan, 60);
        const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 200) : [];
        const posty = (await postyMesiaca(store, kid, mesiac)).filter((p) => p.stav === 'klient' && (!kampan || p.kampan === kampan) && (!ids.length || ids.includes(p.id)));
        const poAutoroch = new Map();
        for (const p of posty) {
          zmenStav(p, 'schvalene', kto);
          await store.setJSON(`posty/${kid}/${mesiac}/${p.id}`, p);
          const u = await autorPostu(store, p).catch(() => null);
          if (u && u.email && u.aktivny !== false) poAutoroch.set(u.email, [...(poAutoroch.get(u.email) || []), p]);
        }
        for (const [email, zoznam] of poAutoroch) {
          await posliMail({
            komu: email,
            predmet: `${klient.nazov}: schválený celý plán (${zoznam.length})`,
            riadky: [`${meno} (klient) schválil(a) celý plán ${klient.nazov} na ${mesiac.split('-').reverse().join('/')}. Vaše schválené posty:`,
              zoznam.map((p) => `• ${datumSk(p.datum)}${p.cas ? ' ' + p.cas : ''}: ${nazovPostu(p)}`).join('\n')],
            odkaz: odkazNaPost(zoznam[0]), tlacidlo: 'Otvoriť plán',
          });
        }
        return json({ ok: true, pocet: posty.length });
      }
      const n = await najdiPost(store, kid, txt(b.id, 60));
      if (!n || !VIDI_KLIENT.includes(n.p.stav)) return json({ chyba: 'Post sa nenašiel, možno ho tím medzitým stiahol.' }, 404);
      const p = n.p, text = txt(b.text, 3000);
      if (b.akcia === 'komentar') {
        if (!text) return json({ chyba: 'Napíšte komentár.' }, 400);
        pridajKomentar(p, meno, text, 'klient', false, kdeKomentar(b, p));
      } else if (b.akcia === 'uprava') {
        if (!text) return json({ chyba: 'Napíšte, čo upraviť.' }, 400);
        pridajKomentar(p, meno, text, 'klient', false, kdeKomentar(b, p));
        zmenStav(p, 'uprava', kto);
      } else if (b.akcia === 'schvalit') {
        if (p.stav === 'zverejnene') return json({ chyba: 'Post už je zverejnený.' }, 400);
        if (text) pridajKomentar(p, meno, text, 'klient', false, kdeKomentar(b, p));
        zmenStav(p, 'schvalene', kto);
      } else return json({ chyba: 'Neznáma akcia.' }, 400);
      await store.setJSON(n.kluc, p);
      await upozorniAutora(store, p, { meno: meno + ' (klient)' }, b.akcia === 'komentar' ? 'komentar' : b.akcia === 'uprava' ? 'uprava' : 'schvalene', text);
      return json({ ok: true, post: preKlienta(p) });
    }

    // ---------- správa tímu (heslo tímu) ----------
    if (cast === 'tim') {
      if (!hesloNastavene()) return json({ chyba: 'Heslo tímu nie je nastavené v Netlify (premenná TIM_HESLO).' }, 503);
      if (!hesloOk(req.headers.get('x-heslo'))) return json({ chyba: 'Nesprávne heslo tímu.' }, 403);
      if (m === 'GET') {
        const { blobs } = await store.list({ prefix: 'pouzivatelia/' });
        const ludia = (await Promise.all(blobs.map(({ key }) => store.get(key, { type: 'json' })))).filter(Boolean).map(verejny);
        ludia.sort((a, b) => a.meno.localeCompare(b.meno, 'sk'));
        return json({ ludia });
      }
      const b = await telo(req, 2000);
      if (m === 'POST') {
        const login = txt(b.login, 40).toLowerCase();
        const meno = txt(b.meno, 80);
        if (!LOGIN.test(login)) return json({ chyba: 'Prihlasovacie meno: malé písmená bez diakritiky, číslice, bodka alebo pomlčka (napr. martina).' }, 400);
        if (!meno) return json({ chyba: 'Napíšte celé meno.' }, 400);
        if (String(b.heslo || '').length < MIN_HESLO) return json({ chyba: `Heslo musí mať aspoň ${MIN_HESLO} znakov.` }, 400);
        if (await store.get(`pouzivatelia/${login}`, { type: 'json' })) return json({ chyba: 'Toto prihlasovacie meno už existuje.' }, 409);
        const email = txt(b.email, 120).toLowerCase();
        if (email && !EMAIL.test(email)) return json({ chyba: 'E-mail nie je v poriadku.' }, 400);
        const u = { login, meno, email, ...hashHesla(b.heslo), aktivny: true, vytvorene: new Date().toISOString() };
        await store.setJSON(`pouzivatelia/${login}`, u);
        return json({ ok: true, clovek: verejny(u) }, 201);
      }
      if (m === 'PUT') {
        const login = q('login');
        const u = LOGIN.test(login) && (await store.get(`pouzivatelia/${login}`, { type: 'json' }));
        if (!u) return json({ chyba: 'Neznámy človek.' }, 404);
        if (b.meno !== undefined && txt(b.meno, 80)) u.meno = txt(b.meno, 80);
        if (b.email !== undefined) {
          const email = txt(b.email, 120).toLowerCase();
          if (email && !EMAIL.test(email)) return json({ chyba: 'E-mail nie je v poriadku.' }, 400);
          u.email = email;
        }
        if (b.aktivny !== undefined) u.aktivny = Boolean(b.aktivny);
        if (b.heslo) {
          if (String(b.heslo).length < MIN_HESLO) return json({ chyba: `Heslo musí mať aspoň ${MIN_HESLO} znakov.` }, 400);
          Object.assign(u, hashHesla(b.heslo));
        }
        await store.setJSON(`pouzivatelia/${login}`, u);
        return json({ ok: true, clovek: verejny(u) });
      }
      return json({ chyba: 'Nepodporovaná metóda.' }, 405);
    }

    // ---------- všetko ostatné len pre prihlásených ----------
    const ja = await prihlaseny(req, store);
    if (!ja) return json({ chyba: 'Prihláste sa.' }, 401);

    if (cast === 'ja' && m === 'GET') return json({ ja: verejny(ja) });
    if (cast === 'odhlasit' && m === 'POST') { await store.delete(ja.kluc); return json({ ok: true }); }
    if (cast === 'heslo' && m === 'POST') {
      const b = await telo(req, 2000);
      if (!hesloSedi(b.stare || '', ja)) return json({ chyba: 'Súčasné heslo nesedí.' }, 400);
      if (String(b.nove || '').length < MIN_HESLO) return json({ chyba: `Nové heslo musí mať aspoň ${MIN_HESLO} znakov.` }, 400);
      const { kluc, ...u } = ja;
      await store.setJSON(`pouzivatelia/${u.login}`, { ...u, ...hashHesla(b.nove) });
      return json({ ok: true });
    }

    if (cast === 'subor' && m === 'PUT') {
      const kid = q('klient'), nazov = q('nazov');
      const cislo = Number(q('cast')), spolu = Number(q('spolu')), velkost = Number(q('velkost'));
      if (!ID.test(kid) || !NAZOV.test(nazov)) return json({ chyba: 'Neplatný názov súboru.' }, 400);
      if (!(await store.get(`klienti/${kid}`, { type: 'json' }))) return json({ chyba: 'Neznámy klient.' }, 404);
      if (!Number.isInteger(cislo) || !Number.isInteger(spolu) || cislo < 0 || cislo >= spolu || !(velkost > 0) || velkost > MAX_SUBOR || spolu !== Math.ceil(velkost / KUS)) {
        return json({ chyba: velkost > MAX_SUBOR ? 'Súbor je väčší ako 200 MB.' : 'Neplatné údaje o súbore.' }, 400);
      }
      const buf = await req.arrayBuffer();
      const ocakavane = cislo < spolu - 1 ? KUS : velkost - KUS * (spolu - 1);
      if (buf.byteLength !== ocakavane) return json({ chyba: 'Kúsok súboru nemá správnu veľkosť.' }, 400);
      await store.set(`subory/${kid}/${nazov}/c${cislo}`, buf);
      const meta = { typ: TYPY_SUBOROV[nazov.split('.').pop()], velkost, casti: spolu, kus: KUS, cas: new Date().toISOString(), hotovo: false };
      if (cislo === spolu - 1) {
        const { blobs } = await store.list({ prefix: `subory/${kid}/${nazov}/c` });
        meta.hotovo = blobs.length === spolu;
      }
      await store.setJSON(`subory/${kid}/${nazov}`, meta);
      return json({ ok: true, hotovo: meta.hotovo, cesta: `/api/plan/subor/${kid}/${nazov}` });
    }

    if (cast === 'odkaz' && m === 'POST') {
      const kid = q('klient');
      const k = ID.test(kid) && (await store.get(`klienti/${kid}`, { type: 'json' }));
      if (!k) return json({ chyba: 'Neznámy klient.' }, 404);
      if (k.kod) await store.delete(`kody/${k.kod}`);
      k.kod = novyKod();
      await store.set(`kody/${k.kod}`, k.id);
      await store.setJSON(`klienti/${k.id}`, k);
      return json({ ok: true, klient: k });
    }

    if (cast === 'stav' && m === 'POST') {
      const b = await telo(req, 50000);
      if (!STAVY.includes(b.stav)) return json({ chyba: 'Neznámy stav.' }, 400);
      const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 500);
      const posty = [];
      for (const id of ids) {
        const n = await najdiPost(store, txt(b.klient, 60), txt(id, 60));
        if (!n) continue;
        if (zmenStav(n.p, b.stav, ja.meno)) {
          const pub = n.p.publikovanie;
          if (pub && b.stav !== 'schvalene' && b.stav !== 'zverejnene' && Object.values(pub.siete).every((x) => x.stav === 'caka')) {
            delete n.p.publikovanie;
            n.p.historia = zapis(n.p.historia, ja.meno, 'naplánovanie zrušené (zmena stavu)');
            await store.delete(`rad/${n.p.klient}/${n.p.id}`);
          }
          await store.setJSON(n.kluc, n.p);
        }
        posty.push(n.p);
      }
      return json({ ok: true, posty });
    }

    if (cast === 'poslat-mail' && m === 'POST') {
      const b = await telo(req, 5000);
      const k = ID.test(b.klient || '') && (await store.get(`klienti/${b.klient}`, { type: 'json' }));
      if (!k) return json({ chyba: 'Neznámy klient.' }, 404);
      if (!k.kod) return json({ chyba: 'Klient ešte nemá odkaz.' }, 400);
      const mesiac = MESIAC.test(b.mesiac || '') ? b.mesiac : '';
      const kampan = (k.kampane || []).find((c) => c.id === b.kampan);
      const komu = (k.kontakty || []).filter((o) => Array.isArray(b.komu) && b.komu.includes(o.id) && EMAIL.test(o.email));
      if (!komu.length) return json({ chyba: 'Vyberte aspoň jeden kontakt s e-mailom.' }, 400);
      const zaklad = (process.env.URL || 'https://marketingnakluc.sk').replace(/\/+$/, '');
      const vyber = Array.isArray(b.posty) ? b.posty.map(String).filter((x) => /^[a-z0-9-]{3,40}$/.test(x)).slice(0, 100) : [];
      const link = `${zaklad}/plan/${k.kod}/${mesiac ? '?m=' + mesiac + (kampan ? '&kampan=' + encodeURIComponent(kampan.id) : '') + (vyber.length ? '&posty=' + vyber.join(',') : '') : ''}`;
      const MES = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
      const obdobie = mesiac ? MES[Number(mesiac.slice(5)) - 1] + ' ' + mesiac.slice(0, 4) : '';
      const co = [kampan && kampan.nazov, obdobie].filter(Boolean).join(', ');
      const sprava = txt(b.sprava, 2000);
      const vysledok = [];
      for (const o of komu) {
        const r = await posliMail({
          komu: o.email,
          predmet: vyber.length === 1 ? `Post na pripomienky${co ? ': ' + co : ''}` : vyber.length ? `Vybrané posty na schválenie (${vyber.length})${co ? ': ' + co : ''}` : `Plán postov na schválenie${co ? ': ' + co : ''}`,
          riadky: ['Dobrý deň,', vyber.length === 1
            ? 'posielame vám post na pripomienky. Môžete ho okomentovať, požiadať o úpravu alebo ho rovno schváliť.'
            : vyber.length ? `posielame vám ${vyber.length} ${vyber.length < 5 ? 'vybrané posty' : 'vybraných postov'}${co ? ' (' + co + ')' : ''} na schválenie. Pri každom môžete kliknúť na Schváliť, napísať komentár alebo požiadať o úpravu.`
            : `pripravili sme pre vás plán postov${co ? ' (' + co + ')' : ''}. Pri každom poste môžete kliknúť na Schváliť, napísať komentár alebo požiadať o úpravu. Celý plán schválite naraz tlačidlom Schváliť celý plán.`,
            ...(sprava ? [sprava] : []), `${ja.meno}, Marketing na kľúč`],
          odkaz: link, tlacidlo: vyber.length === 1 ? 'Otvoriť post' : vyber.length ? 'Otvoriť posty' : 'Otvoriť plán',
        });
        vysledok.push({ email: o.email, ok: r.ok, chyba: r.chyba || '' });
      }
      return json({ ok: vysledok.every((v) => v.ok), vysledok });
    }

    if (cast === 'test-mail' && m === 'POST') {
      const u = await store.get(`pouzivatelia/${ja.login}`, { type: 'json' });
      if (!u || !u.email) return json({ chyba: 'Najprv si v sekcii Tím doplňte e-mail.' }, 400);
      const r = await posliMail({ komu: u.email, predmet: 'MNK Plánovač: testovací e-mail', riadky: ['Ahoj ' + u.meno + ', upozornenia z MNK Plánovača fungujú.'], odkaz: `${(process.env.URL || 'https://marketingnakluc.sk').replace(/\/+$/, '')}/interne/plan/`, tlacidlo: 'Otvoriť MNK Plánovač' });
      return r.ok ? json({ ok: true, komu: u.email, od: process.env.MAIL_OD || 'MNK Plánovač <plan@marketingnakluc.sk>' }) : json({ chyba: r.chyba, komu: u.email }, 502);
    }

    if (cast === 'meta' && m === 'GET') {
      if (!metaNastavene()) return json({ nastavene: false, ucty: [] });
      try { return json({ nastavene: true, ucty: await zoznamUctov() }); }
      catch (e) { return json({ nastavene: true, ucty: [], chyba: 'Meta: ' + e.message }); }
    }

    if (cast === 'naplanovat' && m === 'POST') {
      const n = await najdiPost(store, q('klient'), q('id'));
      if (!n) return json({ chyba: 'Post neexistuje, možno ho medzitým niekto zmazal.' }, 404);
      const b = await telo(req, 2000), p = n.p;
      const bezi = p.publikovanie && Object.values(p.publikovanie.siete).some((x) => x.stav === 'spracuva' || x.stav === 'hotovo');
      if (b.zrusit) {
        if (bezi) return json({ chyba: 'Zverejňovanie už začalo, nedá sa zrušiť.' }, 409);
        delete p.publikovanie;
        p.historia = zapis(p.historia, ja.meno, 'zrušil(a) naplánovanie');
      } else {
        if (!metaNastavene()) return json({ chyba: 'Publikovanie ešte nie je zapnuté (v Netlify chýba META_TOKEN).' }, 503);
        if (bezi) return json({ chyba: 'Post sa už zverejňuje alebo je zverejnený.' }, 409);
        if (p.stav !== 'schvalene') return json({ chyba: 'Naplánovať sa dá len schválený post.' }, 400);
        if (!b.teraz && !p.cas) return json({ chyba: 'Doplňte čas zverejnenia.' }, 400);
        const klient = await store.get(`klienti/${p.klient}`, { type: 'json' });
        const siete = p.kanaly.filter((x) => SIETE_META.includes(x));
        if (!siete.length) return json({ chyba: 'Automaticky zverejňujeme zatiaľ len na Instagram a Facebook.' }, 400);
        const chyby = [];
        for (const x of siete) {
          if (!klient.kanaly.some((k) => k.siet === x && k.meta_id)) chyby.push(`${x === 'ig' ? 'Instagram' : 'Facebook'}: klient nemá prepojený účet (Klienti a kampane).`);
          const zle = kontrola(p, x);
          if (zle) chyby.push(`${x === 'ig' ? 'Instagram' : 'Facebook'}: ${zle}`);
        }
        if (chyby.length) return json({ chyba: chyby.join(' ') }, 400);
        p.publikovanie = zacniPublikovanie(p, b.teraz);
        if (!b.teraz && Date.parse(p.publikovanie.cas_utc) < Date.now() - 6e4) return json({ chyba: 'Čas zverejnenia už prešiel. Zmeňte dátum alebo čas, alebo dajte Zverejniť teraz.' }, 400);
        p.historia = zapis(p.historia, ja.meno, b.teraz ? 'spustil(a) zverejnenie teraz' : 'naplánoval(a) zverejnenie');
      }
      await store.setJSON(n.kluc, p);
      await ulozRad(store, p);
      if (b.teraz && p.publikovanie) {
        // len tento post a najviac ~7 s, aby požiadavka nevypršala (Netlify ju utne po 10 s); zvyšok dokončí plan-publikuj
        await spracujRad(store, Date.now(), { len: `rad/${p.klient}/${p.id}`, maxMs: 7000 });
        const po = await najdiPost(store, p.klient, p.id);
        return json({ ok: true, post: po.p });
      }
      return json({ ok: true, post: p });
    }

    if (cast === 'komentar') {
      const n = await najdiPost(store, q('klient'), q('id'));
      if (!n) return json({ chyba: 'Post neexistuje, možno ho medzitým niekto zmazal.' }, 404);
      if (m === 'POST') {
        const b = await telo(req, 20000);
        const text = txt(b.text, 3000);
        if (!text) return json({ chyba: 'Napíšte komentár.' }, 400);
        pridajKomentar(n.p, ja.meno, text, 'tim', Boolean(b.interny), kdeKomentar(b, n.p));
        await store.setJSON(n.kluc, n.p);
        await upozorniAutora(store, n.p, ja, 'komentar', text);
        return json({ ok: true, post: n.p });
      } else if (m === 'DELETE') {
        n.p.komentare = (n.p.komentare || []).filter((k) => k.id !== q('k'));
      } else return json({ chyba: 'Nepodporovaná metóda.' }, 405);
      await store.setJSON(n.kluc, n.p);
      return json({ ok: true, post: n.p });
    }

    if (cast === 'klienti') {
      if (m === 'GET') {
        const { blobs } = await store.list({ prefix: 'klienti/' });
        const klienti = (await Promise.all(blobs.map(({ key }) => store.get(key, { type: 'json' })))).filter(Boolean);
        klienti.sort((a, b) => a.nazov.localeCompare(b.nazov, 'sk'));
        return json({ klienti });
      }
      if (m === 'POST') {
        const b = await telo(req);
        const nazov = txt(b.nazov, 120);
        if (!nazov) return json({ chyba: 'Napíšte názov klienta.' }, 400);
        const teraz = new Date().toISOString();
        const k = vycistiKlienta({ ...b, nazov }, { id: nove('kl'), vytvorene: teraz, kod: novyKod() });
        await store.setJSON(`klienti/${k.id}`, k);
        await store.set(`kody/${k.kod}`, k.id);
        return json({ ok: true, klient: k }, 201);
      }
      const id = q('id');
      const pred = ID.test(id) && (await store.get(`klienti/${id}`, { type: 'json' }));
      if (!pred) return json({ chyba: 'Neznámy klient.' }, 404);
      if (m === 'PUT') {
        const b = await telo(req);
        if (b.upravene && pred.upravene && b.upravene !== pred.upravene) {
          return json({ chyba: 'Klienta medzitým upravil niekto iný. Obnovte stránku.', klient: pred }, 409);
        }
        const k = vycistiKlienta(b, pred);
        const zly = k.kontakty.find((o) => !EMAIL.test(o.email));
        if (zly) return json({ chyba: `Skontrolujte e-mail pri kontakte ${zly.meno || zly.email || ''}`.trim() + '.' }, 400);
        await store.setJSON(`klienti/${id}`, k);
        return json({ ok: true, klient: k });
      }
      if (m === 'DELETE') {
        for (const prefix of [`posty/${id}/`, `kde/${id}/`, `subory/${id}/`, `rad/${id}/`]) {
          const { blobs } = await store.list({ prefix });
          await Promise.all(blobs.map(({ key }) => store.delete(key)));
        }
        if (pred.kod) await store.delete(`kody/${pred.kod}`);
        await store.delete(`klienti/${id}`);
        return json({ ok: true });
      }
      return json({ chyba: 'Nepodporovaná metóda.' }, 405);
    }

    if (cast === 'posty') {
      if (m === 'GET') {
        const mesiac = q('mesiac');
        if (!MESIAC.test(mesiac)) return json({ chyba: 'Chýba mesiac.' }, 400);
        let ids;
        if (q('klient')) ids = [q('klient')].filter((x) => ID.test(x));
        else ids = (await store.list({ prefix: 'klienti/' })).blobs.map(({ key }) => key.slice(8));
        const posty = (await Promise.all(ids.map((id) => postyMesiaca(store, id, mesiac)))).flat();
        posty.sort((a, b) => (a.datum + (a.cas || '99')).localeCompare(b.datum + (b.cas || '99')));
        return json({ posty });
      }
      if (m === 'POST') {
        const b = await telo(req);
        const klient = ID.test(b.klient || '') && (await store.get(`klienti/${b.klient}`, { type: 'json' }));
        if (!klient) return json({ chyba: 'Vyberte klienta.' }, 400);
        if (!DATUM.test(b.datum || '')) return json({ chyba: 'Vyberte dátum.' }, 400);
        const p = vycistiPost(b, klient, null, ja);
        const mes = p.datum.slice(0, 7);
        await store.setJSON(`posty/${klient.id}/${mes}/${p.id}`, p);
        await store.set(`kde/${klient.id}/${p.id}`, mes);
        return json({ ok: true, post: p }, 201);
      }
      const kid = q('klient'), id = q('id');
      if (!ID.test(kid) || !ID.test(id)) return json({ chyba: 'Neznámy post.' }, 404);
      const mes = await store.get(`kde/${kid}/${id}`);
      const pred = mes && (await store.get(`posty/${kid}/${mes}/${id}`, { type: 'json' }));
      if (!pred) return json({ chyba: 'Post neexistuje, možno ho medzitým niekto zmazal.' }, 404);
      if (m === 'PUT') {
        const b = await telo(req);
        if (b.upravene && b.upravene !== pred.upravene) {
          return json({ chyba: `Post medzitým upravil(a) ${pred.upravil}. Obnovte ho a zmeny urobte znova.`, post: pred }, 409);
        }
        const klient = await store.get(`klienti/${kid}`, { type: 'json' });
        if (!klient) return json({ chyba: 'Neznámy klient.' }, 404);
        const p = vycistiPost(b, klient, pred, ja);
        const novyMes = p.datum.slice(0, 7);
        await store.setJSON(`posty/${kid}/${novyMes}/${id}`, p);
        if (novyMes !== mes) {
          await store.set(`kde/${kid}/${id}`, novyMes);
          await store.delete(`posty/${kid}/${mes}/${id}`);
        }
        if (p.publikovanie && Object.values(p.publikovanie.siete).every((x) => x.stav === 'caka')) {
          if (p.stav !== 'schvalene' || !p.cas) {
            delete p.publikovanie;
            p.historia = zapis(p.historia, ja.meno, 'naplánovanie zrušené (post už nie je schválený alebo nemá čas)');
            await store.setJSON(`posty/${kid}/${novyMes}/${id}`, p);
          } else if (p.publikovanie.cas_utc !== casUtc(p.datum, p.cas)) {
            p.publikovanie.cas_utc = casUtc(p.datum, p.cas);
            await store.setJSON(`posty/${kid}/${novyMes}/${id}`, p);
          }
          await ulozRad(store, p);
        }
        const ostava = new Set(p.media);
        await Promise.all((pred.media || []).filter((f) => !ostava.has(f)).map((f) => zmazSubor(store, kid, f)));
        return json({ ok: true, post: p });
      }
      if (m === 'DELETE') {
        await store.delete(`posty/${kid}/${mes}/${id}`);
        await store.delete(`kde/${kid}/${id}`);
        await store.delete(`rad/${kid}/${id}`);
        await Promise.all((pred.media || []).map((f) => zmazSubor(store, kid, f)));
        return json({ ok: true });
      }
      return json({ chyba: 'Nepodporovaná metóda.' }, 405);
    }

    return json({ chyba: 'Nenájdené.' }, 404);
  } catch (e) {
    if (e.status) return json({ chyba: e.message }, e.status);
    throw e;
  }
}

export default async (req) => handle(req, getStore({ name: 'plan', consistency: 'strong' }));
