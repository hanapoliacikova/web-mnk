// MNK Plánovač: e-mailové upozornenia (napr. nový komentár autorovi postu) cez Resend (resend.com).
// V Netlify: RESEND_API_KEY a voliteľne MAIL_OD (predvolene "MNK Plánovač <plan@marketingnakluc.sk>").
// Bez kľúča sa nič neposiela a plán funguje ďalej.
export const mailNastaveny = () => Boolean(process.env.RESEND_API_KEY);
const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function posliMail({ komu, predmet, riadky, odkaz, tlacidlo = 'Otvoriť v MNK Plánovači' }) {
  if (!mailNastaveny()) return { ok: false, chyba: 'V Netlify chýba RESEND_API_KEY (alebo po jeho pridaní neprebehol nový deploy).' };
  if (!komu) return { ok: false, chyba: 'Chýba adresa príjemcu.' };
  const text = riadky.join('\n\n') + (odkaz ? `\n\n${tlacidlo}: ${odkaz}` : '');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#262626;max-width:560px">` +
    riadky.map((r) => `<p style="margin:0 0 12px;white-space:pre-wrap">${esc(r)}</p>`).join('') +
    (odkaz ? `<p style="margin:20px 0"><a href="${esc(odkaz)}" style="background:#226D6E;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(tlacidlo)}</a></p>` : '') +
    `<p style="margin:24px 0 0;font-size:12px;color:#5A5A5C">MNK Plánovač · Marketing na kľúč</p></div>`;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_OD || 'MNK Plánovač <plan@marketingnakluc.sk>', to: [komu], subject: predmet, text, html }),
      signal: AbortSignal.timeout(6000),
    });
    if (r.ok) return { ok: true };
    const t = await r.text().catch(() => '');
    console.error('MNK Plánovač e-mail', r.status, t);
    let msg = t; try { msg = JSON.parse(t).message || t; } catch (e) { /* text */ }
    return { ok: false, chyba: `Resend ${r.status}: ${msg}` };
  } catch (e) {
    console.error('MNK Plánovač e-mail', e.message);
    return { ok: false, chyba: 'Resend neodpovedá: ' + e.message };
  }
}
