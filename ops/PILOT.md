# Pilote externe, une campagne par version

Python 3.11+ sous Linux, aiohttp==3.14.5. Exécuter les tests avec python3 -B -m unittest discover -s ops -p 'test_pilot*.py' -v.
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

## Réseau imposé

Le pilote public exige le proxy HTTP CONNECT explicite de HTTPS_PROXY/https_proxy,
résolu par urllib.request.getproxies. Les exclusions système NO_PROXY, absence de proxy,
identifiants intégrés ou protocole incompatible arrêtent le lot. Ne jamais modifier
les règles réseau pour le lancer. Le proxy est passé explicitement à chaque GET,
trust_env=False évite la lecture implicite de netrc et un repli direct.
Validation TLS par le magasin Python système avec SSL_CERT_FILE éventuel.
Seule la recette HTTP sur 127.0.0.1 utilise une connexion directe.
La durée totale inclut CONNECT, TLS et le régulateur. Le journal ms commence
au départ du GET. Marge de 100 ms sur chaque intervalle de départ. Les arrivées
distantes peuvent fluctuer. Le proxy ajoute une négociation CONNECT par GET.

## Mesure ponctuelle sur le VPS

Vérifier extérieurement la bonne instance OVH, ses opérations, incidents et travaux
sur toute la fenêtre et le prochain lot, ainsi que les interventions locales.
Si tout est clair, exécuter depuis une copie vérifiée du commit, en terminal KVM.
Ne pas utiliser un pipeline qui pourrait exécuter un script partiel.

sudo python3 -I -B ops/pilot_permit.py --ovh-clear-at-start

Onze relevés espacés de 60 s, cgroups v2. Images web, worker et caches épinglées.
Caddy et scheduler identifiés par nom et projet/service Compose, empreintes
constantes sur la fenêtre, sans empreinte initiale indépendante. Les 6 conteneurs,
PID, compteurs, démarrages et états doivent rester identiques. Hausse de high,
max ou OOM, changement du boot, horloge incohérente ou écart >5 s bloquants.
CPU arrondi au supérieur, iowait inclus. Mémoire et espace minimum observés.
Quand OVH? apparaît, reconfirmer extérieurement puis saisir OVH-CLEAR sous 45 s
uniquement si la fenêtre et le lot sont dégagés. Sinon interrompre.
ovh_checked indique cette attestation humaine. Aucun appel OVH et aucune
garantie sur les événements entre mesures. Copier uniquement le JSON stdout
vers le fichier privé --permit de l'hôte externe. samples=11, window_s=600..605,
utc entier en secondes au dernier relevé. Les anciens formats sont refusés.
Le signal expire même en cours de lot. Contrôler en continu pendant le pilote,
retirer le permis dès alerte. Ne jamais modifier la date ni inventer de mesure.

## Diagnostic ponctuel

sudo python3 -I -B ops/pilot_permit.py --diagnose

Toujours stable=false, sortie 2. SINGLE_SAMPLE_ONLY indique une première lecture
complète dans les limites instantanées. Aucun CPU déduit d'un instantané.
samples compte les observations complètes. Les minima RAM/disque ne sont
présents qu'après lecture. CPU est le maximum des intervalles terminés.
DOCKER_INSPECT, WEB_INSPECT et DOCKER_INFO avec suffixe FAILED, TIMEOUT ou DENIED
localisent un défaut de commande. ROW_FORMAT, COMPOSE_LABEL, IMAGE_*, HEALTH,
CGROUP_LAYOUT, CGROUP_PATH et CGROUP_EVENTS concernent les identités ou sondes.
RAM, DISK et CPU indiquent un seuil atteint. Aucun message d'exception affiché.
Le diagnostic ne remplace jamais la fenêtre ni la confirmation OVH.

WEB_DELTA=None exige l'image épinglée sans montage applicatif ni labels de delta.
Pour la prochaine livraison, publier et vérifier une nouvelle révision du collecteur
avec le tuple WEB_DELTA renseigné depuis les preuves CI et le chemin exact de stage
approuvé. Ne pas apprendre ces valeurs depuis le conteneur observé. Vérifier aussi
la révision du collecteur sur KVM. Le contrôle compare les trois labels, le bind
unique en lecture seule, le SHA256 de release.json, la base et BUILD_ID. Il ne
recalcule pas les empreintes de tous les fichiers du paquet. Revenir au collecteur
de base après rollback. Aucun pin variable en argument ou en environnement.
