# Schémélec

Application tablette de schématisation électrique, pour l'industrie et le tertiaire. Elle s'utilise au doigt, fonctionne hors connexion et enregistre tout sur l'appareil.

## Ce qu'elle fait

- **Bibliothèque de 187 symboles** classés par catégorie, avec l'image de chacun : alimentation, protection, préactionneurs, commande, capteurs, actionneurs, signalisation, tertiaire, automate et mesure, implantation.
- **Tout se renomme** : repère, désignation, calibre, référence et numéros de bornes. Renommer une bobine renomme aussi ses contacts.
- **Fils en couleur** : rouge, bleu, noir, vert/jaune, vert, jaune, et marron, gris, orange, violet. Trois phases se tirent d'un seul geste.
- **Symboles personnalisés** : lignes, rectangles, cercles, arcs, textes et bornes, en partant de zéro ou d'un symbole existant.
- **Simulation** : actionnez les boutons, capteurs et disjoncteurs au doigt et suivez le courant.
- **Dossier complet** : plusieurs folios, références croisées, vérification du câblage, nomenclature.
- **Export** en PDF, PNG, SVG, nomenclature CSV et fichier projet.
- **6 modèles** : démarrage direct, inversion de sens, étoile-triangle, va-et-vient, tableau tertiaire, automate.

## Les gestes

| Geste | Effet |
| --- | --- |
| Toucher un symbole de la bibliothèque | Le pose, et le raccorde sous la sélection |
| Glisser un symbole de la bibliothèque | Le pose où vous voulez |
| Toucher deux fois un composant | Le renomme |
| Tirer depuis une borne | Trace un fil |
| Glisser un composant | Le déplace, les fils suivent |
| Appui long | Sélectionne plusieurs éléments |
| Pincer, ou glisser à deux doigts | Zoome et déplace la vue |

## Installer sur une tablette

L'application doit d'abord être en ligne :

1. dans GitHub, ouvrez **Settings**, puis **Pages**, et choisissez la source **GitHub Actions** ;
2. fusionnez cette branche dans `main`, ou relancez l'action **Schémélec** depuis `main` ;
3. ouvrez l'adresse affichée par GitHub sur la tablette :
   - **iPad** (Safari) : Partager, puis « Sur l'écran d'accueil » ;
   - **Android** (Chrome) : menu, puis « Installer l'application ».

Les projets restent dans le navigateur de la tablette. Exportez le fichier projet pour en garder une copie ou le passer à quelqu'un.

## Développer

```sh
npm install
npm run dev            # serveur de développement
npm test               # moteur de simulation, liaisons, tracé des fils, sauvegarde
npm run build          # application installable, dans dist/
npm run e2e            # parcours tactiles dans un navigateur (demande Playwright et un build)
npm run build:single   # version en un seul fichier HTML, dans dist-single/
npm run e2e:single     # contrôle de cette version
```

| Dossier | Contenu |
| --- | --- |
| `src/symbols` | Dessin et comportement des symboles |
| `src/model` | Liaisons, tracé des fils, repères, nomenclature |
| `src/sim` | Moteur de simulation |
| `src/editor`, `src/ui` | Folio tactile et interface |
| `src/export` | PDF, images et fichiers |
| `src/templates` | Modèles de départ |

## Limites

Les symboles suivent les usages de la norme IEC 60617, sans être certifiés. La simulation vérifie la logique du câblage ; elle ne calcule ni sections, ni protections, ni chutes de tension. Un schéma doit être validé par une personne compétente avant toute réalisation.

## Sources et licences

- Les symboles sont dessinés pour ce projet. La collection [QElectroTech](https://github.com/qelectrotech/qelectrotech-elements) a servi de référence pour vérifier la couverture, sans reprise de fichiers.
- Polices Roboto Condensed (`src/assets/LICENCE-Roboto-Condensed.txt`) et Figtree, sous licence SIL OFL 1.1.
