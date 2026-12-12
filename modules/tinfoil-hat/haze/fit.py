# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Sweep Haze's foil back along the hair, leaving its trailing curls free."""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from billy.horn_wrap import sculpt
from prototype import build, preview
from vyper import fit
from vyper.modeldoc_tools.stage_vyper import read_hat


OUT = MODULE / '.local' / 'haze'
NAME = 'foil_single_haze'


class Haze(fit.Reference):
    def __init__(self, source):
        super().__init__(source)
        nodes = self.doc['nodes']
        skin, = self.doc['skins']
        head, = [j for j in skin['joints'] if nodes[j].get('name') == 'head']
        if not np.allclose(self.world[head][:3, 3], (0., 2.083252, -.011401), atol=1e-5, rtol=0):
            raise ValueError('Unexpected Haze head bind pose')
        inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        if not np.allclose(self.world[head] @ inverse[skin['joints'].index(head)], np.eye(4), atol=1e-5):
            raise ValueError('Expected world-space bind vertices')
        node, = [n for n in nodes if n.get('name') == 'haze.body']
        if node.get('skin') != 0:
            raise ValueError('Unexpected Haze body skin')
        _, face, _, smoke = self.doc['meshes'][node['mesh']]['primitives']
        self.parts = face, smoke
        for prim, height in zip(self.parts, (2.398922, 2.413034)):
            attrs = prim['attributes']
            ids = np.unique(self.accessor(prim['indices']))
            y = self.accessor(attrs['POSITION'])[ids, 1]
            top = ids[y > 2.21]
            weights = self.accessor(attrs['WEIGHTS_0'])[top]
            joints = self.accessor(attrs['JOINTS_0'])[top]
            if (not np.isclose(y.max(), height, atol=1e-5, rtol=0)
                    or not np.allclose((weights * (joints == skin['joints'].index(head))).sum(1), 1.)):
                raise ValueError('Expected the original head and smoke weighted to head')

    def geometry(self):
        # The roster export omits textures. Use contrasting solids to inspect
        # even the normally translucent parts of the smoke against the foil.
        if 'materials' not in self.doc:
            self.doc['materials'] = [dict(pbrMetallicRoughness=dict(baseColorTexture=dict(index=i)))
                                     for i in range(2)]
        for i, prim in enumerate(self.parts):
            attrs = prim['attributes']
            data = [self.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
            yield prim.get('material', i), np.hstack(data).astype('f4'), self.accessor(prim['indices']).astype('u4')

    def image(self, texture):
        if 'textures' in self.doc:
            return super().image(texture)
        return Image.new('RGBA', (4, 4), ('#6491ab', '#344d70')[texture])


# Bind-space millimetres, +Z forward. Turn the sheet under the hairline,
# roll the hem out, then narrow the long crown into a folded smoke curl.
# Each ring is (centre x, y, z, lateral radius, fore-aft radius).
PROFILE = [
    (0, 2305, -16, 89, 110), (0, 2316, -16, 101, 125),
    (0, 2323, -16, 110, 135), (0, 2326, -16, 116, 140),
    (0, 2332, -16, 118, 142), (0, 2343, -16, 118, 142),
    (0, 2349, -16, 115, 139), (0, 2351, -16, 111, 135),
    (0, 2358, -17, 111, 135), (0, 2370, -19, 109, 133),
    (0, 2382, -21, 106, 129), (0, 2394, -24, 102, 123),
    (0, 2406, -27, 96, 116), (1, 2417, -30, 89, 107),
    (2, 2428, -33, 81, 97), (3, 2438, -36, 71, 85),
    (4, 2447, -40, 60, 72), (5, 2453, -43, 49, 59),
    (6, 2459, -46, 39, 47), (7, 2466, -49, 31, 37),
    (9, 2475, -49, 29, 30), (14, 2485, -54, 25, 25),
    (16, 2496, -62, 23, 20), (12, 2507, -71, 20, 18),
    (2, 2518, -81, 17, 15), (-9, 2528, -90, 14, 11),
    (-19, 2537, -96, 11, 8), (-23, 2545, -99, 8, 6),
    (-21, 2552, -98, 5, 4), (-17, 2557, -96, 3, 2),
]


def sweep(row, angle, _scale):
    # The smoke rises steeply from the temples to a rounded ridge behind
    # the head. Keep the back of the hem above it while the front hugs the brow.
    c = np.cos(angle)
    height = row[:, 1].mean()
    ramp = np.clip((2480 - height) / 125, 0, 1)
    row[:, 1] += ramp * (34*c*c - 56*c + 4*np.sin(2*angle))
    # Gather the front of the crown into diagonal creases above the rolled hem.
    depth = np.interp(height, (2330, 2375, 2430, 2460, 2490), (0, 1, .9, .5, 0))
    fold = abs(np.sin(4*angle + .02*(height-2370) + .2))
    row[:, 2] += 14*depth*np.maximum(0, c)*(.55-fold)
    row[:, 1] += 7*depth*np.maximum(0, c)*(.5-fold)
    return row


def main(source, render_preview=True):
    ref = Haze(source)
    OUT.mkdir(parents=True, exist_ok=True)
    cap = fit.Reference(fit.CAP)
    normal = cap.view(cap.doc['images'][0]['bufferView'])
    mesh = sculpt((), PROFILE, (-11, 2561, -91), slope=(0, 0), width=118,
                  height_limit=0, seed=3713, shape=sweep)
    build.write_glb(NAME, build.buffers(*mesh), normal, output=OUT)
    path = OUT / f'{NAME}.glb'
    read_hat(path)
    if render_preview:
        strip = fit.render(ref, np.eye(4), [(0, 2), (35, 8), (90, 0), (-150, 16)],
                           (0, 2.293, -.081), .65, (500, 500), foil_data=preview.read(path))
        strip.save(OUT / 'fit-preview.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Stock Haze GLB in bind pose')
    parser.add_argument('--no-preview', action='store_true')
    args = parser.parse_args()
    main(args.reference, not args.no_preview)
