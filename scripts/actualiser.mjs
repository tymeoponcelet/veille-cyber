#!/usr/bin/env node
/**
 * Récupère tous les flux listés dans feeds.opml et génère data/actus.js.
 * Aucune dépendance : Node 18+ suffit (fetch intégré).
 *
 *   node scripts/actualiser.mjs
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = join(dirname(fileURLToPath(import.meta.url)), "..");
const FICHIER_OPML = join(RACINE, "feeds.opml");
const FICHIER_SORTIE = join(RACINE, "data", "actus.js");
const FICHIER_CACHE_IMAGES = join(RACINE, "data", "cache-images.json");
const MAX_PAGES_VISITEES = 300; // pages d'articles visitées par lancement pour trouver une image

const MAX_PAR_FLUX = 40;      // articles gardés par flux
const MAX_TOTAL = 700;        // articles gardés au total
const AGE_MAX_JOURS = 45;     // on ignore les articles plus anciens
const DELAI_MS = 20000;       // délai max par flux
const EN_PARALLELE = 6;
const LONGUEUR_RESUME = 280;

/* ---------- Décodage texte ---------- */
const ENTITES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", bull: "•", euro: "€", copy: "©",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", auml: "ä", ccedil: "ç",
  icirc: "î", iuml: "ï", ocirc: "ô", ouml: "ö", ucirc: "û", ugrave: "ù", uuml: "ü", oelig: "œ", aelig: "æ",
  Eacute: "É", Egrave: "È", Ecirc: "Ê", Agrave: "À", Ccedil: "Ç", Ocirc: "Ô", OElig: "Œ", deg: "°", times: "×",
};

function decoderEntites(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return m; }
    }
    return ENTITES[e] ?? m;
  });
}

const sansCdata = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

// Certains flux échappent leur contenu plusieurs fois (&amp;#39; …) : on décode jusqu'à stabilité
function decoderTout(s) {
  for (let i = 0; i < 4; i++) {
    const d = decoderEntites(s);
    if (d === s) break;
    s = d;
  }
  return s;
}

function texteBrut(s = "") {
  let t = decoderTout(sansCdata(s));
  t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  t = decoderTout(t).replace(/\*\*/g, "");
  return t.replace(/\s+/g, " ").trim();
}

function nettoyerLien(u) {
  try {
    const url = new URL(u);
    for (const p of [...url.searchParams.keys()]) if (/^utm_/i.test(p)) url.searchParams.delete(p);
    return url.toString();
  } catch {
    return u;
  }
}

function couper(s, n) {
  if (s.length <= n) return s;
  const c = s.slice(0, n);
  return c.slice(0, c.lastIndexOf(" ") > n * 0.6 ? c.lastIndexOf(" ") : n).replace(/[\s,;:.–-]+$/, "") + "…";
}

/* ---------- Mini parseur XML ---------- */
const echapperRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function balise(bloc, noms) {
  for (const nom of noms) {
    const m = bloc.match(new RegExp(`<${echapperRegex(nom)}(?:\\s[^>]*)?>([\\s\\S]*?)</${echapperRegex(nom)}>`, "i"));
    if (m && m[1].trim()) return m[1];
  }
  return "";
}

function attributs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = decoderEntites(m[3] ?? m[4] ?? "");
  return out;
}

function lien(bloc) {
  // Atom : <link rel="alternate" href="..."/>
  const liens = [...bloc.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => attributs(m[1])).filter((a) => a.href);
  const alt = liens.find((a) => !a.rel || a.rel === "alternate");
  if (alt) return alt.href;
  // RSS : <link>...</link>
  const rss = texteBrut(balise(bloc, ["link"]));
  if (rss) return rss;
  const guid = bloc.match(/<guid(?:\s[^>]*)?>([\s\S]*?)<\/guid>/i);
  if (guid && /^https?:\/\//.test(texteBrut(guid[1]))) return texteBrut(guid[1]);
  return "";
}

/* Image d'illustration : balises média, pièce jointe, ou première image du contenu */
const EST_IMAGE = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;
const IMAGE_PARASITE = /(feedburner|feeds\.feedblitz|pixel|tracking|gravatar\.com|\/emoji\/|wp-includes\/images\/smilies|share|1x1|spacer)/i;

function image(bloc, lienArticle) {
  const candidats = [];
  for (const m of bloc.matchAll(/<(media:content|media:thumbnail|enclosure|link)\b([^>]*?)\/?>/gi)) {
    const a = attributs(m[2]);
    const url = a.url || a.href;
    if (!url) continue;
    const balise = m[1].toLowerCase();
    if (balise === "link" && a.rel !== "enclosure") continue;
    const typeImage = (a.type || "").startsWith("image/") || a.medium === "image" || balise === "media:thumbnail";
    if (typeImage || EST_IMAGE.test(url)) candidats.push(url);
  }
  const contenu = decoderTout(sansCdata(balise(bloc, ["content:encoded", "description", "content", "summary"])));
  for (const m of contenu.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    if (/\b(width|height)\s*=\s*["']?1["'\s>]/i.test(m[0])) continue; // pixels espions
    candidats.push(m[1]);
  }
  for (const c of candidats) {
    try {
      const url = new URL(decoderTout(c.trim()), lienArticle || undefined);
      if (/^https?:$/.test(url.protocol) && !IMAGE_PARASITE.test(url.href)) return url.href.replace(/^http:/, "https:");
    } catch { /* URL invalide */ }
  }
  return "";
}

function lireArticles(xml) {
  const blocs = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocs.map((b) => {
    const brutDate = texteBrut(balise(b, ["pubDate", "published", "updated", "dc:date", "date"]));
    const t = Date.parse(brutDate);
    const lienArticle = nettoyerLien(lien(b));
    return {
      titre: texteBrut(balise(b, ["title"])),
      lien: lienArticle,
      image: image(b, lienArticle),
      date: Number.isNaN(t) ? null : new Date(t).toISOString(),
      resume: couper(texteBrut(balise(b, ["description", "summary", "content:encoded", "content"])), LONGUEUR_RESUME),
    };
  });
}

/* ---------- OPML ---------- */
function lireOpml(xml) {
  const flux = [];
  const pile = [];
  for (const m of xml.matchAll(/<(\/?)outline\b([^>]*?)(\/?)>/gi)) {
    const [, fermante, attrs, autoFermante] = m;
    if (fermante) { pile.pop(); continue; }
    const a = attributs(attrs);
    if (a.xmlurl) {
      flux.push({
        nom: a.title || a.text || a.xmlurl,
        url: a.xmlurl,
        site: a.htmlurl || "",
        dossier: pile.filter(Boolean).at(-1) || "Sans dossier",
      });
      if (!autoFermante) pile.push(null);
    } else if (!autoFermante) {
      pile.push(a.title || a.text || null);
    }
  }
  return flux;
}

/* ---------- Récupération ---------- */
async function telecharger(url) {
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), DELAI_MS);
  try {
    const rep = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; VeilleRSS/1.0)",
        Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
      },
    });
    if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
    const octets = new Uint8Array(await rep.arrayBuffer());
    const debut = new TextDecoder("latin1").decode(octets.slice(0, 200));
    const encodage = debut.match(/encoding=["']([\w-]+)["']/i)?.[1] || "utf-8";
    try { return new TextDecoder(encodage).decode(octets); } catch { return new TextDecoder("utf-8").decode(octets); }
  } finally {
    clearTimeout(minuterie);
  }
}

async function parLots(elements, n, fn) {
  const resultats = new Array(elements.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, elements.length) }, async () => {
      while (i < elements.length) {
        const k = i++;
        resultats[k] = await fn(elements[k], k);
      }
    })
  );
  return resultats;
}

/* Lit le début de la page d'un article pour y trouver og:image / twitter:image */
async function imageDeLaPage(url) {
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), 10000);
  try {
    const rep = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; VeilleRSS/1.0)", Accept: "text/html" },
    });
    if (!rep.ok || !(rep.headers.get("content-type") || "").includes("html")) return "";
    // On ne lit que l'en-tête HTML (<head>), pas toute la page
    const lecteur = rep.body.getReader();
    const decodeur = new TextDecoder();
    let html = "";
    while (html.length < 400000) {
      const { done, value } = await lecteur.read();
      if (done) break;
      html += decodeur.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    lecteur.cancel().catch(() => {});
    const metas = [...html.matchAll(/<meta\b([^>]*)>/gi)].map((m) => attributs(m[1]));
    for (const nom of ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]) {
      const meta = metas.find((a) => (a.property || a.name || "").toLowerCase() === nom && a.content);
      if (!meta) continue;
      const img = new URL(meta.content.trim(), rep.url || url);
      if (/^https?:$/.test(img.protocol) && !IMAGE_PARASITE.test(img.href)) return img.href.replace(/^http:/, "https:");
    }
    return "";
  } catch {
    return "";
  } finally {
    clearTimeout(minuterie);
  }
}

const idDe = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);
const urlValide = (u) => /^https?:\/\//i.test(u);

/* ---------- Programme principal ---------- */
const flux = lireOpml(await readFile(FICHIER_OPML, "utf8"));
if (!flux.length) {
  console.error("Aucun flux trouvé dans feeds.opml");
  process.exit(1);
}

const limite = Date.now() - AGE_MAX_JOURS * 86400000;
const futur = Date.now() + 86400000;

const bilan = await parLots(flux, EN_PARALLELE, async (f, index) => {
  try {
    const articles = lireArticles(await telecharger(f.url))
      .filter((a) => a.titre && urlValide(a.lien))
      .filter((a) => !a.date || (Date.parse(a.date) > limite && Date.parse(a.date) < futur))
      .slice(0, MAX_PAR_FLUX)
      .map((a) => ({ id: idDe(a.lien), ...a, source: index }));
    console.log(`  ok      ${String(articles.length).padStart(3)}  ${f.nom}`);
    return { articles, etat: "ok" };
  } catch (e) {
    const message = e.name === "AbortError" ? "délai dépassé" : e.message;
    console.log(`  ERREUR       ${f.nom} (${message})`);
    return { articles: [], etat: "erreur", message };
  }
});

const vus = new Set();
const articles = bilan
  .flatMap((b) => b.articles)
  .filter((a) => (vus.has(a.id) ? false : vus.add(a.id)))
  .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
  .slice(0, MAX_TOTAL);

/* ---------- Images manquantes : balise og:image de la page de l'article ---------- */
let cache = {};
try { cache = JSON.parse(await readFile(FICHIER_CACHE_IMAGES, "utf8")); } catch { /* premier lancement */ }

const aVisiter = articles.filter((a) => !a.image && !(a.lien in cache)).slice(0, MAX_PAGES_VISITEES);
let trouvees = 0;
await parLots(aVisiter, 8, async (a) => {
  const img = await imageDeLaPage(a.lien);
  cache[a.lien] = img;
  if (img) trouvees++;
});
for (const a of articles) if (!a.image && cache[a.lien]) a.image = cache[a.lien];

// Une même image sur 3 articles ou plus d'une source = logo générique, on l'ignore
const compteImages = new Map();
for (const a of articles) if (a.image) compteImages.set(`${a.source}|${a.image}`, (compteImages.get(`${a.source}|${a.image}`) || 0) + 1);
for (const a of articles) if (a.image && compteImages.get(`${a.source}|${a.image}`) >= 3) a.image = "";

// On ne garde en cache que les articles encore affichés
const liensActuels = new Set(articles.map((a) => a.lien));
for (const lien of Object.keys(cache)) if (!liensActuels.has(lien)) delete cache[lien];
await mkdir(dirname(FICHIER_CACHE_IMAGES), { recursive: true });
await writeFile(FICHIER_CACHE_IMAGES, JSON.stringify(cache));
console.log(`\nImages : ${aVisiter.length} pages visitées, ${trouvees} images trouvées, ${articles.filter((a) => a.image).length}/${articles.length} articles illustrés`);

const sources = flux.map((f, i) => ({
  nom: f.nom,
  site: urlValide(f.site) ? f.site : "",
  flux: f.url,
  dossier: f.dossier,
  etat: bilan[i].etat,
  message: bilan[i].message || "",
  nombre: articles.filter((a) => a.source === i).length,
}));

const donnees = {
  genereLe: new Date().toISOString(),
  dossiers: [...new Set(flux.map((f) => f.dossier))],
  sources,
  articles,
};

await mkdir(dirname(FICHIER_SORTIE), { recursive: true });
await writeFile(
  FICHIER_SORTIE,
  `/* Fichier généré par scripts/actualiser.mjs — ne pas modifier à la main */\nwindow.ACTUS = ${JSON.stringify(donnees)};\n`
);

const enErreur = sources.filter((s) => s.etat === "erreur").length;
console.log(`\n${articles.length} articles depuis ${flux.length - enErreur}/${flux.length} flux → data/actus.js`);
