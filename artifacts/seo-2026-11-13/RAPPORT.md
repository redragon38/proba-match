# Audit SEO technique — Proba Match — 13 novembre 2026

> Mise à jour du 14 novembre : voir [le complément](../seo-followup-2026-11-14/RAPPORT.md). Les dépendances ont été corrigées et Vercel est exclu du projet sur instruction de l’utilisateur. Les constats de ce rapport restent un instantané historique, pas la liste actuelle des tâches ouvertes.
Les problèmes concrets portent surtout sur le volume du HTML et la profondeur de navigation. Le contrôle public ne montre pas de blocage général par robots, noindex ou canonical. Les corrections sont locales, sur `audit/seo-technique-2026-11-13`, à partir de `fc9214f`. Rien n'a été déployé ou poussé vers GitHub.

**6 856 URL du sitemap ont été analysées, ainsi que 1 505 autres pages HTML internes : 8 361 URL distinctes.** Toutes ont finalement répondu en HTTP 200. Quatre premières requêtes ont expiré à 40 secondes ; les quatre relances ont réussi. Ces délais ne permettent pas, sans journaux serveur, de distinguer une cause réseau, locale ou côté hébergement.

Il n'y a pas d'accès à Google Search Console, aux journaux du VPS ou à CrUX. La cause de la baisse des impressions reste **non confirmée**. Le choix final d'indexation appartient à Google, même si une page répond en 200 et figure dans un sitemap. [Documentation Google sur l'indexation](https://support.google.com/webmasters/answer/7440203?hl=fr).

## Résultats du contrôle public

| Contrôle | Résultat observé |
|---|---|
| Sitemap | XML valide, 802 635 octets, 6 856 URL uniques, toutes sur le domaine HTTPS attendu ; sous les limites de taille et de nombre d'URL |
| HTTP des URL du sitemap | 6 856 HTTP 200 après les relances mentionnées ; aucune redirection de sitemap, aucune 404 observée |
| Robots | Pages publiques et ressources de rendu autorisées ; `/api/` interdit ; sitemap public correctement déclaré |
| Canonical | 6 856 URL cohérentes avec leur canonical ; l'origine sans slash et `/` sont normalisées comme la même URL d'accueil |
| Meta robots | Aucun noindex observé sur les URL du sitemap ; les 1 505 autres pages HTML contrôlées sont volontairement noindex |
| Titres, descriptions, H1 | Présents sur les 6 856 pages ; aucun titre ni description exactement dupliqué dans ce corpus |
| HTML sans JavaScript | Contenu principal et H1 présents avec un User-Agent Googlebot ; minimum mesuré : 125 mots dans le contenu principal |
| Contenu exactement dupliqué | Aucun hash de texte principal identique ; cela ne constitue pas une analyse exhaustive des quasi-doublons ou de la qualité éditoriale |
| Taille du HTML décompressé | 1 231 pages dépassent 1 Mo ; **994 dépassent 2 Mo** ; maximum : **20 747 831 octets** sur `/bilan-predictions` |
| Maillage | Aucun nœud du sitemap sans lien entrant dans le corpus contrôlé ; profondeur maximale de 85 clics, liée notamment à la pagination des joueurs |
| Redirections testées | HTTP → HTTPS : 308 ; www → sans www : 301 ; slash final : 308 ; chemin et pagination conservés sur les variantes testées |
| Vraies erreurs testées | URL inventée et pagination hors limites : HTTP 404 |
| Ancien domaine | L'accueil `https://proba-match.vercel.app/` renvoie HTTP 402, sans redirection vers le domaine actuel |

Le sitemap se répartit en 5 971 fiches de match, 593 fiches de joueur, 179 fiches d'équipe, 8 fiches de compétition, 85 pages de catalogue joueurs, 8 pages de catalogue équipes et 12 autres pages.

Les 6 528 titres dépassant 60 caractères et les 1 757 descriptions dépassant 160 caractères constituent des pistes de présentation dans les résultats de recherche. Ces longueurs indicatives ne sont pas des limites d'indexation, et les métadonnées n'ont pas été raccourcies arbitrairement.

Le graphe limité aux pages du sitemap laisse 4 742 URL sans chemin retrouvé depuis l'accueil, même si elles possèdent des liens entrants. **Cela ne prouve pas 4 742 pages orphelines** : les variantes de calendrier, les pages hors sitemap et les interactions ne sont pas toutes des nœuds de ce graphe. Les chaînes de pagination et les historiques difficiles à parcourir sont en revanche confirmés par le code et les tests.

## Corrections réalisées avec TDD

| Problème | Correction | Preuve principale |
|---|---|---|
| Bilan transmettant les détails complets de milliers de rencontres | Projection des seuls champs consommés par le bilan ; résultats, filtres, métriques et décompte des matchs non évaluables conservés | Comparaison du HTML rendu et des évaluations avant/après sur les mêmes données de test |
| Fiches de match transmettant les compositions, statistiques et performances détaillées des autres rencontres | Projection spécifique au détail d'un match ; historique des résultats et cartons rouges conservé ; match courant transmis intégralement séparément | **HTML identique sur les sept onglets**, mêmes agrégats et aucune mutation du dataset d'origine |
| 85 pages de catalogue accessibles surtout par une longue chaîne Suivant | Liens HTML directs dans un volet du catalogue, recherche conservée ; préchargement de ces liens désactivé | Test de rendu serveur avec 2 040 joueurs / 85 pages |
| Historique des équipes limité visuellement aux dernières rencontres | Archive HTML complète avec liens descriptifs, y compris anciens matchs et matchs annulés | Test de découverte sans JavaScript ; aucune page supprimée |
| Domaine de repli encore Vercel / localhost dans certains environnements de production | Repli et anciennes variables alignés sur `https://proba-match.com` ; refus de localhost aussi pour `APP_ENV=production` ; exemple d'environnement mis à jour | Tests des origines, previews, canonical, sitemap et robots |
| Débordement mobile de l'accueil, 534 px de contenu sur 390 px | Réservation de hauteur des sections différées sans leur imposer une largeur intrinsèque de 520 px | Test Chromium à 320 et 390 px, avant/après défilement |
| Composant de bilan partagé avec l'administration | Projection compatible dans la page admin en préservant son périmètre de matchs évalués | Test dédié et compilation TypeScript |
| Traceur GA4 réel également activé sur localhost / previews | Chargement réservé au domaine public `proba-match.com` | Règle d'hôte testée et test navigateur avec collecteur intercepté |

Les tests ont été exécutés en échec avant chaque correction de production, puis en réussite. Les commits RED/GREEN sont conservés séparément. Le détail se trouve dans `.github/tdd/seo-2026-11-13.md` et dans les fichiers `tdd-*-red.txt` / `tdd-*-green.txt`.

Trois sélecteurs E2E utilisaient aussi un ancien libellé de recherche, différent de celui déjà présent dans le commit de départ. Ils ont été corrigés sans changer le bouton ni retirer les assertions.

## Poids du HTML et rendu Googlebot

La documentation actuelle de Google indique une récupération limitée à 2 Mo de données non compressées pour les fichiers HTML. Un dépassement ne signifie pas que toute la page est rejetée : les octets au-delà de la limite ne sont pas traités. [Documentation Googlebot](https://developers.google.com/search/docs/crawling-indexing/googlebot), [explication du traitement des octets](https://developers.google.com/search/blog/2026/03/crawler-blog-post).

Un examen supplémentaire des trois pages les plus lourdes confirme que leurs titres, canonical, robots et contenu principal sont déjà dans les premiers 80 ko. **L'audit ne démontre donc pas que ces balises sont invisibles à Google.** Le volume superflu reste un défaut technique : il peut tronquer la suite du document et rend le transfert, le traitement et l'hydratation plus coûteux. Les corrections retirent les détails historiques inutilisés des props client, sans enlever le contenu visible des onglets.

L'efficacité sur les 994 URL publiques devra être mesurée après un déploiement autorisé. Les mesures locales et publiques ci-dessous utilisent des corpus différents et ne doivent pas être présentées comme une comparaison chiffrée avant/après de la production.

## Validation locale et non-régression

La base de test est un PostgreSQL local isolé, nommé `proba_match_ci_seo`, avec **288 rencontres et 256 joueurs synthétiques**. Les migrations et le seed ont réussi. La base football de production n'a pas été utilisée.

| Validation | Résultat |
|---|---|
| Suite Vitest complète | PASS — 386 tests réussis sur 70 fichiers, aucun ignoré |
| Types et lint | PASS après corrections |
| Build de production | PASS — commande standard `npm run build` (Turbopack) et build Webpack |
| Couverture V8 du cœur contrôlé | 84,76 % lignes, 85,71 % instructions, 80,11 % branches, 80,82 % fonctions ; 43 tests ciblés réussis |
| Audit SEO du build local | 599 pages ; 8 987 contrôles : 8 986 PASS, aucun FAIL, un WARNING pour HTTP local |
| Liens du build local | 3 213 destinations découvertes ; 2 615 vérifications supplémentaires ; aucun lien cassé ni redirection intermédiaire |
| Rendu mobile / ordinateur | 18 vues locales à 390 et 1 440 px ; pas d'erreur de page, de débordement ou de violation axe détectée dans ce contrôle |
| Profondeur du sitemap local | 589 URL indexables, toutes atteignables ; profondeur maximale mesurée : 3 sur ce corpus synthétique |
| Poids local | HTML maximal : 253 247 octets ; bilan : 87 199 octets sur les fixtures locales |
| Test Chromium de confinement mobile | PASS aux deux largeurs, avant et après défilement |
| Suite Playwright complète | PASS — 70 tests réussis, 2 scénarios conditionnels ignorés (présence de matchs aujourd’hui dans les fixtures), aucun échec |

La couverture ci-dessus porte sur `src/lib/seo.ts`, `src/lib/performance-payload.ts` et `src/services/football/read-model.ts`, pas sur toute l'application. Le fichier `read-model.ts` comprend également des fonctions anciennes non entièrement couvertes ; la nouvelle projection est exercée par les sept comparaisons de rendu. Les tests d'hôte Analytics sont consignés séparément.

Commandes utilisées :

```sh
npm ci --ignore-scripts
npx prisma generate
npm run typecheck
npm run lint
npm run build -- --webpack
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
npm run test:mobile-containment
E2E_BASE_URL=http://localhost:3097 npm run test:e2e -- --timeout=120000
VERIFY_URL=http://localhost:3097 SEO_CANONICAL_ORIGIN=http://localhost:3097 SEO_REPORT=artifacts/seo-2026-11-13/local-seo-audit.json npm run test:seo
```

Les premiers essais ont inclus un client Prisma non encore généré, des délais sous charge, un ancien sélecteur E2E et le problème Analytics décrit ci-dessous. Ces essais ne sont pas comptés comme des réussites. Le résultat final de chaque commande est conservé dans les journaux.

Contrôles complémentaires : `scripts/verify-security.mjs` — 18 contrôles HTTP, aucun échec ; `scripts/responsive-check.mjs` — 280 vues, 14 interactions, aucun échec. Contrôles effectués sur le corpus du 13 novembre 2026 ; rapport et preuves finalisés le 14 novembre 2026.

## Points restant à résoudre ou à vérifier

1. **Google Search Console — NON VÉRIFIÉ EXTERNEMENT.** Fournir la date approximative de la baisse, les exports Performance par date/page/requête/appareil, l'export des URL « Découverte, actuellement non indexée », les statistiques d'exploration, le statut des sitemaps et des inspections d'URL représentatives. Comparer les propriétés du domaine actuel et de l'ancien domaine. Les requêtes avec un User-Agent Googlebot ne remplacent pas une inspection Google réelle.
2. **Ancien domaine Vercel en HTTP 402.** Si cet hôte avait des pages indexées ou des liens entrants, restaurer des redirections permanentes conservant les chemins. Cela nécessite une action sur l'ancien hébergement. Ne pas rediriger toutes les anciennes pages vers l'accueil. La migration peut expliquer des variations, mais sa date et son lien avec la baisse ne sont pas établis. [Guide officiel de migration](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes).
3. **Déploiement et nouvel audit public.** Les pages publiques servent encore le code existant. Après autorisation, déployer les commits, attendre l'expiration ou une purge autorisée du cache HTML, puis vérifier à nouveau toutes les URL et leurs poids. Le cache Nginx configuré peut conserver du HTML pendant cinq minutes.
4. **Performance terrain — NON VÉRIFIÉE EXTERNEMENT.** Les 10 vues publiques Chromium donnent des mesures de laboratoire et ont révélé le débordement mobile ; elles ne constituent pas des Core Web Vitals CrUX. INP terrain, distribution au 75e percentile et évolution des performances restent à contrôler dans GSC/CrUX/PageSpeed Insights.
5. **Qualité et demande d'indexation.** Aucun contenu principal vide ou doublon exact trouvé, mais les pages de résultats historiques et de joueurs partagent beaucoup de structure. Enrichir les pages prioritaires à partir de vraies données et des URL touchées dans GSC ; ne pas fabriquer de texte ou de statistiques et ne pas retirer massivement des pages du sitemap sans analyse. Google n'indexe pas nécessairement tout un catalogue. [Aide Google](https://support.google.com/webmasters/answer/7440203?hl=fr).
6. **Dépendances préexistantes.** `npm audit --omit=dev --json` signale deux dépendances de production : Next.js en criticité critique et Zod en criticité élevée. L'exploitabilité propre à ce site n'a pas été établie. Prévoir une mise à jour et une validation dédiées ; aucune mise à jour automatique majeure n'a été appliquée pendant cet audit SEO.
7. **GA4 / CSP et trafic de test.** Le traceur existant se chargeait aussi sur localhost. Une trace des premiers tests montre le chargement de `gtag/js` et une réponse 204 de `stats.g.doubleclick.net/g/collect` ; un endpoint Google Ads a été bloqué. L'enregistrement effectif dans les rapports GA4 n'est pas vérifiable ici. Contrôler le trafic hostname `localhost` du 13 novembre 2026 dans GA4 si nécessaire ; aucune suppression de données Analytics n'a été effectuée. La nouvelle garde évite ces envois sur localhost et les previews. Les endpoints GA4 régionaux et publicitaires bloqués par la CSP sur le domaine public restent à aligner avec la configuration Analytics souhaitée ; la CSP n'a pas été élargie. Ces mesures GA4 sont distinctes des impressions Search Console.

## Actions dans Google Search Console après déploiement autorisé

- Vérifier que la propriété consultée correspond bien à `https://proba-match.com`, puis soumettre ou relire `https://proba-match.com/sitemap.xml`.
- Inspecter l'accueil, les catalogues, le bilan, une fiche lourde de match et plusieurs URL précisément touchées par « Découverte, actuellement non indexée ». Comparer URL déclarée et canonical sélectionné par Google, dernier crawl et rendu.
- Demander l'indexation de quelques pages prioritaires après un test en direct réussi ; ne pas présenter cette demande comme une garantie d'indexation.
- Si la migration depuis Vercel est confirmée, vérifier les deux propriétés et envisager l'outil de changement d'adresse après restauration des redirections.
- Suivre les erreurs d'hôte, les réponses 5xx, le temps de réponse et les URL explorées. Corréler ensuite la date de mise en ligne et les impressions ; ne pas attribuer automatiquement une variation à un seul correctif.

## Pièces disponibles

- `urls.csv` : résultat individuel des 6 856 URL du sitemap.
- `summary.json` : agrégats, poids, doublons et graphe restreint.
- `crawl.jsonl.gz` et `links-extra.jsonl.gz` : réponses capturées, y compris les essais ayant expiré et leurs relances.
- `sitemap.xml`, `robots.txt`, `redirects.json`, `truncation-samples.json` : preuves publiques.
- `browser-production.json` : dix vues publiques et mesures de laboratoire.
- `local-seo-audit.json.gz`, `local-link-depth.json` : audit du corpus local et profondeur après corrections.
- `analytics-observed-requests.json` : synthèse des endpoints observés avant isolation, sans identifiants de client.
- `unit-tests-final-green.txt`, `coverage-core.txt`, `e2e-final.txt`, `typecheck-final.txt`, `lint-final.txt`, `build-final.txt` : validation.
- `.github/tdd/seo-2026-11-13.md` : parcours, assertions et checkpoints RED/GREEN.

**SEO POST-MODIFICATION :** contrats HTTP, sitemap, robots, canonical, métadonnées, rendu serveur, liens et données structurées validés sur le build local ; contrôle public initial complet conservé. Indexation Google, CrUX et nouveau rendu public après déploiement restent NON VÉRIFIÉS EXTERNEMENT. Les versions hébergées et la CI GitHub n'ont pas été modifiées.
