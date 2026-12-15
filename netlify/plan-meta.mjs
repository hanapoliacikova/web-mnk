// MNK Plánovač, fáza 2: zverejňovanie na Instagram a Facebook cez Meta Graph API.
// Token systémového používateľa z Business Managera MNK je v Netlify ako META_TOKEN.
// Zverejnenie beží po krokoch (videá sa na strane Mety spracúvajú), každý krok uloží stav do postu:
//   post.publikovanie = { cas_utc, siete: { ig: {stav, krok, kontajner, deti[], id, odkaz, chyba}, fb: {...} } }
//   stav siete: caka | spracuva | hotovo | chyba
const VERZIA = process.env.META_API_VERZIA || 'v22.0';
const GRAPH = `https://graph.facebook.com/${VERZIA}`;

export const metaNastavene = () => Boolean(process.env.META_TOKEN);
export const SIETE_META = ['ig', 'fb'];

export function verejnaAdresa(cesta) {
  const zaklad = (process.env.URL || 'https://marketingnakluc.sk').replace(/\/+$/, '');
  return zaklad + cesta;
}
const jeVideo = (f) => /\.(mp4|webm|mov)$/i.test(f);
// Instagram berie len JPG: iný obrázok (PNG, WebP, GIF) mu pošleme cez Netlify Image CDN prevedený na JPG
export function adresaPreIg(cesta) {
  if (jeVideo(cesta) || /\.jpe?g$/i.test(cesta)) return verejnaAdresa(cesta);
  return verejnaAdresa('/.netlify/images?url=' + encodeURIComponent(cesta) + '&fm=jpg&q=90');
}

export async function graph(metoda, cesta, parametre = {}, token = process.env.META_TOKEN) {
  const url = new URL(GRAPH + cesta);
  const telo = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...parametre, access_token: token })) {
    if (v === undefined || v === null) continue;
    (metoda === 'GET' ? url.searchParams : telo).set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  const r = await fetch(url, metoda === 'GET' ? {} : { method: metoda, body: telo });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {};
    throw Object.assign(new Error(e.error_user_msg || e.message || `Meta odpovedala chybou ${r.status}.`), { meta: e, status: r.status });
  }
  return j;
}

// Stránky a IG účty, ku ktorým má token prístup (na výber pri klientovi).
export async function zoznamUctov() {
  const ucty = [];
  let dalsi = '/me/accounts';
  let param = { fields: 'id,name,instagram_business_account{id,username}', limit: 100 };
  for (let i = 0; i < 10 && dalsi; i++) {
    const j = await graph('GET', dalsi, param);
    for (const p of j.data || []) {
      ucty.push({ siet: 'fb', id: p.id, nazov: p.name });
      if (p.instagram_business_account) {
        ucty.push({ siet: 'ig', id: p.instagram_business_account.id, nazov: '@' + p.instagram_business_account.username, stranka: p.id });
      }
    }
    const n = j.paging && j.paging.next;
    if (!n) break;
    const u = new URL(n);
    dalsi = u.pathname.replace(/^\/v[\d.]+/, '');
    param = Object.fromEntries([...u.searchParams].filter(([k]) => k !== 'access_token'));
  }
  return ucty;
}

const tokenyStranok = new Map();
async function tokenStranky(id) {
  if (!tokenyStranok.has(id)) tokenyStranok.set(id, (await graph('GET', `/${id}`, { fields: 'access_token' })).access_token);
  return tokenyStranok.get(id);
}

// Čas postu v Bratislave/Prahe -> UTC ISO
export function casUtc(datum, cas) {
  if (!datum || !cas) return '';
  const [r, m, d] = datum.split('-').map(Number), [h, min] = cas.split(':').map(Number);
  const odhad = Date.UTC(r, m - 1, d, h, min);
  const casti = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Bratislava', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(odhad)).reduce((a, p) => ({ ...a, [p.type]: Number(p.value) }), {});
  const lokal = Date.UTC(casti.year, casti.month - 1, casti.day, casti.hour, casti.minute);
  return new Date(odhad - (lokal - odhad)).toISOString();
}

// Čo z postu vieme cez API zverejniť; vráti text chyby alebo ''.
export function kontrola(post, siet) {
  const m = post.media || [];
  if (siet === 'ig') {
    if (post.typ === 'text') return 'Instagram nedovoľuje post bez vizuálu.';
    if (!m.length) return 'Chýba vizuál.';
    if (m.length > 10) return 'Instagram karusel má najviac 10 vizuálov.';
    if ((post.typ === 'story') && m.length > 1) return 'Story cez API je jeden vizuál.';
    if ((post.text || '').length > 2200) return 'Text je dlhší ako 2 200 znakov.';
  }
  if (siet === 'fb') {
    if (m.length > 1 && m.some(jeVideo)) return 'Facebook cez API nespojí video a fotky do jedného postu.';
    if (post.typ === 'story') return 'Facebook Story cez API zatiaľ nezverejňujeme.';
  }
  return '';
}

// ---------- Instagram ----------
async function igKrok(post, ucet, s) {
  const m = post.media.map(adresaPreIg);
  const caption = post.text || '';
  if (s.krok === 'zaciatok') {
    if (post.typ === 'story') {
      const f = m[0];
      s.kontajner = (await graph('POST', `/${ucet}/media`, { media_type: 'STORIES', [jeVideo(f) ? 'video_url' : 'image_url']: f })).id;
    } else if (m.length > 1) {
      // všetky vizuály naraz, inak karusel s 6 obrázkami nestihne limit funkcie
      s.deti = await Promise.all(m.map(async (f) => (await graph('POST', `/${ucet}/media`, jeVideo(f)
        ? { media_type: 'VIDEO', video_url: f, is_carousel_item: true }
        : { image_url: f, is_carousel_item: true })).id));
      s.krok = 'deti';
      return igKrok(post, ucet, s);
    } else if (jeVideo(m[0])) {
      s.kontajner = (await graph('POST', `/${ucet}/media`, { media_type: 'REELS', video_url: m[0], caption, share_to_feed: true })).id;
    } else {
      s.kontajner = (await graph('POST', `/${ucet}/media`, { image_url: m[0], caption })).id;
    }
    s.krok = 'spracovanie';
  }
  if (s.krok === 'deti') {
    for (const id of s.deti) {
      const st = (await graph('GET', `/${id}`, { fields: 'status_code' })).status_code;
      if (st === 'ERROR' || st === 'EXPIRED') throw new Error('Instagram nevedel spracovať jeden z vizuálov karuselu.');
      if (st && st !== 'FINISHED') { s.stav = 'spracuva'; return; }
    }
    s.kontajner = (await graph('POST', `/${ucet}/media`, { media_type: 'CAROUSEL', children: s.deti.join(','), caption })).id;
    s.krok = 'spracovanie';
  }
  if (s.krok === 'spracovanie') {
    const st = (await graph('GET', `/${s.kontajner}`, { fields: 'status_code' })).status_code;
    if (st === 'ERROR' || st === 'EXPIRED') throw new Error('Instagram nevedel spracovať vizuál (formát, rozmer alebo dĺžka videa).');
    if (st && st !== 'FINISHED') { s.stav = 'spracuva'; return; }
    s.id = (await graph('POST', `/${ucet}/media_publish`, { creation_id: s.kontajner })).id;
    s.odkaz = (await graph('GET', `/${s.id}`, { fields: 'permalink' }).catch(() => ({}))).permalink || '';
    s.krok = 'hotovo'; s.stav = 'hotovo';
  }
}

// ---------- Facebook ----------
async function fbKrok(post, stranka, s) {
  const token = await tokenStranky(stranka);
  const m = post.media.map(verejnaAdresa);
  const message = post.text_fb || post.text || '';
  let id;
  if (!m.length) {
    id = (await graph('POST', `/${stranka}/feed`, { message }, token)).id;
  } else if (m.length === 1 && jeVideo(m[0])) {
    id = (await graph('POST', `/${stranka}/videos`, { file_url: m[0], description: message }, token)).id;
  } else if (m.length === 1) {
    const j = await graph('POST', `/${stranka}/photos`, { url: m[0], message }, token);
    id = j.post_id || j.id;
  } else {
    const fotky = await Promise.all(m.map(async (f) => ({ media_fbid: (await graph('POST', `/${stranka}/photos`, { url: f, published: false }, token)).id })));
    id = (await graph('POST', `/${stranka}/feed`, { message, attached_media: fotky }, token)).id;
  }
  s.id = id;
  s.odkaz = `https://www.facebook.com/${id}`;
  s.krok = 'hotovo'; s.stav = 'hotovo';
}

// Jeden krok zverejnenia pre všetky siete postu. Vráti true, ak je post celý hotový (aj s chybami).
export async function krokZverejnenia(post, klient) {
  const pub = post.publikovanie;
  // Instagram a Facebook súčasne
  await Promise.all(Object.keys(pub.siete).map(async (siet) => {
    const s = pub.siete[siet];
    if (s.stav === 'hotovo' || s.stav === 'chyba') return;
    const kanal = klient.kanaly.find((k) => k.siet === siet && k.meta_id);
    try {
      if (!kanal) throw new Error(`Klient nemá prepojený ${siet === 'ig' ? 'Instagram' : 'Facebook'} účet.`);
      const zle = kontrola(post, siet);
      if (zle) throw new Error(zle);
      s.stav = 'spracuva';
      if (siet === 'ig') await igKrok(post, kanal.meta_id, s);
      else await fbKrok(post, kanal.meta_id, s);
    } catch (e) {
      s.stav = 'chyba'; s.chyba = e.message;
    }
    s.cas = new Date().toISOString();
  }));
  return Object.values(pub.siete).every((s) => s.stav === 'hotovo' || s.stav === 'chyba');
}
