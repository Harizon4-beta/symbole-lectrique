# Schémélec

Application tablette de schématisation électrique, électronique, pneumatique et hydraulique, pour l'industrie et le tertiaire. Elle s'utilise au doigt, fonctionne hors connexion et enregistre tout sur l'appareil.

## Ce qu'elle fait

- **Bibliothèque de 466 symboles** classés par catégorie, avec l'image de chacun : alimentation, protection, préactionneurs, commande, capteurs, actionneurs, signalisation, tertiaire, automate et mesure, implantation, électronique, hydraulique et pneumatique.
- **Électronique** : Arduino UNO R3 et Nano, ESP32-C3 SuperMini, ESP32-S3 (DevKitC et SuperMini), capteurs, écrans, relais, drivers de moteur, variateurs, LED, potentiomètres, boutons et commutateurs à 2 ou 3 positions. L'ordre des broches d'un module change d'un fabricant à l'autre : fiez-vous à leur nom.
- **Hydraulique et pneumatique** : pompes, compresseurs, traitement de l'air, distributeurs, réglage du débit et de la pression, vérins, moteurs, vide et mesure. Le même repère relie la bobine YV1 à son distributeur, le capteur B1 à son vérin, le moteur M1 à sa pompe.
- **Ensembles de puissance prêts à poser** : 2 sens de marche et étoile-triangle avec disjoncteur magnéto-thermique et verrouillage mécanique, variateur, démarreur progressif avec by-pass, démarrage direct.
- **Blocs commande** correspondants : posés après l'ensemble, ils reprennent ses repères et ajoutent l'alimentation 24 V~ si elle manque.
- **Tout se renomme** : repère, désignation, calibre, référence et numéros de bornes. Renommer une bobine renomme aussi ses contacts.
- **Fils en couleur** : rouge, bleu, noir, vert/jaune, vert, jaune, et marron, gris, orange, violet. Trois phases se tirent d'un seul geste.
- **Symboles personnalisés** : lignes, rectangles, cercles, arcs, textes et bornes, en partant de zéro ou d'un symbole existant.
- **Simulation** : actionnez les boutons, capteurs, disjoncteurs, broches de carte et distributeurs au doigt, et suivez le courant, l'air et l'huile jusqu'au mouvement des vérins.
- **Dossier complet** : plusieurs folios, références croisées, vérification du câblage, nomenclature.
- **Export** en PDF, PNG, SVG, nomenclature CSV et fichier projet.
- **Application Android** installable par APK, sans aucun accès au réseau.
- **10 modèles** : démarrage direct, inversion de sens, étoile-triangle, automate, vérin pneumatique, groupe hydraulique, Arduino et relais, ESP32 et moteurs, va-et-vient, tableau tertiaire.

## Les gestes

| Geste | Effet |
| --- | --- |
| Toucher un symbole de la bibliothèque | Le pose, et le raccorde sous la sélection |
| Glisser un symbole de la bibliothèque | Le pose où vous voulez |
| Toucher un vérin, puis un distributeur | Les raccorde orifice à orifice |
| Toucher deux fois un composant | Le renomme |
| Tirer depuis une borne | Trace un fil |
| Glisser un composant | Le déplace, les fils suivent |
| Appui long | Sélectionne plusieurs éléments |
| Toucher un élément, puis « Bloc » | Sélectionne tout l'ensemble, pour le déplacer ou le dupliquer |
| Pincer, ou glisser à deux doigts | Zoome et déplace la vue |

## Installer sur une tablette Android

1. Copiez le fichier `schemelec-<version>.apk` sur la tablette, puis ouvrez-le.
2. Android demande d'autoriser l'installation depuis cette source : acceptez, puis touchez **Installer**.

L'application demande Android 7 ou plus récent, avec une vue web à jour (« Android System WebView » ou Chrome 91 et plus, ce qu'Android 12 et les suivants ont d'origine). Elle ne contacte jamais Internet : les projets restent sur la tablette, dans l'application. Les exports vont dans **Téléchargements**. Si la sauvegarde Google de la tablette est active, Android y joint les projets, comme pour toute application.

Exportez le **Fichier projet** pour garder une copie, ou pour passer un schéma d'une tablette à l'autre et entre la version en ligne et l'APK : **Ouvrir un fichier**, sur l'accueil, le reprend.

Google étend au monde entier, courant 2027, la [vérification des développeurs](https://developer.android.com/developer-verification). Quand elle s'appliquera, installer ou mettre à jour cet APK demandera, au choix, un réglage à faire une fois sur la tablette (avec un jour d'attente) ou l'enregistrement de l'application par un [compte gratuit](https://developer.android.com/developer-verification/guides), limité à 50 appareils.

### Construire l'APK

GitHub Actions compile l'APK à chaque modification, puis l'essaie sur trois émulateurs (Android 9, 12 et 16) : exécution **Application Android**, artefact **apk**. En local, avec le SDK Android :

```sh
npm run build
cd android && ./gradlew assembleRelease
```

Android n'accepte une mise à jour que si elle porte **la même clé de signature** que la version installée et un numéro de version plus élevé (`version` dans `package.json`). La clé n'est pas dans le dépôt et ne doit jamais y entrer. Pour que GitHub signe avec elle, ajoutez deux secrets dans **Settings**, **Secrets and variables**, **Actions** :

- `CLE_BASE64` : le fichier de clé, codé par `base64 -w0 schemelec.keystore` ;
- `CLE_MOT_DE_PASSE` : son mot de passe.

Sans ces secrets, l'APK porte une clé provisoire (`-cle-provisoire`) : bon pour un essai, pas pour une mise à jour.

## Installer depuis le navigateur (iPad, Android, ordinateur)

L'application doit d'abord être en ligne :

1. dans GitHub, ouvrez **Settings**, puis **Pages**, et choisissez la source **GitHub Actions** ;
2. fusionnez cette branche dans `main`, ou relancez l'action **Schémélec** depuis `main` ;
3. ouvrez l'adresse affichée par GitHub sur la tablette :
   - **iPad** (Safari) : Partager, puis « Sur l'écran d'accueil » ;
   - **Android** (Chrome) : menu, puis « Installer l'application ».

Les projets restent alors dans le navigateur. Exportez le fichier projet pour en garder une copie.

## Développer

```sh
npm install
npm run dev            # serveur de développement
npm test               # moteur de simulation, liaisons, tracé des fils, sauvegarde
npm run build          # application installable, dans dist/
npm run e2e            # parcours tactiles dans un navigateur (demande Playwright et un build)
npm run build:single   # version en un seul fichier HTML, dans dist-single/
npm run e2e:single     # contrôle de cette version
npm run e2e:android apk # essai des APK du dossier apk/ sur un émulateur ou une tablette branchée
```

| Dossier | Contenu |
| --- | --- |
| `src/symbols` | Dessin et comportement des symboles, ensembles et blocs commande |
| `src/model` | Liaisons, tracé des fils, repères, nomenclature |
| `src/sim` | Simulation du circuit électrique, de l'air et de l'huile |
| `src/editor`, `src/ui` | Folio tactile et interface |
| `src/export` | PDF, images et fichiers |
| `src/templates` | Modèles de départ |
| `android` | Enveloppe Android : affichage, fichiers, impression, touche Retour |

## Limites

Les symboles suivent les usages des normes IEC 60617 et ISO 1219-1, sans être certifiés. La simulation vérifie la logique du schéma ; elle ne calcule ni sections, ni protections, ni chutes de tension, et les vitesses des vérins comme les pressions intermédiaires sont indicatives. Un schéma doit être validé par une personne compétente avant toute réalisation.

## Sources et licences

- Les symboles sont dessinés pour ce projet. La collection [QElectroTech](https://github.com/qelectrotech/qelectrotech-elements) a servi de référence pour vérifier la couverture, sans reprise de fichiers.
- Symboles hydrauliques et pneumatiques vérifiés d'après la planche [Fluid Power (ISO 1219)](https://github.com/jgraph/drawio/blob/v24.7.17/src/main/webapp/stencils/fluid_power.xml) de draw.io, redessinés ici.
- Brochages relevés dans les documents d'[Arduino](https://docs.arduino.cc/hardware/uno-rev3/) et d'[Espressif](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/index.html), dans les bibliothèques de [KiCad](https://gitlab.com/kicad/libraries) et de [Wokwi](https://github.com/wokwi/wokwi-elements), et dans les notices des modules.
- Polices Roboto Condensed (`src/assets/LICENCE-Roboto-Condensed.txt`) et Figtree, sous licence SIL OFL 1.1.
