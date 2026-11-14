# Suite TDD SEO du 14 novembre 2026

Branche : `audit/seo-technique-2026-11-13`. Complète les preuves du 13 novembre.

| Contrat | RED exécuté | Correction / GREEN | Checkpoints |
|---|---|---|---|
| Versions Next.js et Zod hors des plages vulnérables auditées | `dependencies-red.txt` : assertions sur le lockfile | Next 16.4.6, Zod 4.6.7, eslint-config-next aligné ; `targeted-green.txt` | `3f37d94` → `3a34465` |
| CSP compatible avec les endpoints Analytics régionaux, sans signaux publicitaires | `analytics-red.txt` : domaine régional absent | CSP et configuration GA4 mesure seule ; `targeted-green.txt` | `3dc1f6c` → `9f24154` |
| Outils de développement corrigés | `tools-red.txt` : versions minimatch / mocker vulnérables | Vitest/coverage 4.1.12 et override minimatch limité à typescript-estree ; suite 391 tests et build réussis | `4f322bd` → `523e964` |
| Hébergement VPS uniquement | `vps-red.txt` : six assertions échouent dans cinq fichiers | Crons/configuration Vercel retirés, `APP_ENV`, pool persistant, contrôles de fraîcheur VPS, origine Vercel refusée ; `vps-green.txt` : 30 tests réussis | `ca41eb5` → `18beb96` |
| Nettoyage après GREEN | Sans nouveau comportement | Paramètres et TTL inutilisés retirés ; `vps-refactor.txt` : 17 tests réussis | `77f674b` |

Le test de redirection Vercel (`df5c604`, `legacy-redirect-red.txt`) précédait la consigne explicite de l’utilisateur d’exclure Vercel. Cette approche a été abandonnée : aucune restauration du projet distant, aucune redirection Vercel livrée, aucun effacement de son historique d’audit. Le test a été remplacé par le contrat VPS avant la correction correspondante.

Toutes les exécutions sont locales. Aucun accès à la base de production, aucun push ni déploiement. Les logs cités sont conservés dans `artifacts/seo-followup-2026-11-14/` ; le rapport final indique les validations et limites.

## Maintenance du test SQL existant

`football-db-red.txt` échoue sur l’assertion ancienne de 30 minutes. Le code de base `fc9214f` utilisait déjà 2 minutes, renouvelées par heartbeat, et récupérait les verrous obsolètes au-delà de 5 minutes. L’assertion et la date du verrou testé ont été alignées sur 2 minutes, tout en conservant l’assertion de refus des jobs concurrents. Les appels aux limiteurs ont également été adaptés à leur signature sans requête. `football-db.txt` confirme la réussite SQL, sans changer le contrat du verrou en production.

Couverture additionnelle : helpers `deployment.ts` et `security-policy.ts`, 19 tests ciblés, 100 % lignes/instructions/fonctions et 81,81 % branches. Ce n’est pas une couverture globale de l’application.

La variante `FOOTBALL_VERIFY_UI=true` est également réussie (`football-db-ui.txt`). Les premiers essais (`football-db-ui-red.txt`, `football-db-ui-profile-red.txt`) conservaient des données serveur encore dans leur fenêtre de cache, malgré l’avance de l’horloge navigateur. Le test attend désormais la convergence réelle, avec une borne de 60 secondes et les mêmes assertions sur les scores, les profils, le HTML SEO, les largeurs, le document non rechargé, l’administration et les crons. Aucune durée de cache de production n’a été modifiée pour faire réussir le test.

## Validation finale

393 tests unitaires (73 fichiers) réussis ; types/lint et build standard réussis ; 70 E2E réussis et deux cas conditionnels ignorés ; SQL et SQL/UI réussis ; 599 pages SEO, 8 987 contrôles, aucun FAIL et un WARNING HTTP local ; sécurité HTTP 18 contrôles sans échec ; responsive 280 vues et 14 interactions sans échec. Le runtime standalone confirme 11 pages HTTP 200 et un sitemap de 589 URL sur la base isolée. Les logs correspondants sont dans le complément d’audit.
