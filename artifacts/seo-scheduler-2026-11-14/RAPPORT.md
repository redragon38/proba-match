# Cohérence des synchronisations et validation SEO — 14 novembre 2026

## Constat actuel en production

Le sitemap public a été récupéré à nouveau avec vérification TLS : **6 856 URL**, aucune URL ajoutée ou retirée depuis l’audit initial, aucun doublon et uniquement l’origine canonique `https://proba-match.com`. `robots.txt` autorise les pages publiques, exclut `/api/` et déclare le bon sitemap (`public-sitemap-check.json`).

Le crawl HTML exhaustif initial porte sur **8 361 URL uniques**, dont ces 6 856 URL de sitemap et 1 505 destinations supplémentaires. Ce crawl date du 13 novembre ; la vérification actuelle du sitemap ne constitue pas un nouveau crawl intégral de toutes ces pages.

Le **14 novembre**, le bilan public répond HTTP 200 mais affiche une publication du catalogue au **6 novembre à 09:30, heure de Paris**, et un avertissement de synchronisation en retard. Les API publiques confirment :

- `/api/updates` : révision du 6 novembre à 09:30:16, heure de Paris ; en-tête `X-Proba-Cache: BYPASS`, `Cache-Control: no-store`.
- `/api/matches/today` : données publiées le 6 novembre à 09:30:07, heure de Paris, avertissements d’expiration et de résultats manquants ; cache Nginx contourné.
- Le bilan présente zéro prédiction initiale évaluée et 4 475 rencontres terminées sans archive exploitable. Ce constat n’autorise pas à inventer ou reconstruire rétroactivement des prédictions publiées.

Ces relevés prouvent la date de la dernière publication et les avertissements visibles ; ils **ne prouvent pas l’absence de toute exécution de job**, ni sa cause. Il faut distinguer date de publication, dernier contrôle des sources, panne du planificateur et échec fournisseur. L’API privée de santé et les services du VPS doivent encore être observés. Ces faits ne suffisent pas à attribuer la baisse des impressions à une cause précise sans Search Console.

Le premier essai de récupération via le service web a expiré. Python n’avait pas de magasin de confiance par défaut ; la lecture directe a ensuite réussi avec `/etc/ssl/cert.pem`, vérification TLS activée. Ce défaut local de certificat n’est pas présenté comme un défaut TLS du site. La lecture du bilan a été limitée à son préfixe : les 262 144 octets lus ne sont pas sa taille totale (`public-report-check.json`, `public-freshness.json`).

## Deux incohérences corrigées dans le code

L’utilisateur confirme utiliser `compose.production.yml` sur le VPS. Le service `worker` y lance le serveur HTTP et `scheduler` appelle les crons ; la boucle TypeScript autonome n’y est pas lancée.

1. **Supervision incompatible avec ce mode.** L’administration et `/api/health` attendaient le heartbeat de la boucle autonome et des sources contrôlées toutes les six heures. Le Compose sélectionne désormais explicitement `FOOTBALL_SCHEDULER_MODE=http-cron` pour l’application et le serveur d’import. La supervision lit le dernier job `fotmob-live` réellement enregistré, même sans rencontre à actualiser. Une observation absente, future ou vieille de plus de 15 minutes reste inactive ; un échec récent reste dégradé. Les sources ont un budget de 26 heures correspondant aux imports quotidiens, et un succès sans modification des données ne masque pas des sources périmées. La boucle persistante conserve ses seuils antérieurs lorsqu’elle est réellement utilisée. L’administration affiche le mode observé et le prochain créneau quotidien de 05:15 UTC.
2. **Expiration avant le prochain import quotidien.** Les publications OpenFootball expiraient après sept heures. Une politique partagée applique maintenant 26 heures en mode HTTP quotidien et sept heures en mode boucle, aux publications complètes comme aux profils et détails. Les durées API/démonstration préexistantes sont conservées. Un snapshot véritablement expiré garde son avertissement ; une configuration invalide ne peut pas publier une génération.

Les crons, leurs fréquences, quotas, résultats, prévisions et règles d’indexabilité n’ont pas été modifiés. Aucune page ni migration de base de données n’a été ajoutée ou supprimée pour ces corrections. Le test d’expiration est ajouté à la CI et refuse une base externe ou dépourvue du préfixe local de test.

La supervision de données est distincte de la disponibilité HTTP : le superviseur de l’application et Docker interrogent `/healthz.txt`, pas `/api/health`. Une alerte de données ne démontre donc pas à elle seule un refus HTTP des pages par Googlebot.

## Workflow TDD et preuves

| Contrat | RED réellement exécuté | Correction validée |
|---|---|---|
| Mode HTTP du Compose, observation réelle et budgets quotidiens | `red.txt` : 4 échecs, 11 réussites | `green.txt` : 23 tests ciblés réussis |
| Expiration OpenFootball cohérente avec le prochain import | `expiry-red.txt` : environ 7 heures observées, 26 attendues | `expiry-green.txt`, `expiry-final.txt` : 12 cas SQL sur les trois voies de publication, conservation des durées API/démo, avertissement à expiration réelle et refus atomique d’une configuration invalide |

Checkpoints : `03d52c6` → `5b73674` pour la supervision ; `6cf8aaa` → `99efa42` pour l’expiration. Les tests de limites et les contrôles d’intégration complètent ces cycles sans remplacer leur preuve RED. La liste finale des validations ci-dessous précise les commandes et leurs limites.

Les premiers essais SQL/UI conservaient une autre exécution récente après vieillissement d’une seule ligne : un scénario distinct confirme qu’il est correct de rester actif dans ce cas (`multiple-observations-diagnostic.txt`). Le test simule désormais l’absence de **toute** observation récente. L’ancien contrôle d’authentification lançait aussi un vrai import fournisseur : il atteint maintenant une validation de requête authentifiée sans import, puis le nouveau scénario vérifie un vrai cron sans données à actualiser. Le test attend la convergence du cache serveur avant d’affirmer le score. Aucun délai de cache de production n’a été raccourci pour faire passer un test.

## Données requises pour terminer la vérification réelle

Le diagnostic [vps-readonly.sh](vps-readonly.sh) doit être copié-collé depuis le dossier du dépôt sur le VPS. Il liste les services démarrés et interroge l’API privée de santé depuis le conteneur, en lisant le secret localement sans l’afficher. Sa partie Node a été exécutée contre le serveur local isolé et contrôlée contre la fuite des valeurs secrètes (`vps-readonly-local-test.json`). Le wrapper Docker n’a pas été exécuté ici : Docker est indisponible dans cet environnement.

L’avertissement `SECONDARY_NOT_CONFIGURED` concerne l’API-Football facultative ; il ne prouve pas que le flux Fotmob, sans cette clé, soit désactivé.

L’utilisateur n’a fourni ni date de baisse ni exemple d’URL Search Console. Restent nécessaires pour expliquer l’indexation : performances par date/page/requête, exemples « Découverte, actuellement non indexée », inspections avec canonical choisi, dernière exploration et statut du sitemap. Aucune garantie de classement, d’indexation de tout le catalogue ou de score « parfait » n’est annoncée.

Les nouvelles corrections restent locales sur `audit/seo-technique-2026-11-13`. Le dépôt distant a été relu : `master` est toujours la base `fc9214f`. Aucun push ni déploiement n’a été effectué. Aucune base football de production n’a été utilisée ou modifiée. Les anciens rapports et l’incident de télémétrie initial restent conservés ; les nouveaux parcours Analytics locaux vérifient l’absence de collecte de production.

## Validation finale de cette étape

| Vérification | Résultat et preuve |
|---|---|
| Suite Vitest complète | **407 tests réussis, 74 fichiers**, aucun ignoré (`tests-latest.txt`) |
| TypeScript / ESLint | **PASS**, aucun avertissement (`types-latest.txt`, `lint-latest.txt`) |
| Build de production | **PASS**, Next.js 16.4.6 standard (`build-latest.txt`) |
| Couverture des deux nouveaux modules de supervision/politique | **100 %** des 27 lignes, 28 instructions, 46 branches et 6 fonctions instrumentées ; 20 tests ciblés (`coverage-final.txt`, `coverage-summary-final.json`). Ce n’est pas la couverture globale de l’application. |
| Expiration SQL réelle | **PASS** : 12 cas de publication, modes HTTP/boucle, API/démo inchangés, expiration réelle signalée et configuration invalide refusée atomiquement ; relance avec `APP_ENV=production` (`expiry-final.txt`) |
| Protection du test SQL | **PASS** : refus d’une URL de base externe avant création du client ; suppression limitée à une base locale créée par ce test (`expiry-guard.json`) |
| SQL et navigateur, deux modes | **PASS**, y compris vrai cron authentifié sans import fournisseur, preuve enregistrée, refus sans authentification, alerte d’inactivité et administration sans débordement à 320, 390 et 1 440 px (`sql-ui-latest.txt`) |
| Crawl SEO local complet | **599 pages**, **8 987 contrôles** : 8 986 PASS, un WARNING HTTP local, **aucun FAIL** (`seo-latest.txt`, `seo-summary-latest.json`) |
| Liens locaux | 3 213 destinations découvertes, 2 615 destinations supplémentaires contrôlées, **aucun lien cassé ni redirection intermédiaire** |
| Rendu et accessibilité | 18 vues SEO, aucune erreur de page, aucun débordement et aucune violation axe dans ces vues |
| Maillage local | 589 URL indexables atteignables depuis l’accueil, profondeur maximale trois clics sur les fixtures |
| Poids HTML local | Maximum **261 631 octets** ; bilan **86 988 octets**. Le volume des fixtures diffère de la production. |
| Parcours E2E pertinents relancés | **18 réussis**, ordinateur/mobile : plateforme, sécurité, authentification, navigation, recherches, favoris et isolation Analytics (`e2e-latest.txt`). La suite complète antérieure de 70 réussites et deux exclusions conditionnelles est historique ; elle n’est pas présentée comme relancée à cette étape. |
| Sécurité HTTP | **18 contrôles sans échec** (`security-latest.txt`, `security-http.json`) |
| Serveur standalone, origine publique | **11 pages importantes HTTP 200**, canonical/robots conformes, sitemap XML de 589 URL (`standalone-latest.txt`) |
| Santé du standalone | **PASS** : mode HTTP détecté, requête sans secret refusée, absence de job correctement signalée par 503 dans cette base de test sans observations (`standalone-health-latest.json`) |
| Dépendances | `npm audit` : **zéro vulnérabilité signalée**, production et développement (`npm-audit.json`). Aucune dépendance n’a changé dans cette étape. |
| Docker/Caddy/Nginx complets | **NON TESTÉ**, Docker indisponible localement. Serveur Next standalone exécuté ; cela ne remplace pas un test de la pile réelle. |
| Google Search Console, CWV terrain et Rich Results Test externe | **NON VÉRIFIÉS EXTERNEMENT** |

Les données utilisées par les tests SQL sont synthétiques et les bases jetables sont supprimées après exécution. Le test d’expiration ne peut pas utiliser la base Aiven par héritage d’environnement. Les captures PNG restent locales et ignorées par Git ; les résultats structurés et captures HTML compressées sont versionnés. Les artefacts historiques à la racine ont été restaurés après copie des nouveaux résultats.

## SEO POST-MODIFICATION

Build, metadata, URLs, canonical, sitemap, robots, maillage, images, mobile, JSON-LD et erreurs techniques : **PASS sur les contrôles locaux exécutés**. Indexabilité technique locale : PASS ; indexation effective par Google : NON VÉRIFIÉE. Performance : poids/rendu contrôlés localement, CrUX et INP terrain non mesurés. **Production : WARNING**, dernière publication ancienne et diagnostic des synchronisations encore requis. Les corrections locales ne sont pas une preuve de correction déployée ni de reprise d’indexation.

Après une livraison autorisée, recontrôler le domaine public, ses pages importantes et leurs balises, le poids HTML et la fraîcheur des données ; soumettre le sitemap canonique dans Search Console et inspecter un échantillon prioritaire des URL concernées. Ne pas demander artificiellement l’indexation massive de tout le catalogue ni traiter une longueur de titre comme une limite technique absolue.

## Commandes de reproduction

```sh
npm run typecheck
npm run lint
npm test -- --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000
npm run build
# Ces tests s’exécutent sur la machine LOCALE, jamais sur la base du VPS.
DATABASE_URL=postgresql://postgres:isolated-seo-test-only@localhost:55439/proba_match_ci_seo USE_AIVEN_DATABASE=false npm run test:scheduler-db
DATABASE_URL=postgresql://postgres:isolated-seo-test-only@localhost:55439/proba_match_ci_seo USE_AIVEN_DATABASE=false FOOTBALL_SCHEDULER_MODE=worker-loop FOOTBALL_VERIFY_UI=true npm run test:football-db
# Après démarrage du serveur de production local sur la base isolée :
VERIFY_URL=http://localhost:3097 SEO_CANONICAL_ORIGIN=http://localhost:3097 npm run test:seo
E2E_BASE_URL=http://localhost:3097 npm run test:e2e -- tests/e2e/hardening.spec.ts tests/e2e/platform.spec.ts tests/e2e/analytics-isolation.spec.ts --timeout=120000
VERIFY_URL=http://localhost:3097 node scripts/verify-security.mjs
```
