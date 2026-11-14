# TDD — cohérence du planificateur et validité des publications

Branche `audit/seo-technique-2026-11-13`, base distante `master` relue à `fc9214f`.

- `03d52c6` : RED exécuté, quatre contrats échouent sur la supervision HTTP quotidienne et sa sélection dans le Compose (`red.txt`).
- `5b73674` : GREEN, 23 tests ciblés réussis, observation de vrais `SyncRun`, budgets du mode HTTP explicites, absence et échec non masqués (`green.txt`).
- `b821450` : limites temporelles et extraction du contrôle de fraîcheur, couverture ciblée instrumentée vérifiée.
- `bb36bef` : intégration SQL/navigateur, vrai cron sans import fournisseur, observation et inactivité, authentification, robots et trois largeurs ; cache serveur attendu sans changer ses délais (`sql-ui.txt`).
- `6cf8aaa` : RED SQL réel, expiration observée d’environ sept heures contre 26 attendues pour le mode quotidien (`expiry-red.txt`).
- `99efa42` : GREEN SQL, publications complètes/profils/détails alignées sur la cadence ; durées API/démo préservées, vraie expiration signalée et publication invalide atomiquement refusée (`expiry-green.txt`).
- `05b0add` : couverture des politiques et garde de création/suppression de la base jetable ; suite complète 407 tests réussis et relance SQL avec `APP_ENV=production` (`tests-latest.txt`, `expiry-final.txt`).

Les erreurs de compilation et le premier lint sont conservés : inférence du type de mode, nom `document` masqué par une fixture et contrôle de temps déplacé du composant vers son service. Elles ne remplacent pas les RED fonctionnels ci-dessus.

Les essais SQL/UI intermédiaires ont révélé un scénario de test incorrect : vieillir un seul job ne rend pas le planificateur inactif si un autre job récent existe. Le diagnostic minimal conserve les trois états observés avant/après. L’ancien appel positif d’authentification lançait aussi des fournisseurs réels ; le test atteint maintenant une validation authentifiée sans import, puis valide un vrai cron sans rencontre sélectionnée. Aucun résultat de test échoué n’est présenté comme une régression de production sans preuve.

Validation finale : types/lint/build PASS ; 407 tests unitaires sur 74 fichiers PASS ; couverture des deux modules ciblés 100 % ; SQL et SQL/UI PASS ; 599 pages SEO et 8 987 contrôles, zéro FAIL et un WARNING HTTP local ; 18 E2E pertinents et 18 contrôles de sécurité PASS ; standalone 11 pages 200 et sitemap de 589 URL. Résultats dans `artifacts/seo-scheduler-2026-11-14/`.

Aucun push ou déploiement. Le sitemap public est toujours composé des 6 856 URL initiales ; les API contournant le cache confirment une dernière publication au 6 novembre. Ce dernier point n’est pas déclaré résolu sans le diagnostic du VPS. Objectif global encore non démontré en production.
