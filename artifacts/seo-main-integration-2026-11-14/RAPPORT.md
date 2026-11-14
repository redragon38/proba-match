# Intégration de l’audit SEO dans main — 14 novembre 2026

Publication sur `main` explicitement demandée par le propriétaire. Aucun déploiement VPS effectué par l’agent.

## Intégration

La branche distante main `c26c71ff63a69922b1adc2de2b1f46c88cd145a1` contient 16 commits absents de la branche d’audit. Ils sont conservés dans la fusion : récupération du catalogue, fraîcheur des révisions, pagination et agrégations du bilan côté serveur, protection des imports, personnalisation VPS et cadence OpenFootball toutes les six heures.

La politique historique de l’audit (cron quotidien, 26 heures) est donc remplacée par sept heures pour les sources et les snapshots OpenFootball, avec une marge sur la cadence de six heures. La surveillance du job temps réel reste fondée sur une exécution réellement observée (15 minutes maximum), et la synchronisation secondaire quotidienne conserve son budget de 26 heures. Le prochain créneau affiché suit 00:15, 06:15, 12:15 et 18:15 UTC.

## TDD et conflits

Les tests mis à jour avant la correction de cadence échouent réellement : cinq échecs (`tdd-red.log`). La première suite complète met également en évidence deux tests de révision employant un catalogue vide, désormais justement refusé par la récupération du catalogue, et l’ancien appel de la page bilan sans searchParams. Les fixtures et les appels sont adaptés au contrat de main. Un contrôle conservé détecte ensuite le champ arbitre encore transmis au navigateur : le bilan public réutilise maintenant la projection explicite performanceView, sans perdre les calculs globaux, les filtres ni la pagination de main.

Les six fichiers ciblés passent : 28 tests (`targeted-green.log`). Les journaux initiaux sont conservés et ne constituent pas une validation finale.

## Vérifications déjà terminées

- Build de production Next.js 16.4.6 réussi, y compris TypeScript (`build-final.log`). Avertissement local de lockfile parent hors dépôt ; aucun échec de compilation.
- ESLint réussi (`lint-final.log`).
- SQL réel : toutes les publications, les deux modes de planification, API/démo, rollback d’une configuration invalide et expiration contrôlée réussis (`scheduler-db.log`).
- SQL/UI : imports, idempotence, verrous, quotas, scores, rafraîchissement automatique, auth cron, supervision HTTP réellement observée, santé protégée et administration à trois largeurs réussis (`football-db.log`). Bases PostgreSQL jetables locales seulement.
- Sécurité HTTP : 19 contrôles, aucun échec (`security-http.json`).
- Containment mobile : un test navigateur réussi (`mobile-containment.log`).

## Limites externes

Les preuves locales utilisent des fixtures synthétiques explicitement isolées. Elles ne démontrent ni le déploiement du VPS ni l’indexation Google. Les exports Search Console et les diagnostics privés du VPS n’ont pas été fournis. Les constats publics et les 8 361 URL HTML effectivement analysées lors de l’audit initial restent documentés dans les rapports antérieurs. Aucune promesse de classement ni de « SEO parfait » n’est faite. Vercel reste exclu de la configuration active.

## Suite unitaire et ressources locales

La suite complète finale valide 467 tests dans 93 fichiers ; les sept autres sont bloqués par le hook d’initialisation PGlite à 30 secondes lors de deux passages sur la machine chargée. Aucun test SQL n’est supprimé. Le délai du hook est porté à 120 secondes, sans changer les assertions. Le passage isolé valide ensuite les sept tests en 16,23 secondes (`database-green.log`). Bilan : 474 tests vérifiés ; le passage complet initial n’est pas présenté comme entièrement vert.

`npm audit` ne signale aucune vulnérabilité, dépendances de développement comprises (`npm-audit.json`).

L’audit SEO parallèle a été interrompu avec un checkpoint de 500 pages, aucun échec enregistré, pour séquencer les contrôles navigateur lourds. Un test de reflow/axe E2E dépasse alors le délai local de 120 secondes, sans assertion fonctionnelle en échec ; une vérification isolée doit terminer avant publication. Ces interruptions et délais ne sont pas assimilés à des succès.

## Domaine du déploiement VPS

Compose impose maintenant explicitement `APP_ENV=production` et `NEXT_PUBLIC_SITE_URL=https://proba-match.com` à app et worker. Une ancienne variable privée du VPS ne peut ainsi réactiver une origine Vercel ou un mode preview. Aucun fichier privé `.env.vps` n’est modifié. Le test préalable échoue réellement sur cette absence (`compose-red.log`), puis doit passer après correction. Docker n’est pas installé sur cette machine : le démarrage Compose réel reste à valider sur le VPS ; le script de déploiement appelle `config --quiet` avant de construire et remplacer les services.

## Validation finale des unités et des parcours

- Suite complète après correction du délai de hook et de la configuration Compose : **474 tests réussis dans 94 fichiers**, aucun ignoré (`unit-green.log`). Les échecs et relances précédents restent historiques.
- Parcours navigateur : **77 réussis, deux scénarios conditionnels non applicables et un dépassement de délai** dans le passage de 80 scénarios (`e2e.log`). Le scénario restant réussit ensuite en relance isolée avec une limite de 300 secondes, en 2,7 minutes (`hardening-green.log`). Donc 78 scénarios validés au total, sans prétendre que le premier passage était entièrement vert. Les assertions reflow, clavier, axe et CSP n’ont pas été désactivées.
- ESLint final réussi (`lint-green.log`).
- Compose : test RED réel puis **trois tests réussis** après déclaration explicite du domaine et du mode production (`compose-green.log`).
- Build standalone réellement lancé avec APP_ENV production et le domaine public : **11 pages importantes HTTP 200**, canonical .com, aucune directive noindex, aucune référence Vercel ; robots et **600 URL uniques** du sitemap valides (`standalone.json`). PostgreSQL isolé uniquement.

## SEO POST-MODIFICATION — crawl final terminé

**611 pages, 9 777 contrôles : 9 775 PASS, deux WARNING, zéro FAIL.** Le checkpoint de 500 pages est repris, puis le crawl se termine sans troncature. Le sitemap local contient 600 URL uniques ; 3 226 liens internes sont découverts, 2 616 liens supplémentaires contrôlés, aucun lien cassé, aucune redirection supplémentaire ni candidat orphelin. Vingt vues navigateur sont contrôlées. Le plus grand HTML mesure 262 681 octets. Preuves : `local-seo.json.gz`, `local-seo.md`, `seo-summary.json`, `seo-green.log`.

Les deux avertissements sont explicites : l’audit utilise HTTP sur localhost, et le contrôle de fraîcheur authentifié n’est pas demandé à ce serveur de fixtures dépourvu de planificateur actif. La santé/auth et les observations de jobs sont testées séparément dans l’intégration SQL/UI ; le mode production/canonical est testé séparément dans le standalone. Ces contrôles locaux ne prouvent pas la fraîcheur du VPS réel.

| Zone | Résultat | Limite |
| --- | --- | --- |
| Build, TypeScript, lint | PASS | Build final et lint final exécutés |
| Directives d’indexation, metadata, URLs, canonical | PASS | Corpus isolé et standalone ; indexation Google NON VÉRIFIÉE |
| Sitemap, robots | PASS | 600 URL locales ; sitemap public initial analysé dans le premier audit |
| Maillage, images, JSON-LD | PASS | Contrôles automatiques du corpus isolé, liens sans troncature |
| Mobile, erreurs navigateur | PASS | 20 vues SEO et parcours E2E ; relance du timeout documentée |
| Poids HTML | PASS | Maximum 262 681 octets dans les fixtures |
| CWV terrain, GSC et VPS déployé | NON TESTÉ | Données privées et accès VPS absents ; déploiement non effectué |

La publication GitHub est autorisée explicitement. Aucun push forcé, effacement de page publique ni modification de données de production n’est nécessaire. La procédure VPS existante conserve les adaptations examinées et s’arrête si leur état a changé.
