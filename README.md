# Veille cyber & réseaux

Agrégateur RSS statique : l'actualité cybersécurité et réseaux de plusieurs sources, regroupée sur une seule page et mise à jour toutes les heures par GitHub Actions.

## Fonctionnement

Un navigateur ne peut pas lire directement la plupart des flux RSS (les sites bloquent ces requêtes, règle CORS). Le travail est donc fait côté GitHub :

1. Toutes les heures, la GitHub Action lance `scripts/actualiser.mjs`.
2. Le script lit la liste des flux dans `feeds.opml`, télécharge chaque flux et génère `data/actus.js`.
3. Le site est publié sur GitHub Pages avec les données à jour.

Aucune dépendance, aucun service tiers : Node.js suffit.

## Structure

```
index.html                 Fil d'actualité (recherche, dossiers, sources, mots surveillés, à lire plus tard)
sources.html               État de chaque flux lors de la dernière actualisation
feeds.opml                 ← la liste des flux (compatible export Feedly)
assets/js/config.js        ← réglages : mots surveillés, nombre d'articles par page
assets/js/app.js           Logique du site
assets/css/style.css       Styles
scripts/actualiser.mjs     Récupération des flux → data/actus.js
data/actus.js              Données générées (ne pas modifier à la main)
.github/workflows/actualiser.yml
```

## Utiliser ta configuration Feedly

1. Exporte tes flux depuis Feedly en OPML : https://feedly.com/i/opml (ou *Organiser* → *Export OPML*).
2. Remplace `feeds.opml` par le fichier exporté (garde le nom `feeds.opml`).
3. Pousse sur GitHub. Les dossiers Feedly deviennent les dossiers du site.

## Images

Le script prend l'image fournie par le flux RSS. À défaut, il lit la balise de partage `og:image` de la page de l'article, une seule fois par article grâce au cache `data/cache-images.json` (conservé entre deux actualisations par la GitHub Action). Les sources qui ne publient pas d'image (CERT-FR, CISA, SANS…) affichent une vignette avec le nom de la source.

## Mots surveillés

Dans `assets/js/config.js`, la liste `motsSurveilles` contient les termes à repérer (CVE, ransomware, Fortinet…). Les articles concernés ont une barre rouge, les mots sont surlignés et la vue « Mots surveillés » les regroupe.

## Tester en local

```bash
node scripts/actualiser.mjs   # récupère les flux (Node 18 ou plus récent)
```
Puis ouvre `index.html` dans le navigateur (double-clic).

## Mettre en ligne

1. Crée un dépôt sur GitHub, puis dans ce dossier :
   ```bash
   git init
   git add .
   git commit -m "Agrégateur de veille"
   git branch -M main
   git remote add origin https://github.com/TON-PSEUDO/veille.git
   git push -u origin main
   ```
2. Sur GitHub : **Settings → Pages → Build and deployment → Source : GitHub Actions**.
3. Onglet **Actions** → « Actualiser les flux et publier » → **Run workflow** pour la première publication.
4. Le site est en ligne sur `https://TON-PSEUDO.github.io/veille/` et s'actualise ensuite tout seul toutes les heures.

### À savoir

- Les actualisations programmées de GitHub peuvent avoir quelques minutes de retard.
- Sur un dépôt public, GitHub **désactive les tâches programmées après 60 jours sans activité** sur le dépôt. Si l'indicateur « Mis à jour il y a… » devient rouge, va dans l'onglet Actions et réactive le workflow (ou fais un commit).
- « Lire plus tard » et « Nouveau depuis ma visite » sont enregistrés dans le navigateur (localStorage) : ils ne se synchronisent pas entre appareils.
