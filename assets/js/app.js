/* ===================== Outils ===================== */
const $ = (sel, racine = document) => racine.querySelector(sel);

const echapper = (txt = "") =>
  String(txt).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const urlSure = (u) => (/^https?:\/\//i.test(u) ? u : "#");

const normaliser = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const lireStockage = (cle, defaut) => {
  try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; }
};
const ecrireStockage = (cle, val) => {
  try { localStorage.setItem(cle, JSON.stringify(val)); } catch { /* stockage indisponible */ }
};

function ilYA(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} jours`;
}

function libelleJour(iso) {
  const d = new Date(iso);
  const auj = new Date();
  const hier = new Date(Date.now() - 86400000);
  const meme = (a, b) => a.toDateString() === b.toDateString();
  if (meme(d, auj)) return "Aujourd'hui";
  if (meme(d, hier)) return "Hier";
  const txt = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

const heure = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/* ===================== Mots surveillés ===================== */
const MOTS = (CONFIG.motsSurveilles || []).filter(Boolean);
const regexMot = (m) => new RegExp(`(?<![\\p{L}\\d])${m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "iu");
const REGEX_MOTS = MOTS.map((m) => [m, regexMot(m)]);
const REGEX_SURLIGNAGE = MOTS.length
  ? new RegExp(
      `(?<![\\p{L}\\d])(${MOTS.map((m) => echapper(m).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\d])`,
      "giu"
    )
  : null;

const motsTrouves = (a) => REGEX_MOTS.filter(([, r]) => r.test(a.titre) || r.test(a.resume)).map(([m]) => m);
const surligner = (txt) => {
  const e = echapper(txt);
  return REGEX_SURLIGNAGE ? e.replace(REGEX_SURLIGNAGE, "<mark>$1</mark>") : e;
};

/* ===================== Données ===================== */
const DONNEES = window.ACTUS || { genereLe: null, dossiers: [], sources: [], articles: [] };
const SOURCES = DONNEES.sources;

const ARTICLES = DONNEES.articles.map((a) => ({
  ...a,
  nomSource: SOURCES[a.source]?.nom || "",
  dossier: SOURCES[a.source]?.dossier || "",
  mots: motsTrouves(a),
}));

/* « Nouveau » = publié depuis la visite précédente (conservé pendant la session) */
const CLE_VISITE = "veille:derniereVisite";
let reference = sessionStorage.getItem(CLE_VISITE);
if (reference === null) {
  reference = lireStockage(CLE_VISITE, "") || "";
  sessionStorage.setItem(CLE_VISITE, reference);
}
ecrireStockage(CLE_VISITE, new Date().toISOString());
const estNouveau = (a) => Boolean(reference && a.date && a.date > reference);

/* « À lire plus tard » (stocké dans le navigateur) */
const CLE_A_LIRE = "veille:aLire";
let aLire = lireStockage(CLE_A_LIRE, []);
const estGarde = (id) => aLire.some((a) => a.id === id);
function basculerALire(article) {
  aLire = estGarde(article.id)
    ? aLire.filter((a) => a.id !== article.id)
    : [{ id: article.id, titre: article.titre, lien: article.lien, image: article.image, date: article.date, resume: article.resume, nomSource: article.nomSource, dossier: article.dossier, mots: article.mots }, ...aLire];
  ecrireStockage(CLE_A_LIRE, aLire);
  majCompteurALire();
}
function majCompteurALire() {
  document.querySelectorAll("[data-compte-a-lire]").forEach((el) => (el.textContent = aLire.length || ""));
}

/* ===================== En-tête commun ===================== */
function construireEntete() {
  const page = document.body.dataset.page;
  const entete = $("#entete");
  entete.className = "entete";
  entete.innerHTML = `
    <div class="conteneur">
      <a class="marque" href="index.html">${echapper(CONFIG.titre)}</a>
      <nav aria-label="Navigation principale">
        <ul class="nav">
          <li><a href="index.html"${page === "fil" ? ' aria-current="page"' : ""}>Actualité</a></li>
          <li><a href="index.html?vue=a-lire">À lire <span class="pastille" data-compte-a-lire></span></a></li>
          <li><a href="sources.html"${page === "sources" ? ' aria-current="page"' : ""}>Sources</a></li>
        </ul>
      </nav>
      <p class="fraicheur" id="fraicheur"></p>
      <button type="button" class="bouton-theme" id="bouton-theme"></button>
    </div>`;

  // Thème clair / sombre (le choix est mémorisé dans le navigateur)
  const boutonTheme = $("#bouton-theme");
  const majBoutonTheme = () => {
    const clair = document.documentElement.dataset.theme === "clair";
    boutonTheme.textContent = clair ? "Thème sombre" : "Thème clair";
  };
  boutonTheme.addEventListener("click", () => {
    const clair = document.documentElement.dataset.theme !== "clair";
    if (clair) document.documentElement.dataset.theme = "clair";
    else delete document.documentElement.dataset.theme;
    ecrireStockage("veille:theme", clair ? "clair" : "sombre");
    majBoutonTheme();
  });
  majBoutonTheme();

  const f = $("#fraicheur");
  if (DONNEES.genereLe) {
    const heures = (Date.now() - Date.parse(DONNEES.genereLe)) / 3600000;
    f.textContent = `Mis à jour ${ilYA(DONNEES.genereLe)}`;
    f.title = new Date(DONNEES.genereLe).toLocaleString("fr-FR");
    if (heures > CONFIG.alerteAncienneteHeures) f.classList.add("ancien");
  } else {
    f.textContent = "Aucune donnée : lance scripts/actualiser.mjs";
    f.classList.add("ancien");
  }
  majCompteurALire();
}

/* ===================== Fil d'actualité ===================== */
function initFil() {
  const params = new URLSearchParams(location.search);
  const etat = {
    vue: ["nouveaux", "surveilles", "a-lire"].includes(params.get("vue")) ? params.get("vue") : "tout",
    dossier: params.get("dossier") || "",
    source: params.has("source") ? Number(params.get("source")) : null,
    q: params.get("q") || "",
    limite: CONFIG.parPage,
  };

  const recherche = $("#recherche");
  recherche.value = etat.q;

  // Raccourci clavier « / » pour chercher
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== recherche) {
      e.preventDefault();
      recherche.focus();
    }
  });

  function filtrer() {
    const mots = normaliser(etat.q.trim()).split(/\s+/).filter(Boolean);
    let base = etat.vue === "a-lire" ? aLire : ARTICLES;
    return base.filter((a) => {
      if (etat.vue === "nouveaux" && !estNouveau(a)) return false;
      if (etat.vue === "surveilles" && !a.mots?.length) return false;
      if (etat.dossier && a.dossier !== etat.dossier) return false;
      if (etat.source !== null && etat.vue !== "a-lire" && a.source !== etat.source) return false;
      if (!mots.length) return true;
      const texte = normaliser(`${a.titre} ${a.resume} ${a.nomSource}`);
      return mots.every((m) => texte.includes(m));
    });
  }

  function barreLaterale() {
    const compter = (fn) => ARTICLES.filter(fn).length;
    const vues = [
      ["tout", "Tous les articles", ARTICLES.length],
      ["nouveaux", "Nouveaux depuis ma visite", compter(estNouveau)],
      ["surveilles", "Mots surveillés", compter((a) => a.mots.length)],
      ["a-lire", "À lire plus tard", aLire.length],
    ];
    $("#vues").innerHTML = vues
      .map(([cle, label, n]) => `<li><button type="button" data-vue="${cle}" aria-pressed="${etat.vue === cle}">${label}<span class="n">${n}</span></button></li>`)
      .join("");

    $("#dossiers").innerHTML = [["", "Tous les dossiers", ARTICLES.length], ...DONNEES.dossiers.map((d) => [d, d, compter((a) => a.dossier === d)])]
      .map(([cle, label, n]) => `<li><button type="button" data-dossier="${echapper(cle)}" aria-pressed="${etat.dossier === cle && etat.source === null}">${echapper(label)}<span class="n">${n}</span></button></li>`)
      .join("");

    const sourcesVisibles = SOURCES.map((s, i) => ({ ...s, i })).filter((s) => !etat.dossier || s.dossier === etat.dossier);
    $("#liste-sources").innerHTML = sourcesVisibles
      .map((s) => `<li><button type="button" data-source="${s.i}" aria-pressed="${etat.source === s.i}"${s.etat === "erreur" ? ' class="en-erreur"' : ""}>${echapper(s.nom)}<span class="n">${s.nombre}</span></button></li>`)
      .join("");
  }

  // Nom court de la source pour les vignettes sans image (« CERT-FR - Avis » → « CERT-FR »)
  const nomCourt = (nom = "") => nom.split(/\s[-–—|:]\s|\s\(/)[0];

  function vignetteHTML(a) {
    const lien = echapper(urlSure(a.lien));
    if (a.image && /^https:\/\//i.test(a.image)) {
      return `<a class="vignette" href="${lien}" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true">
        <img src="${echapper(a.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>`;
    }
    return `<span class="vignette sans-image" aria-hidden="true">${echapper(nomCourt(a.nomSource))}</span>`;
  }

  function articleHTML(a) {
    const garde = estGarde(a.id);
    const nouveau = estNouveau(a);
    return `
      <li class="entree${a.mots?.length ? " surveille" : ""}">
        <time class="heure" datetime="${a.date || ""}">${a.date ? heure(a.date) : ""}</time>
        ${vignetteHTML(a)}
        <div class="contenu">
          <div class="meta">
            <span class="source">${echapper(a.nomSource)}</span>
            <span class="dossier">${echapper(a.dossier)}</span>
            ${nouveau ? '<span class="nouveau">Nouveau</span>' : ""}
            ${a.mots?.length ? `<span class="mots">${a.mots.map((m) => `<span>${echapper(m)}</span>`).join("")}</span>` : ""}
            <button type="button" class="garder" data-id="${echapper(a.id)}" aria-pressed="${garde}">${garde ? "Gardé" : "Lire plus tard"}</button>
          </div>
          <h3><a href="${echapper(urlSure(a.lien))}" target="_blank" rel="noopener noreferrer">${surligner(a.titre)}</a></h3>
          ${a.resume ? `<p class="resume">${surligner(a.resume)}</p>` : ""}
        </div>
      </li>`;
  }

  function afficher() {
    barreLaterale();
    const liste = filtrer();
    const visibles = liste.slice(0, etat.limite);

    // Titre de la vue
    let titre = { tout: "Toute l'actualité", nouveaux: "Nouveaux depuis ma dernière visite", surveilles: "Articles avec un mot surveillé", "a-lire": "À lire plus tard" }[etat.vue];
    if (etat.source !== null && SOURCES[etat.source]) titre = SOURCES[etat.source].nom;
    else if (etat.dossier) titre = etat.dossier;
    $("#titre-vue").textContent = titre;
    $("#compte").textContent = `${liste.length} article${liste.length > 1 ? "s" : ""}`;

    if (!liste.length) {
      const messages = {
        "a-lire": "Aucun article gardé. Utilise « Lire plus tard » sur un article pour le retrouver ici.",
        nouveaux: reference ? "Rien de nouveau depuis ta dernière visite." : "C'est ta première visite : les nouveaux articles apparaîtront ici la prochaine fois.",
      };
      $("#fil").innerHTML = `<p class="vide">${messages[etat.vue] && !etat.q ? messages[etat.vue] : "Aucun article ne correspond à cette recherche."}</p>`;
      $("#plus").hidden = true;
      return;
    }

    // Regroupement par jour
    const groupes = [];
    for (const a of visibles) {
      const cle = a.date ? new Date(a.date).toDateString() : "sans-date";
      const g = groupes.at(-1);
      if (g && g.cle === cle) g.articles.push(a);
      else groupes.push({ cle, libelle: a.date ? libelleJour(a.date) : "Date inconnue", articles: [a] });
    }
    $("#fil").innerHTML = groupes
      .map((g) => `<section class="jour"><h2>${g.libelle}</h2><ol>${g.articles.map(articleHTML).join("")}</ol></section>`)
      .join("");

    const reste = liste.length - visibles.length;
    $("#plus").hidden = reste <= 0;
    $("#plus").textContent = `Afficher ${Math.min(reste, CONFIG.parPage)} articles de plus`;
  }

  function majUrl() {
    const p = new URLSearchParams();
    if (etat.vue !== "tout") p.set("vue", etat.vue);
    if (etat.dossier) p.set("dossier", etat.dossier);
    if (etat.source !== null) p.set("source", etat.source);
    if (etat.q) p.set("q", etat.q);
    history.replaceState(null, "", p.toString() ? `?${p}` : location.pathname);
  }

  function changer(modif) {
    Object.assign(etat, modif, { limite: CONFIG.parPage });
    majUrl();
    afficher();
  }

  $("#barre").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.vue) changer({ vue: b.dataset.vue });
    else if (b.dataset.dossier !== undefined) changer({ dossier: b.dataset.dossier, source: null });
    else if (b.dataset.source !== undefined) {
      const i = Number(b.dataset.source);
      changer({ source: etat.source === i ? null : i });
    }
  });

  let minuterie;
  recherche.addEventListener("input", () => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => changer({ q: recherche.value }), 150);
  });

  $("#fil").addEventListener("click", (e) => {
    const b = e.target.closest(".garder");
    if (!b) return;
    const id = b.dataset.id;
    const article = ARTICLES.find((a) => a.id === id) || aLire.find((a) => a.id === id);
    if (!article) return;
    basculerALire(article);
    if (etat.vue === "a-lire") return afficher();
    const garde = estGarde(id);
    b.setAttribute("aria-pressed", garde);
    b.textContent = garde ? "Gardé" : "Lire plus tard";
    barreLaterale();
  });

  // Image cassée ou bloquée : on la remplace par la vignette avec le nom de la source
  $("#fil").addEventListener(
    "error",
    (e) => {
      if (e.target.tagName !== "IMG") return;
      const lien = e.target.closest(".vignette");
      const nom = lien.closest(".entree").querySelector(".source")?.textContent || "";
      const span = document.createElement("span");
      span.className = "vignette sans-image";
      span.setAttribute("aria-hidden", "true");
      span.textContent = nomCourt(nom);
      lien.replaceWith(span);
    },
    true
  );

  $("#plus").addEventListener("click", () => {
    etat.limite += CONFIG.parPage;
    afficher();
  });

  afficher();
}

/* ===================== Page Sources ===================== */
function initSources() {
  const ok = SOURCES.filter((s) => s.etat === "ok").length;
  $("#resume-sources").textContent = `${SOURCES.length} flux suivis, ${ok} lus correctement lors de la dernière actualisation, ${ARTICLES.length} articles en mémoire.`;

  $("#groupes").innerHTML = DONNEES.dossiers
    .map((d) => {
      const liste = SOURCES.filter((s) => s.dossier === d);
      return `
      <section class="groupe">
        <h2>${echapper(d)}</h2>
        <table>
          <thead><tr><th scope="col">Source</th><th scope="col">Articles</th><th scope="col">État</th><th scope="col">Flux</th></tr></thead>
          <tbody>${liste
            .map(
              (s) => `
            <tr>
              <td>${s.site ? `<a href="${echapper(urlSure(s.site))}" target="_blank" rel="noopener">${echapper(s.nom)}</a>` : echapper(s.nom)}</td>
              <td class="nombre"><a href="index.html?source=${SOURCES.indexOf(s)}">${s.nombre}</a></td>
              <td>${s.etat === "ok" ? '<span class="etat ok">OK</span>' : `<span class="etat erreur">Erreur</span> <small>${echapper(s.message)}</small>`}</td>
              <td><a class="lien-flux" href="${echapper(urlSure(s.flux))}" target="_blank" rel="noopener">RSS</a></td>
            </tr>`
            )
            .join("")}
          </tbody>
        </table>
      </section>`;
    })
    .join("");
}

/* ===================== Démarrage ===================== */
document.addEventListener("DOMContentLoaded", () => {
  construireEntete();
  if (document.body.dataset.page === "fil") initFil();
  if (document.body.dataset.page === "sources") initSources();
});
