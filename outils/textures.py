"""PNG (rendus par images.js) -> textures DDS du mod.  Usage : python3 textures.py <dossier de travail>"""
import os
import sys
import numpy as np
from PIL import Image
import dds

D, MOD = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "FS25_HerseRotative6m")


def lire(n):
    return Image.open(os.path.join(D, n)).convert("RGBA")


a = np.array(lire("autocollants.png"))
a[a[..., 3] == 0, :3] = 255
dds.write(os.path.join(MOD, "textures", "autocollants_diffuse.dds"), a)
store = lire("store.png").resize((512, 512), Image.LANCZOS)
dds.write(os.path.join(MOD, "store_herseRotative6m.dds"), np.array(store))
fond = Image.new("RGBA", (512, 512))
y = np.linspace(0, 1, 512)[:, None, None]
fond = Image.fromarray(np.broadcast_to(np.array([205, 220, 200, 255]) * (1 - y) + np.array([92, 120, 70, 255]) * y, (512, 512, 4)).astype(np.uint8).copy())
fond.alpha_composite(store)
fond.save(os.path.join(D, "icone.png"))
dds.write(os.path.join(MOD, "icon_herseRotative6m.dds"), np.array(fond))
