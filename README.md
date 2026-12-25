# Schémélec

Application tablette de schématisation électrique, électronique, pneumatique et hydraulique, avec la programmation des automates et des cartes, pour l'industrie et le tertiaire. Elle s'utilise au doigt, fonctionne hors connexion et enregistre tout sur l'appareil.

## Ce qu'elle fait

- **Bibliothèque de 515 symboles** classés par catégorie, avec l'image de chacun : alimentation, protection, préactionneurs, commande, capteurs, sécurité machine, actionneurs, signalisation, tertiaire, automate et mesure, électronique, hydraulique et pneumatique, implantation.
- **Automate S7-1200** : CPU 1211C, 1212C, 1214C et 1215C, modules d'entrées et de sorties, alimentation, avec leurs bornes réelles.
- **Programmation des automates en Ladder et en GRAFCET**, au doigt, avec les repères du schéma pour variables. La simulation exécute le programme avec le câblage. Export en source SCL et en table de variables pour TIA Portal.
- **Programmation des cartes Arduino et ESP32** en code Arduino, en Ladder ou en GRAFCET : éditeur en couleur, croquis de départ tiré du câblage, une soixantaine de morceaux de code à insérer. La simulation exécute le croquis avec une soixantaine de bibliothèques courantes, montre les écrans et les afficheurs sur le schéma, et ouvre le moniteur série. Export en fichier `.ino`.
- **Sécurité machine** : modules Preventa (XPSUAF, XPSAF, XPSAC, XPSAFL), barrières immatérielles avec émetteur et récepteur, blocs prêts à poser.
- **Électronique** : Arduino UNO R3 et Nano, ESP32-C3 SuperMini, ESP32-S3 (DevKitC et SuperMini), capteurs, écrans, relais, drivers de moteur, variateurs, claviers, LED, potentiomètres, boutons et commutateurs à 2 ou 3 positions. L'ordre des broches d'un module change d'un fabricant à l'autre : fiez-vous à leur nom.
- **Hydraulique et pneumatique** : pompes, compresseurs, traitement de l'air, distributeurs, réglage du débit et de la pression, vérins, moteurs, vide et mesure. Le même repère relie la bobine YV1 à son distributeur, le capteur B1 à son vérin, le moteur M1 à sa pompe.
- **Ensembles de puissance prêts à poser** : 2 sens de marche et étoile-triangle avec disjoncteur magnéto-thermique et verrouillage mécanique, variateur, démarreur progressif avec by-pass, démarrage direct.
- **Blocs commande** correspondants : posés après l'ensemble, ils reprennent ses repères et ajoutent l'alimentation 24 V~ si elle manque.
- **Tout se renomme** : repère, désignation, calibre, référence et numéros de bornes. Renommer une bobine renomme aussi ses contacts.
- **Fils en couleur** : rouge, bleu, noir, vert/jaune, vert, jaune, et marron, gris, orange, violet. Trois phases se tirent d'un seul geste.
- **Symboles personnalisés** : lignes, rectangles, cercles, arcs, textes et bornes, en partant de zéro ou d'un symbole existant.
- **Simulation** : actionnez les boutons, capteurs, disjoncteurs, broches de carte et distributeurs au doigt, et suivez le courant, l'air et l'huile jusqu'au mouvement des vérins.
- **Dossier complet** : plusieurs folios, références croisées, renvois de folio liés, vérification du câblage, nomenclature.
- **Implantation en 3D** tirée du schéma : l'application choisit l'armoire, place les appareils sur leurs rails, pose goulottes et borniers, tire chaque fil et chaque câble, puis contrôle le tout. La vue se tourne au doigt, porte ouverte ou fermée ; un plan coté donne les mêmes coffrets de face, avec les perçages.
- **Coffrets et boîtiers auxiliaires** : un cadre tracé autour d'une partie du schéma en fait un coffret électrique, un pupitre, une boîte à boutons, une boîte de jonction, un coffret pneumatique ou une centrale hydraulique, avec son câble de liaison.
- **Matériel par marque** : plus de 1 200 références de Schneider Electric, Legrand, Festo, Bosch Rexroth et Siemens, proposées d'après le schéma (puissance, tension, nombre de pôles) et modifiables. Toute autre référence se saisit à la main.
- **Export** en PDF, PNG, SVG, nomenclature CSV et fichier projet ; pour l'atelier, plans d'implantation, plan de perçage à l'échelle 1, image 3D, listes des fils, des câbles et des bornes.
- **Application Android** installable par APK, sans aucun accès au réseau.
- **14 modèles** : démarrage direct, inversion de sens, étoile-triangle, S7-1200 en Ladder, S7-1200 en GRAFCET, sécurité machine, automate 24 V, vérin pneumatique, groupe hydraulique, Arduino et relais, carrefour à feux, ESP32 et moteurs, va-et-vient, tableau tertiaire.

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
| Glisser un doigt dans la vue 3D | Tourne autour du coffret |
| Toucher un appareil ou un fil dans la vue 3D | Ouvre sa fiche : référence, longueur, raccordements |

## Du schéma à l'armoire

1. Ouvrez **Vue 3D**. Sans autre réglage, tout le matériel de l'armoire va dans un coffret principal `+AR1`, les boutons et voyants sur sa façade, les moteurs et capteurs sur la machine. L'air comprimé et l'huile ont leur propre coffret.
2. Pour déporter une partie : panneau **Texte**, choisissez le type de coffret, puis tracez son contour sur le folio. Deux cadres de même nom, même sur deux folios, forment un seul coffret.
3. Touchez un appareil pour changer sa marque, sa gamme ou son calibre, ou pour le déplacer entre la façade, le coffret et la machine. Les accessoires suivent : deux contacteurs reliés par un verrouillage mécanique sont pris de même taille et accolés, et la référence du verrouillage s'ajoute au matériel.
4. Vos borniers sont respectés : une borne dessinée garde son repère, son rang et le numéro de fil de chaque côté. Ailleurs, l'application ajoute une borne par conducteur qui sort du coffret. Dans un bâtiment, phase, neutre et terre d'un circuit restent dans le même câble.
5. Touchez **Normes** : chaque remarque montre les appareils concernés, et les couleurs de fils se corrigent d'un geste. Une alimentation ou une bobine oubliée sur le schéma y est signalée.
6. **Exporter** joint l'implantation au dossier PDF : vue d'ensemble, élévation, une page cotée par coffret, perçages des façades, carnet de câbles et borniers.

## Du programme à la machine

- **S7-1200** : exportez la table de variables et la source SCL. Dans TIA Portal, importez la table, ajoutez la source dans « Fichiers sources externes », puis « Générer des blocs à partir de la source ». Le S7-1200 n'a pas de langage GRAPH : un GRAFCET y devient du SCL. L'application ne charge pas l'automate elle-même.
- **Arduino et ESP32** : exportez le croquis, ouvrez-le dans l'IDE Arduino, installez les bibliothèques citées en haut du fichier, puis téléversez.
- Les adresses des modules d'extension, l'ordre des broches des petits modules et les adresses I2C varient : contrôlez-les sur votre matériel.
- Dans la version en ligne sur claude.ai, qui n'enregistre que certains types de fichiers, un programme arrive dans une archive ZIP : ouvrez-la sur l'ordinateur pour y prendre le `.ino`, le `.scl` ou le `.xml`.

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
| `src/plan` | Implantation : catalogue par marque, coffrets, passage des fils, contrôles, vue 3D et plans cotés |
| `src/plc`, `src/program` | Ladder et GRAFCET : exécution, contrôle, exports ; éditeurs tactiles |
| `src/ino` | Croquis Arduino : compilateur, exécution, bibliothèques, morceaux de code |
| `src/editor`, `src/ui` | Folio tactile et interface |
| `src/export` | PDF, images et fichiers |
| `src/templates` | Modèles de départ |
| `android` | Enveloppe Android : affichage, fichiers, impression, touche Retour |

## Limites

Les symboles suivent les usages des normes IEC 60617 et ISO 1219-1, sans être certifiés. La simulation vérifie la logique du schéma ; elle ne calcule ni les protections, ni les chutes de tension, et les vitesses des vérins, les pressions intermédiaires et les valeurs des capteurs sont indicatives. Elle ne valide pas une fonction de sécurité. Les croquis s'exécutent sans le Wi-Fi, la carte SD ni les bibliothèques que l'application ne connaît pas : elle le signale, et l'export reste possible. L'export SCL suit des sources exportées de TIA Portal ; compilez-le et essayez-le avant toute mise en service. Un schéma et son programme doivent être validés par une personne compétente avant toute réalisation.

L'implantation applique les usages de câblage des NF EN 60204-1, NF EN IEC 61439-1 et NF C 15-100 : séparation puissance et commande, couleurs, hauteurs de pose, sections minimales, remplissage des goulottes, échauffement. Ses contrôles sont indicatifs : ils ne remplacent ni le texte des normes, ni la vérification par calcul ou par essai de l'ensemble. Le catalogue couvre les gammes courantes des cinq marques, pas leurs catalogues entiers. Une référence peut avoir changé, et une mention « à vérifier » signale un code formé d'après la gamme : contrôlez chaque référence avant de commander. Les cotes marquées indicatives se confirment avec la notice, surtout avant de percer. Les longueurs de fil sont mesurées dans le coffret dessiné ; celles des câbles extérieurs se relèvent sur place.

## Sources et licences

- Les symboles sont dessinés pour ce projet. La collection [QElectroTech](https://github.com/qelectrotech/qelectrotech-elements) a servi de référence pour vérifier la couverture, sans reprise de fichiers.
- Symboles hydrauliques et pneumatiques vérifiés d'après la planche [Fluid Power (ISO 1219)](https://github.com/jgraph/drawio/blob/v24.7.17/src/main/webapp/stencils/fluid_power.xml) de draw.io, redessinés ici.
- Brochages relevés dans les documents d'[Arduino](https://docs.arduino.cc/hardware/uno-rev3/) et d'[Espressif](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/index.html), dans les bibliothèques de [KiCad](https://gitlab.com/kicad/libraries) et de [Wokwi](https://github.com/wokwi/wokwi-elements), et dans les notices des modules.
- Bornes et câblage du S7-1200 et des modules Preventa relevés dans les notices de [Siemens](https://docs.tia.siemens.cloud/r/simatic_s7_1200_manual_collection_frfr_20/technical-specifications/cpu-1214c/cpu-1214c-wiring-diagrams) et de [Schneider Electric](https://www.se.com/). S7-1200, TIA Portal, Preventa et Arduino sont des marques de leurs propriétaires, sans lien avec ce projet.
- Cotes et références du matériel relevées dans les catalogues et fiches techniques de Schneider Electric, [Legrand](https://assets.legrand.com/editorial/legrandfr/outils/documentations-et-guides/legrand-protection-mpx3-ctx3-rtx3.pdf), Festo, [Bosch Rexroth](https://www.boschrexroth.com/media/cab934cd-e159-4d7a-8f30-e7a562b20c13) et [Siemens](https://cache.industry.siemens.com/dl/files/145/39710145/att_5787/v1/s71200_easy_book_en-US_en-US.pdf), en partie par la documentation de [RS](https://docs.rs-online.com/). Les appareils de la vue 3D sont dessinés ici, d'après ces cotes. Ces marques appartiennent à leurs propriétaires, sans lien avec ce projet.
- Bibliothèques Arduino réécrites pour la simulation d'après leur documentation et leur interface. La police de caractères des écrans vient d'[Adafruit GFX](https://github.com/adafruit/Adafruit-GFX-Library), sous licence BSD (`src/assets/LICENCE-Adafruit-GFX.txt`).
- Polices Roboto Condensed (`src/assets/LICENCE-Roboto-Condensed.txt`) et Figtree, sous licence SIL OFL 1.1.
