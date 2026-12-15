# marketingnakluc.sk

Statický web Marketing na kľúč. Žiadny build, čisté HTML a CSS.

## Štruktúra

| Stránka | Súbor |
|---|---|
| Domov | `index.html` |
| Ako pracujeme s AI | `ako-pracujeme-s-ai/index.html` |
| MNK Studio | `studio/index.html` |
| Filmový marketing | `filmovy-marketing/index.html` |
| Tím | `tim/index.html` |
| Blog (zoznam článkov) | `blog/index.html` |
| Článok blogu | `blog/<adresa-clanku>/index.html` |
| Poďakovanie po odoslaní formulára | `dakujeme/index.html` |

Štýly sú v `assets/css/style.css` (farby ako premenné na začiatku), skript pre mobilné menu a filter portfólia v `assets/js/main.js`, fotky a logo v `assets/img/`.

Menu a pätička sú v každej stránke rovnaké. Pri zmene ich treba upraviť vo všetkých `index.html`.

## Blog

Nový článok: skopíruj priečinok existujúceho článku v `blog/`, premenuj ho na adresu článku, uprav texty (title, description, canonical, JSON-LD, obsah) a pridaj odkaz na začiatok zoznamu v `blog/index.html` a riadok do `sitemap.xml`. Česká verzia: pridaj článok do `PAGES` (a adresu do `LINKS`) v `tools/cz/build.py`, nadpis a adresu do `JSONLD`, preklady textov do `tools/cz/preklad.json`, spusti `python3 tools/cz/build.py` a pridaj riadok do `cz/sitemap.xml`.

## Lokálny náhľad

```
python3 -m http.server 8000
```

a otvoriť http://localhost:8000.

## Hosting

Pripravené pre Netlify (`netlify.toml`, kontaktný formulár cez Netlify Forms). Publikuje sa koreňový priečinok bez buildu.

## Písma a logo

Nadpisy Bebas Neue, text Inter (Google Fonts). Logo je obrázok, písmo loga (Coves) má len osobnú licenciu a na webe sa ako font nepoužíva.

## Česká verzia (marketingnaklic.cz)

Česká verzia je v priečinku `/cz` a generuje sa zo slovenských stránok:

```
python3 tools/cz/build.py
```

Preklady sú v `tools/cz/preklad.json`. Po každej zmene slovenského textu doplň preklad a spusti skript znova. Text bez prekladu skript vypíše a v českej verzii ostane po slovensky. Doména marketingnaklic.cz sa na `/cz` mapuje v `netlify.toml`.

## Schvaľovanie kreatív (marketingnakluc.sk/schvalovanie/…)

Každý klient má vlastnú tajnú adresu, napríklad `/schvalovanie/ukazka-7f3k/`. Klient pri každom variante klikne Schváliť alebo Upraviť s poznámkou. Tím vidí všetkých klientov na `/schvalovanie/prehlad/` (heslo).

**Nový klient alebo nové kolo kreatív (bežný postup, bez GitHubu)**

Na `/interne/kreativy/` (heslo tímu): Nová kampaň, pridať varianty, nahrať obrázky alebo videá (viac súborov = karusel), dopísať texty a Uložiť. Hore je odkaz pre klienta na skopírovanie. Veľké fotky sa pri nahrávaní zmenšia na 2400 px, videá do 200 MB sa nahrávajú po kúskoch. Keď sa variant po uložení zmení, dostane novú verziu a vráti sa klientovi na schválenie. Kampane a súbory ukladá `netlify/functions/kreativy.mjs` do Netlify Blobs (store `kreativy`).

**Kópia na Google Drive klienta**

Keď pri kampani vyplníte odkaz na priečinok klienta na Drive, Google skript `tools/google-drive/Kod.gs` (beží pod účtom marketingnakluc@gmail.com každých 5 minút) udržiava v jeho zložke GRAFIKA: `1 ROZPRACOVANÉ` (pre grafičku), `2 NA SCHVÁLENÍ`, `3 NA ÚPRAVU` (poznámka klienta v popise súboru), `4 SCHVÁLENÉ`, `5 ARCHÍV` (staré verzie), v každej podzložku kampane, a tabuľku `Stav kreatív`. Súbory nad 45 MB sa na Drive nekopírujú (obmedzenie Google skriptov), v tabuľke je pri nich odkaz na web.

Nastavenie skriptu (raz): script.google.com pod marketingnakluc@gmail.com, Nový projekt, vložiť obsah `Kod.gs`, do `HESLO` dať heslo tímu (TIM_HESLO), uložiť, spustiť funkciu `nastav` a povoliť prístup.

**Starší spôsob cez repo** (napr. ukážka)

1. Vytvoriť priečinok `schvalovanie/<klient>-<náhodný kód>/` (napr. `bartos-k7q2`, len malé písmená, čísla a pomlčky).
2. Do neho dať obrázky (JPG, PNG, WEBP, SVG) alebo videá (MP4) a súbor `kampan.json` podľa vzoru v `schvalovanie/ukazka-7f3k/kampan.json`. Karusel = viac súborov v `obrazky`.
3. Pridať klienta do `netlify/schvalovanie-klienti.mjs`. Bez toho klient nemôže nič uložiť.
4. Po nasadení poslať klientovi odkaz.

Nové kolo: pridať varianty s novým `id` (napr. `a2`), staré rozhodnutia ostanú uložené.

**Technika:** spoločná stránka `schvalovanie/_stranka.html` + `app.js` + `app.css` (presmerovanie v `netlify.toml`). Stav sa ukladá cez Netlify Function `netlify/functions/schvalovanie.mjs` do Netlify Blobs (store `schvalovanie`). Heslo prehľadu je premenná prostredia `TIM_HESLO` v Netlify (spoločná pre všetky interné stránky) (Site configuration, Environment variables). Stránky majú noindex a sú vylúčené v `robots.txt`.

## Interné nástroje tímu (marketingnakluc.sk/interne/)

Rozcestník `/interne/` vedie na Prehľad schvaľovania a na **Denník AI videí** (`/interne/dennik-ai-videi/`). Denník je prenesený z artefaktu v Claude: projekty, hodiny, kredity a kroky po fázach sa ukladajú cez `netlify/functions/dennik.mjs` do Netlify Blobs (store `dennik`). Projekty z pôvodného artefaktu sa zapíšu pri prvom otvorení (`netlify/dennik-seed.mjs`).

Všetky interné stránky chráni jedno heslo tímu, premenná `TIM_HESLO` v Netlify. Majú noindex a sú vylúčené v `robots.txt`; nikam z verejného webu na ne nevedie odkaz.

## MNK Plánovač (marketingnakluc.sk/interne/plan/)

Plánovanie postov na sociálne siete, náhrada Kontentina. Každý člen tímu má vlastné prihlasovacie meno a heslo. Účty zakladá správca v časti **Tím** po zadaní hesla tímu (`TIM_HESLO`), kolega si potom heslo zmení cez Zmeniť heslo.

- **Klienti a kampane:** klient, jeho účty na sieťach (Instagram, Facebook, TikTok, LinkedIn) a kampane (napr. filmy) s farbou v kalendári.
- **Kalendár:** mesiac, filter klient a kampaň, nový post kliknutím na deň, presun potiahnutím. Na mobile sa ukáže ako zoznam dní s postami.
- **Post:** vizuály (obrázky aj video do 200 MB, viac súborov = karusel, poradie šípkami), text, siete a náhľad, ako bude post vyzerať na Instagrame (feed, karusel, Reels, Story), Facebooku, TikToku a LinkedIne. Veľké fotky sa pri nahrávaní zmenšia na 2400 px. Vizuály sa ukladajú do store `plan` pod `subory/<klient>/` a zmažú sa spolu s postom.
- **Schvaľovanie:** stav postu (koncept, interná kontrola, u klienta, na úpravu, schválené, zverejnené), komentáre tímu (aj len pre tím, klient ich nevidí) a história postu. Tlačidlo **Poslať klientovi** pošle koncepty vybraného klienta v mesiaci na schválenie a ukáže odkaz.
- **Klient:** tajný odkaz `/plan/<kód>/` (stránka `plan/_stranka.html`), bez účtu, podpíše sa menom. Vidí len posty poslané na schválenie, bez poznámok tímu. Schváli post, napíše komentár alebo pošle na úpravu, prípadne **Schváliť celý plán** za mesiac. Nový odkaz v časti Klienti a kampane zruší starý.
- **Zverejnenie (fáza 2):** schválený post s časom sa dá **Naplánovať** alebo **Zverejniť teraz** na Instagram a Facebook cez Meta Graph API (`netlify/plan-meta.mjs`). Naplánované posty sú v `rad/<klient>/<id>` a spracuje ich `netlify/functions/plan-publikuj.mjs` každých 5 minút (videá po krokoch, kým ich Meta spracuje). Potrebuje premennú `META_TOKEN` (token systémového používateľa z Business Managera MNK s oprávneniami pages_manage_posts, pages_read_engagement, pages_show_list, instagram_basic, instagram_content_publish, business_management). Účty sa prepoja pri klientovi v časti Klienti a kampane. Instagram cez API berie len JPG, preto sa PNG a WebP pri nahraní prevedú na JPG. TikTok a LinkedIn sa zatiaľ zverejňujú ručne.

Dáta ukladá `netlify/functions/plan.mjs` do Netlify Blobs (store `plan`). Heslá sú uložené ako scrypt hash, prihlásenie platí 30 dní. Ďalšie kroky (PDF export, zverejnenie na TikTok a LinkedIn) sú opísané v návrhu MNK Plánovač.

**Upozornenia e-mailom** (`netlify/plan-mail.mjs`): autor postu dostane e-mail, keď post okomentuje kolega alebo klient, keď klient žiada úpravu alebo post schváli (pri Schváliť celý plán jeden súhrnný e-mail). Posiela sa cez Resend: v Netlify nastaviť `RESEND_API_KEY` (secret), voliteľne `MAIL_OD`, predvolene `MNK Plánovač <plan@marketingnakluc.sk>` (doména musí byť v Resend overená). Bez kľúča sa nič neposiela. E-mail člena tímu sa dopĺňa v sekcii Tím.
