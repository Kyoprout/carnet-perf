# Carnet — Perf & Assiduité

PWA (installable, hors-ligne) de suivi d'entraînement muscu/sport. HTML/CSS/JS
vanilla, données en `localStorage` sur l'appareil, **aucun backend**.

## Contenu

```
carnet-perf/
├── index.html              coquille de l'app (2 écrans + nav basse)
├── styles.css              thème "dark forest" — accordéon, steppers, anneau
├── data.js                 le programme (5 séances, exercices)
├── logic.js                double progression, tendance, 1RM, assiduité
├── app.js                  état (localStorage), rendu, événements, PWA
├── manifest.webmanifest    métadonnées d'installation
├── sw.js                   service worker (offline + cache des polices)
├── icons/                  icônes PNG (générées)
└── tools/gen-icons.py      régénère les icônes (Python, sans dépendance)
```

## Lancer en local

Un service worker exige HTTP (pas `file://`). Depuis le dossier :

```bash
python -m http.server 8080
```

Puis ouvrir <http://localhost:8080> dans le navigateur.

## Installer sur le téléphone

Le plus simple pour un usage à la salle : héberger le dossier sur une URL HTTPS
(GitHub Pages, Netlify, Vercel, ou tout hébergement statique), l'ouvrir sur le
téléphone, puis :

- **Android / Chrome** : menu ⋮ → « Ajouter à l'écran d'accueil » (ou le bouton
  « Installer » qui apparaît en haut de l'app).
- **iPhone / Safari** : bouton Partager → « Sur l'écran d'accueil ».

Une fois installée, elle fonctionne hors-ligne. À la première ouverture *en
ligne*, les polices se mettent en cache pour l'offline ; sans connexion la toute
première fois, des polices système prennent le relais.

## Sauvegarde des données

- **Exporter (JSON)** (menu ⋯) : télécharge un fichier de toutes tes données.
- **Importer (JSON)** : restaure depuis un fichier exporté (remplace tout).
- **Réinitialiser** : efface tout (double confirmation).

Les données vivent uniquement dans le navigateur de l'appareil : pense à
exporter de temps en temps pour ne rien perdre (changement de téléphone, cache
effacé…).

## Régénérer les icônes

```bash
python tools/gen-icons.py
```

## Notes de logique

- **Double progression** : `low` = reps cibles, `high` = `low + 2` (coiffe :
  `low + 3`). Sous `high` → +1 rep à charge égale ; à `high` → +`inc` kg et
  retour à `low` reps. Charges arrondies au 0,5 kg.
- **Explosif** : rappel « si la vitesse chute, tu ne montes pas ».
- **Coiffe (épaule)** : incrément plafonné + message « priorité contrôle ».
- **1RM estimé** (Epley) : affiché seulement sur les mouvements composés /
  explosifs, jamais de suggestion de tester un vrai max.
- **Hold** (gainage) : +5 s quand la cible est tenue. **Reps** : +1 rep.
  **Mob** : simple coche « fait » datée.
- **Plan des prochaines séances** : projection de la double progression sur les
  3 séances suivantes (« Ensuite : 40×10 → 42,5×8 → 42,5×9 »), affichée sur les
  exercices à charge.
- **Stagnation** : 3 séances consécutives sans nouveau record (score Epley) →
  badge « Plateau » + réaction : **décharge −10 %** et reconstruction rep par
  rep (composé/explosif) ; coiffe : on ne décharge pas, stagner y est normal ;
  reps/hold : durcir l'exercice plutôt que forcer. Une grosse baisse volontaire
  (> 7 % vs la séance d'avant) démarre un nouveau cycle — pas de décharges en
  cascade.
- **Séries** : chaque exo se logge série par série (« Valider la série 2/4 ») ;
  l'entrée du jour stocke `sets:[8,8,7]`. La progression est calée sur la série
  la plus faible, le e1RM/les records sur la meilleure. Les séries en cours
  survivent à un rechargement (`pending`). Anciennes entrées `{reps}`/`{seconds}`
  toujours lisibles.
- **Minuteur de repos** : démarre à chaque série validée — explosif 2 min 30,
  composé 2 min, isolation 90 s, coiffe 60 s, gainage 60 s. Bip + vibration à la
  fin, tap pour passer.
- **Notes par exercice** : champ libre persistant (hauteur de box, réglages…).
- **Courbe détaillée** : dans Progrès, taper une ligne de record déplie la
  courbe complète de l'historique (records marqués, max e1RM, dates).
- **Assiduité** : séances du mois, série de semaines consécutives (avec tolérance
  pour la semaine en cours), bande des 21 derniers jours, ✓ par séance/semaine.
- **Blocs (rotation tous les 2 mois)** : chaque séance est faite de *slots*
  (patterns de mouvement) avec 2-3 variantes qui tournent automatiquement tous
  les 2 mois calendaires (ancre : `programStart`, posée au premier lancement).
  Exceptions fixes : coiffe, face pull (santé épaule) et toute la mobilité.
  Chaque variante garde son propre historique ; au retour d'une variante après
  une pause > 6 semaines, reprise suggérée à −10 %. Indicateur « Bloc N ·
  nouveaux exercices dans X j » en tête de séance.
- **Records** (dernier onglet) : meilleure perf par exercice (meilleur score
  Epley pour la charge, max reps/secondes sinon), date relative du record,
  sparkline de la progression long terme (point orange si la dernière séance est
  le record), compteur de records battus sur 30 jours. Mobilité : nombre de
  fois cochée.
