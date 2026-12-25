# Régénérer et contrôler les casse-têtes

```sh
pip install manifold3d trimesh numpy scipy networkx lxml
g++ -O2 -std=c++17 -o steps steps.cpp      # utilisé par verify.py et unique.py
python3 verify.py                          # rejoue les solutions sur les vraies pièces
python3 unique.py                          # recompte les solutions
git clone --depth 1 https://github.com/bambulab/BambuStudio
BBL=BambuStudio/resources/profiles/BBL python3 build.py sortie   # écrit le 3MF et les STL
python3 recheck.py sortie/5_casse-tetes_P1S.3mf
```

Dimensions et jeux : `geo.py`. `burr2.cpp`, `cube.cpp` et `tray2.cpp` sont les programmes qui ont cherché les découpes à solution unique.
