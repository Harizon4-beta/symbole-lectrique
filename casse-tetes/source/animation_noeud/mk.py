import re
s=open('scene.js').read(); d=open('data.json').read()
open('film_b.html','w').write(open('film.html').read().replace('__SCENE__',s).replace('__DATA__',d))
p=open('page.html').read().replace('__SCENE__',s).replace('__DATA__',d); import os; os.makedirs('site',exist_ok=True); open('site/index.html','w').write(p); print(len(p))
