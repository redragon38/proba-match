# Complément SEO technique — 14 novembre 2026

> Complément ultérieur du 14 novembre : [supervision du Compose, expiration et état public des données](../seo-scheduler-2026-11-14/RAPPORT.md). La cohérence de supervision mentionnée comme ouverte ci-dessous est corrigée localement ; le fonctionnement réel sur le VPS et la dernière publication restent à diagnostiquer.
## Périmètre et décision d’hébergement

Ce complément poursuit l’[audit initial](../seo-2026-11-13/RAPPORT.md). Le relevé public initial couvre **6 856 URL de sitemap et 1 505 autres URL HTML, soit 8 361 URL uniques**. Ces nombres proviennent du crawl enregistré du 13 novembre ; ils ne constituent pas un nouveau crawl de production après correction.

L’utilisateur a demandé d’**exclure Vercel du projet**. Le déploiement cible exclusivement le VPS existant. Aucun projet distant n’a été modifié ou réactivé. Le statut HTTP 402 précédemment observé sur l’ancien hôte n’est pas prétendu corrigé. Sa restauration n’est plus un prérequis de ce chantier. Les captures historiques et les tests rejetant cet hôte restent conservés.

## Corrections complémentaires

- Suppression de `vercel.json`, de ses crons concurrents et des instructions de déploiement sur cette plateforme. Les pages et endpoints métier sont conservés. Les imports restent pilotés par les services VPS existants ; leurs fréquences et les données de production ne sont pas modifiées.
- Suppression des chemins runtime conditionnés par `VERCEL` / `VERCEL_ENV` : pool PostgreSQL persistant avec limite par défaut de trois connexions en production, supervision/fraîcheur VPS, limitation partagée sans confiance dans une adresse transférée par le client, suivi de verrou sur le pool persistant.
- Suppression des en-têtes `Vercel-CDN-Cache-Control` et de leur filtre Nginx. Les `Cache-Control` applicatifs et la politique de cache Nginx restent en place.
- Politique d’environnement fondée sur `APP_ENV`, staging/preview noindex. Origines `.vercel.app` refusées pour les canonical, sitemap et métadonnées ; domaine public `https://proba-match.com` conservé. User-Agent Wikimedia corrigé vers ce domaine.
- Suppression de l’hébergeur légal supposé « Vercel » : `LEGAL_HOST_NAME` doit contenir une donnée réelle. Aucune identité ou adresse n’a été inventée.
- Next.js **16.4.6**, Zod **4.6.7**, eslint-config-next aligné ; Vitest et coverage **4.1.12**. Override minimatch **limité au consommateur typescript-estree**, validé par lint/tests, sans `npm audit fix --force`. `audit-final.json` : **0 vulnérabilité signalée**, production et développement, dans le référentiel consulté. Ce résultat n’est pas une garantie d’absence de toute vulnérabilité et ces mises à jour ne prouvent pas la cause de la baisse d’impressions.
- CSP Analytics adaptée aux domaines de collecte régionaux et configuration mesure seule (`allow_google_signals=false`, `allow_ad_personalization_signals=false`). L’isolation de localhost et previews demeure. Les nouvelles validations n’appellent pas la collecte de production.

## Preuves et validation

Les échecs RED puis réussites GREEN sont conservés dans les logs et [le registre TDD](../../.github/tdd/seo-followup-2026-11-14.md). La tentative de redirection de l’ancien hôte a été remplacée avant livraison par le contrat VPS, conformément à la nouvelle instruction.

- Tests ciblés VPS : **30 réussis**, après six échecs RED effectivement exécutés.
- Suite Vitest : **393 tests réussis sur 73 fichiers**, aucun ignoré (`vps-tests.txt`).
- Nettoyage des paramètres inutilisés : **17 tests ciblés réussis** (`vps-refactor.txt`).
- Chromium, confinement mobile : **1 test réussi**, aucun échec (`mobile-containment.txt`).
- Types et ESLint : **PASS**, sans avertissement dans la relance finale ; build Next.js standard **PASS** (`vps-types-final.txt`, `vps-lint-final.txt`, `vps-build.txt`).
- SQL isolé : **PASS** (`football-db.txt`), avec concurrence des compteurs admin/vitals, verrous, imports, idempotence, calendrier, direct et quotas sur des réponses fournisseurs simulées. Le premier essai `football-db-red.txt` a révélé une assertion périmée : 30 minutes attendues contre un verrou renouvelable de 2 minutes déjà présent dans `fc9214f`. Le test a été corrigé ; le contrat de production n’a pas été changé.
- Runtime standalone avec `APP_ENV=production`, origine publique et base locale : **11 pages HTTP 200, canonical et robots conformes**, sitemap XML valide de **589 URL** (`standalone-production.txt`). Le premier essai avait une assertion trop stricte sur le slash de la racine ; elle a été normalisée, sans modifier le produit.
- Couverture des seuls helpers d’environnement et de CSP : **100 % lignes/instructions/fonctions, 81,81 % branches**, 19 tests ciblés (`coverage-policy.txt`). Ce pourcentage ne décrit pas toute l’application. La couverture antérieure du cœur SEO reste détaillée dans le rapport initial.
- Crawl local complet : **599 pages, 8 987 contrôles — 8 986 PASS, 1 WARNING HTTP local, aucun FAIL** ; 3 213 liens découverts et 2 615 destinations supplémentaires, aucun lien cassé ni redirection intermédiaire (`local-seo.txt`, `local-seo-summary.json`, capture complète compressée `local-seo.json.gz`).
- Rendu local : **18 vues navigateur**, aucune erreur de page, aucun débordement horizontal et aucune violation axe dans ces vues. Les 589 URL indexables du corpus local sont atteignables depuis l’accueil dans le graphe contrôlé, profondeur maximale trois clics.
- HTML local : maximum **257 311 octets**, bilan **86 988 octets**. Ces fixtures ne reproduisent pas le volume exact de production. Les mesures de chargement locales ne sont pas des Core Web Vitals terrain.
- SQL avec navigateur (`FOOTBALL_VERIFY_UI=true`) : **PASS** (`football-db-ui.txt`), y compris cache de production, rafraîchissement automatique sans rechargement du document, profils joueurs/SEO aux différentes largeurs, administration et authentification des crons. Les deux échecs intermédiaires liés à la fenêtre de cache serveur sont conservés ; l’horloge navigateur simulée ne fait pas expirer ce cache réel. Le test attend maintenant sa convergence, sans modification du cache applicatif.
- Types et lint après maintenance de ce test : **PASS** (`types-after-db-harness.txt`, `lint-after-db-harness.txt`).
- Suite Playwright complète : **70 réussites, 2 scénarios conditionnels ignorés, aucun échec**, 72 cas ordinateur/mobile en 13,6 minutes (`e2e.txt`). Les cas ignorés nécessitent une journée courante sans match, contraire aux fixtures utilisées.
- Sécurité HTTP : **18 contrôles, aucun échec** (`security.txt`).
- Matrice responsive : **280 vues et 14 interactions, aucun échec**, sept largeurs de 320 à 1 440 px, thèmes clair et sombre (`responsive.txt`, `responsive.json`).

## Limites et actions externes

**NON TESTÉ :** démarrage de la pile Docker/Caddy/Nginx complète, Docker étant indisponible dans cet environnement. Le build Next.js et son serveur standalone ont été exécutés ; cela ne remplace pas une vérification de la pile sur le VPS.

**Cohérence de supervision VPS à confirmer :** le Compose fourni lance un serveur HTTP dans `worker` et des crons dans `scheduler`, alors que le heartbeat `football:worker` est écrit par `scripts/football-worker.ts`. Cette boucle n’est pas explicitement lancée par ce Compose. En outre, les imports OpenFootball du crontab fourni sont quotidiens, alors que la supervision du worker persistant utilise un budget de fraîcheur de 7 heures. Un autre processus ou planificateur déjà présent sur le VPS peut compléter ce dispositif ; sans ses journaux, son état réel reste inconnu. Ne pas assimiler une alerte de supervision à une preuve de blocage Google. Les cadences et quotas n’ont pas été modifiés pendant le retrait de Vercel. Vérifier ce point avant une livraison de la pile complète.

**NON VÉRIFIÉ EXTERNEMENT :** état des URL dans Google Search Console, journaux Googlebot du VPS, Core Web Vitals terrain, indexation effective après déploiement. Aucun résultat d’indexation ni score « parfait » n’est promis. Une décision « Découverte, actuellement non indexée » ne constitue pas à elle seule la preuve d’un défaut technique.

Pour établir la cause de la baisse d’impressions, il manque les exports GSC des pages exclues avec exemples d’URL et dates, les performances par page/requête avant et après la baisse, les rapports sitemap et les inspections d’URL (dernière exploration, canonical déclaré/choisi et récupération). Les logs serveur compléteraient le diagnostic de fréquence et d’erreurs Googlebot.

Après un déploiement autorisé : recontrôler le domaine public, soumettre le sitemap canonique dans GSC, inspecter un échantillon prioritaire des URL concernées et demander leur indexation lorsque pertinent ; suivre les dates de crawl et les tendances. L’exclusion de Vercel du code ne permet pas de déduire l’historique de migration de Google ni de supprimer un éventuel ancien hôte de son index.

## Git et livraison

Travail sur `audit/seo-technique-2026-11-13`, base `master`. **Aucun push, aucune fusion et aucun déploiement.** L’utilisateur a refusé la publication malgré les limites externes ; aucune autorisation ultérieure de publication n’a été supposée. Le domaine public ne contient donc pas nécessairement encore ces corrections. Aucune base football de production n’a été utilisée ni modifiée pendant ces validations. L’incident de télémétrie Analytics initial reste signalé dans le rapport du 13 novembre : une réponse HTTP 204 avait été observée, sans preuve de l’ingestion finale. Les protections locales ajoutées ne permettent pas d’annuler rétroactivement cet incident.

## SEO POST-MODIFICATION

| Domaine | État et preuve |
|---|---|
| Build | PASS — Next.js standard et standalone ; types/lint propres |
| Indexabilité technique | PASS local — règles, statuts et cohérence du sitemap ; indexation Google NON VÉRIFIÉE EXTERNEMENT |
| Metadata | PASS local — titres, descriptions, H1 et partage social contrôlés sur les 599 pages |
| URLs | PASS local — 200 sur les pages attendues, véritables 404 sur les URL invalides, aucun lien cassé détecté |
| Canonical | PASS local — domaine public vérifié aussi dans le runtime standalone |
| Sitemap | PASS local — XML, unicité, origines et éligibilité ; 589 URL sur fixtures |
| Robots | PASS local — accès public, API exclues, previews/staging noindex |
| Maillage | PASS sur le corpus local — aucune URL indexable inaccessible, profondeur maximale 3 |
| Images | PASS sur les contrôles locaux — images, ressources et rendu ; pas de preuve exhaustive de tous les médias distants de production |
| Mobile | PASS — matrice de 280 vues, 14 interactions et suite E2E |
| Performance | PASS sur les contrôles locaux de poids/rendu ; CrUX/INP terrain NON VÉRIFIÉS EXTERNEMENT |
| Structured Data | PASS sur JSON-LD et cohérence locale ; Rich Results Test externe NON VÉRIFIÉ |
| Erreurs techniques | Aucun échec dans les contrôles locaux exécutés ; pile Docker complète NON TESTÉE |
| Régressions | 393 tests unitaires, 70 E2E, SQL et SQL/UI réussis ; 2 E2E conditionnels ignorés documentés |

## Reproduction des validations principales

```sh
npm run typecheck
npm run lint
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
npm run build
npm run test:mobile-containment
# Démarrer le serveur de production local et utiliser uniquement une base de test isolée.
VERIFY_URL=http://localhost:3097 SEO_CANONICAL_ORIGIN=http://localhost:3097 npm run test:seo
E2E_BASE_URL=http://localhost:3097 npm run test:e2e -- --timeout=120000
VERIFY_URL=http://localhost:3097 node scripts/verify-security.mjs
VERIFY_URL=http://localhost:3097 node scripts/responsive-check.mjs
# test:football-db crée puis supprime une base jetable ; DATABASE_URL doit viser PostgreSQL local isolé.
npm run test:football-db
FOOTBALL_VERIFY_UI=true npm run test:football-db
```

Les captures PNG de cette exécution restent locales et ignorées par Git ; les résultats structurés et les logs sont versionnés. Les artefacts historiques à la racine ont été restaurés après copie des nouveaux résultats dans ce dossier. Les logs texte sont normalisés uniquement pour les fins de ligne et espaces finaux.
