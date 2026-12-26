# Atelier CAO

Modeleur 3D de pièces pour tablette Android (pensé pour la Galaxy Tab S9), dans l'esprit de SolidWorks : esquisses cotées, fonctions, arbre de création, mise en plan. Tout fonctionne hors ligne, sans compte.

## Ce que l'application sait faire

- **Esquisses** sur plan, face ou plan décalé :
  - ligne, ligne de construction, rectangles (sommet, centre, 3 points, parallélogramme), cercles, arcs, ellipse, polygone, rainures droites et en arc, spline, point ;
  - ajuster (ciseaux), prolonger, décaler, congé, chanfrein, symétrie, conversion d'arêtes, répétitions linéaire et circulaire, déplacer, copier, pivoter, échelle ;
  - relations, cotes pilotantes et pilotées (une cote accepte un calcul, par exemple `40/2+3`).
- **Fonctions** :
  - bossage et enlèvement de matière (extrudé, révolution, balayé, lissé), fonction mince, perçage (simple, lamé, fraisé, avant-trou de taraudage), congé, chanfrein, coque, dépouille ;
  - répétitions linéaire, circulaire et pilotée par une esquisse, symétrie ;
  - plan, axe de référence, hélice (ressorts) ;
  - corps : combiner, fractionner, déplacer ou copier, supprimer, échelle.
- **Arbre** modifiable : éditer, renommer, déplacer, désactiver, barre de reprise.
- **Filetages** métriques ISO (vis et taraudages) avec jeu réglable pour l'impression 3D : filets réels dans le STL, le 3MF et le STEP.
- **Texte** gravé ou en relief, huit polices embarquées.
- **Évaluer** : mesure, propriétés de masse, vue en coupe, relevé de surface au sol (surface, périmètre, plan PDF ou DXF).
- **Mise en plan** : vues, cotes, cartouche, PDF.

| Format | Ouvrir | Enregistrer |
|---|---|---|
| STEP (.step, .stp) | oui, comme volume importé modifiable par de nouvelles fonctions | oui, AP214, s'ouvre dans SolidWorks |
| Macro SolidWorks 2025 (.txt) | non | oui, refait les esquisses, cotes et fonctions dans SolidWorks |
| .atelier | oui, avec esquisses et fonctions | oui |
| STL, 3MF | non | oui, pour l'impression 3D |
| PDF | non | oui, mise en plan et relevé de surface |
| DXF | non | oui, relevé de surface |
| .sldprt | non : format fermé, lisible seulement par SolidWorks | non |

De la tablette vers SolidWorks, deux chemins : la **macro**, qui donne un arbre modifiable, et le **STEP**, qui donne le volume exact sans l'arbre. De SolidWorks vers la tablette, seul le STEP convient.

### Utiliser la macro

1. Ouvrir le fichier `… - macro SolidWorks.txt` avec le Bloc-notes et tout copier.
2. Dans SolidWorks : Outils > Macro > Nouvelle, donner un nom, enregistrer.
3. Remplacer tout le texte de la fenêtre par le texte copié, puis F5 (si une liste apparaît, choisir `main`).

La macro mesure chaque fonction après l'avoir créée (volume, centre de gravité) et la refait autrement si le résultat diffère ; un compte rendu signale ce qui reste à vérifier. Les filetages deviennent des filetages cosmétiques, le texte des contours d'esquisse. Elle a été mise au point avec un simulateur de l'API construit sur la documentation officielle, pas encore dans SolidWorks même.

## Développer

```bash
npm install
npm run dev      # version navigateur
npm test         # tests du solveur, du noyau et des exports
npm run build    # produit dist/
npm run apk      # produit android/build/AtelierCAO-*.apk (voir android/build.sh)
```

L'APK se construit sans Android Studio, avec les paquets Debian/Ubuntu cités dans `android/build.sh`. La clé de signature n'est pas dans le dépôt : pour publier une mise à jour installable par-dessus la version existante, indiquez-la avec `ANDROID_KEYSTORE` et augmentez `VERSION_CODE`.

## Organisation

- `src/core` : modèle de document, solveur de contraintes, contours, cotes
- `src/kernel` : reconstruction des pièces avec Open CASCADE, dans un Web Worker
- `src/view` : vue 3D, gestes, outils d'esquisse
- `src/ui` : interface
- `src/export` : STL, 3MF, PDF, DXF, macro SolidWorks (`swmacro.bas` est la boîte à outils VBA)
- `android` : enveloppe Android (WebView, fichiers, partage)

Licences des composants : [public/LICENCES.txt](public/LICENCES.txt). SolidWorks est une marque de Dassault Systèmes ; ce projet est indépendant.
