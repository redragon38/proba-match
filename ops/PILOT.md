# Pilote externe, une campagne par version

Python 3.11+ sous Linux, aiohttp==3.14.5. Exécuter les tests avec python3 -B ops/test_pilot.py -v.
La recette HTTP est limitée au loopback. Aucun test contre le site dans la CI.

Ne pas démarrer un autre scan. Suspendre le déclencheur habituel avant essai.
Le wrapper historique doit continuer à verrouiller NOM.crawl.lock pour NOM.sqlite.
Le pilote prend lui-même ce verrou (pas de double flock) et /tmp/proba-match-pilot.lock.
La coordination est locale à un hôte partageant ces fichiers. Aucun verrou distribué.
Le catalogue passé en argument doit correspondre à la version publiée.
Les nouveaux guides et les nouvelles lignes du sitemap sont prioritaires. Reprise des
status NULL. Les anciennes erreurs doivent rester visibles, sans retry automatique.
Le CSV conserve les six colonnes existantes. Le journal inclut robots.txt et les
pages bloquées par robots (status 0, issue robots, zéro requête pour ces dernières).
Une interruption n'est pas un succès et ne doit pas compter dans la couverture.
Le lot ne revisite pas automatiquement les lignes terminées. Une nouvelle campagne
requiert un nouveau fichier pour ne pas effacer les mesures précédentes.

Un opérateur ou un moniteur indépendant fournit un fichier JSON local mis à jour
atomiquement, limité aux mesures agrégées. utc est un horodatage Unix de moins de
300 s. stable doit être vrai après 10 minutes stables et maintenance faux.
ram_mib >=1536, free_mib >=2320, cpu_pct (CPU hôte, maximum des moyennes 1 min
sur 10 minutes) <50, oom_delta et restarts_delta nuls. Ne pas extrapoler une
mesure du conteneur à l'hôte. Retirer le fichier ou signaler stable=false pour
interrompre. Sans preuve récente, s'abstenir. Pas de sonde distante implicite.

Exemple de commande à relire, jamais lancée par ce dépôt :
python3 -B ops/pilot.py NOM.sqlite --guides CATALOGUE.json --permit ETAT.json --limit 10 --workers 1 --delay 2

Maximum 62 départs par invocation, robots et sitemap inclus. Le minuteur externe
doit assurer un seul lot par heure, sans rattrapage et sans autre GET dans le budget.
Le plafond est partagé par les deux tâches avant envoi des en-têtes, pas par URL.
Pas de redirection, cookie, décompression ou retry. Un 403/429, deux 5xx dans
le lot, une durée >=6 s, moyenne des quatre dernières >=4 s, erreur réseau,
réponse trop grosse, signal invalide ou 240 s de lot bloquent tout nouveau départ.
Une réponse déjà en vol peut être interrompue. Pour 3 s ou plus, intervalle porté
à 3 s, 4 s après un 5xx. Connexion 5 s, timeout total 12 s incluant régulation.
Sortie 0 = lot sans anomalie, 1 = anomalie, 2 = arrêt. Un succès ne certifie
jamais la totalité du sitemap. Ne pas publier les journaux SQLite ou CSV.
