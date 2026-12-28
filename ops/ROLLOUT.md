# Proba Match — restauration séparée du web et du worker

Exécuter le crawl sur un poste extérieur disposant de Python 3 et du checkout de cette branche. Ne lancer qu’une instance par fichier SQLite. Après chaque déploiement utiliser un **nouveau** fichier. Les commandes suivantes commencent par les 146 articles et produisent un CSV et un journal SQLite. La sortie 1 indique des anomalies ou des URL encore en attente dans le périmètre demandé.

```sh
python3 ops/crawl.py apres.sqlite guides --limit 200
python3 ops/crawl.py apres.sqlite pages --limit 500
python3 ops/crawl.py apres.sqlite pages --limit 500
python3 ops/crawl.py apres.sqlite variants --limit 200
```

Répéter pages jusqu’à épuisement, puis variants pour les liens avec paramètres. Relancer avec --retry pour reconfirmer les anomalies après analyse et temporisation. Le journal conserve les mesures précédentes. Les priorités 0 et 1 sont les articles, 2 les pages racines, 3 les fichiers sitemap, 4 les entrées sitemap, 5 les autres pages liées et 6 les variantes. Un code NULL reste à tester, 0 signale une erreur ou une exclusion robots. Vérifier la colonne issue même pour les 200. Les fragments, fichiers statiques, URL sensibles, pages privées et liens hors domaine sont exclus. Les liens ajoutés uniquement en JavaScript et les URL orphelines hors inventaire ne sont pas découverts. Une série de 3 erreurs serveur, ou un refus 403 ou 429, interrompt le lot. En cas de 429 respecter Retry-After avant toute reprise. Un intervalle d’une seconde entre réponses et requêtes ne permet pas d’inspecter 7 321 pages en une heure. Mesurer la progression réelle et reporter les lots restants.

## Console KVM

Depuis /opt/proba-match/app, utiliser sudo git fetch origin ops/verified-rollout. Remplacer PIN par le commit vérifié fourni séparément. Les commandes lisent le script depuis Git sans checkout. Le téléchargement privé requiert l’accord du propriétaire pour autoriser GitHub CLI via le navigateur. Le compte doit avoir accès aux artefacts. Vérifier les permissions affichées et le code à usage unique. Ne jamais saisir de jeton dans la console. Le script utilise gh, ou extrait le paquet Ubuntu gh temporairement si disponible. Il impose une configuration éphémère dans un dossier privé sur tmpfs /run, contenant temporairement le jeton en clair accessible à root. En cas d’arrêt brutal vérifier les fichiers temporaires. Révoquer une autorisation GitHub CLI dédiée après usage. Une révocation globale peut déconnecter les autres postes. Si le propriétaire refuse ce flux, déposer les ZIP officiels inchangés sous /opt/proba-match/verified-490989d/app.zip et worker.zip par un canal privé autorisé, puis sauter fetch.

```sh
git show PIN:ops/ship.py | sudo python3 - fetch
git show PIN:ops/ship.py | sudo python3 - app
```

Attendre le contrôle extérieur des 146 fiches (200 directs, contenu, source et canonique), du catalogue et du sitemap avant de continuer. Vérifier RAM, disque et redémarrages. Intervenir en dehors des traitements longs pour le worker.

```sh
git show PIN:ops/ship.py | sudo python3 - worker
git show PIN:ops/scheduler.sh | sudo sh
git show PIN:ops/health.sh | sudo sh
```

Le worker doit répondre 401 sans authentification. Vérifier ensuite les exécutions réelles et la fraîcheur sur plusieurs cycles. Aucun changement de quota ou de cadence cron. Retour arrière séparé, en ordre inverse si nécessaire.

```sh
git show PIN:ops/ship.py | sudo python3 - undo-worker
git show PIN:ops/ship.py | sudo python3 - undo-app
```

Les sauvegardes, archives et surcharges restent sous /opt/proba-match/verified-490989d. Les images précédentes sont conservées avec un tag dédié. Ces surcharges ne réécrivent pas le compose local. Une future reconstruction ou relance Compose sans elles peut rétablir l’ancienne version. Prévoir l’intégration durable après revue. Ne pas purger les images ni les volumes.
