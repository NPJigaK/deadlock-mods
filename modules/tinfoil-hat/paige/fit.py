# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Fit Paige's foil between her swept forelocks and animated ponytail."""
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

OUT = MODULE / '.local' / 'paige'
NAME = 'foil_single_paige'


class Paige(fit.Reference):
    def __init__(self, source):
        super().__init__(source)
        nodes = self.doc['nodes']
        skin, = self.doc['skins']
        head, = [j for j in skin['joints'] if nodes[j].get('name') == 'head']
        if not np.allclose(self.world[head][:3, 3], (0., 1.875542, -.002984), atol=1e-5, rtol=0):
            raise ValueError('Unexpected Paige head bind pose')
        bind = np.stack([self.world[j] for j in skin['joints']])
        inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        if not np.allclose(bind @ inverse, np.eye(4), atol=1e-5, rtol=0):
            raise ValueError('Expected world-space bind vertices')
        node, = [nodes[i] for i in self.world if nodes[i].get('name') == 'bookworm.head']
        if node.get('skin') != 0:
            raise ValueError('Unexpected Paige head skin')
        self.parts = self.doc['meshes'][node['mesh']]['primitives']
        hair = self.parts[2]
        ids = np.unique(self.accessor(hair['indices']))
        attrs = hair['attributes']
        pos = self.accessor(attrs['POSITION'])[ids]
        weights = self.accessor(attrs['WEIGHTS_0'])[ids]
        joints = self.accessor(attrs['JOINTS_0'])[ids]
        fixed = (weights * (joints == skin['joints'].index(head))).sum(1) > .999
        self.tie_front = pos[~fixed, 2].max()
        if not np.allclose([pos[fixed, 1].max(), pos[~fixed, 1].max(), self.tie_front],
                           [2.163806, 2.215009, -.105846], atol=1e-5, rtol=0):
            raise ValueError('Unexpected forelock or ponytail bounds')

        # The roster geometry export omits all materials. Supply flat preview
        # colours in that case, or show the original adapted textures if present.
        self.flat = 'materials' not in self.doc
        if self.flat:
            self.doc['materials'] = [dict(pbrMetallicRoughness=dict(baseColorTexture=dict(index=i)))
                                     for i in range(len(self.parts))]

    def image(self, texture):
        if self.flat:
            return Image.new('RGBA', (1, 1), ['#883f36', '#765659', '#c27747',
                                             '#f1b99c', '#eadfca', '#eee7d9'][texture])
        return super().image(texture)

    def geometry(self):
        for i, prim in enumerate(self.parts):
            if i == 1:  # The preview shader would draw the transparent lenses as solid discs.
                continue
            attrs = prim['attributes']
            data = [self.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
            yield prim.get('material', i), np.hstack(data).astype('f4'), self.accessor(prim['indices']).astype('u4')


# Centre and radii in glTF millimetres (+Y up, +Z forward). The narrow
# folded edge sits in the parting. The upper sheet billows forward over
# the curls, leaving room behind for the two swinging hair bones.
PROFILE = [
    (0, 2110, -36, 94, 38), (0, 2105, -36, 102, 42),
    (0, 2104, -36, 108, 46), (0, 2107, -36, 111, 48),
    (0, 2112, -36, 112, 49), (0, 2119, -36, 112, 49),
    (0, 2124, -36, 110, 48), (0, 2126, -36, 106, 46),
    (0, 2130, -36, 107, 46), (0, 2138, -35, 108, 48),
    (0, 2147, -34, 108, 50), (0, 2156, -33, 106, 51),
    (0, 2164, -31, 103, 53), (0, 2172, -28, 99, 55),
    (-1, 2180, -24, 94, 58), (-2, 2188, -20, 88, 60),
    (-3, 2196, -16, 80, 60), (-4, 2204, -12, 70, 57),
    (-5, 2211, -9, 60, 51), (-6, 2218, -7, 48, 44),
    (-7, 2224, -5, 36, 34), (-8, 2230, -3, 27, 26),
    (-10, 2237, -1, 21, 21), (-15, 2245, 3, 18, 18),
    (-22, 2253, 8, 16, 15), (-32, 2261, 15, 14, 13),
    (-42, 2269, 19, 12, 11), (-43, 2277, 17, 9, 8),
    (-36, 2285, 10, 6, 5), (-27, 2291, 5, 3, 3),
]


def saddle(row, angle, scale):
    # Hem heights around the parting at 15 degree intervals, from the back.
    # The right-hand wave rises higher and farther back than the left.
    hem = [2098, 2093, 2083, 2070, 2063, 2059, 2058, 2062, 2080, 2095, 2111, 2110,
           2095, 2118, 2125, 2124, 2089, 2059, 2054, 2055, 2061, 2072, 2091, 2098]
    rise = np.interp(angle, np.linspace(-np.pi, np.pi, len(hem), endpoint=False), hem, period=2*np.pi)
    q = np.clip((2210-row[:, 1])/80, 0, 1)
    row[:, 1] += (rise - 2104)*q
    row[:, 2] += q*(9*np.sin(angle)*np.maximum(0, np.cos(angle)) + 14*np.exp(-((angle-.025)/.175)**2))
    # Pull the rear wall forward to clear the swinging tie during slides.
    row[:, 2] += 8*scale*np.minimum(0, np.cos(angle))**2
    # Unevenly spaced crease lines run into the twisted point.
    gathers = np.clip((row[:, 1] - 2126)/48, 0, 1) * min(1., scale*2.5)
    facets = np.abs(np.sin(5*angle + 1.8*scale + .4*np.sin(3*angle))) - .64
    row[:, 0] += 10*gathers*facets*np.sin(angle)
    row[:, 1] += 7*gathers*facets
    row[:, 2] += 7*gathers*facets*np.cos(angle)
    return row


def main(source, render_preview=True):
    ref = Paige(source)
    points, faces, uv = sculpt([], PROFILE, (-24, 2299, 6), (0, 0), 112, None, 346, saddle)
    if points[:, 2].min() < ref.tie_front + .024:
        raise ValueError('Expected clearance in front of the tied hair')
    cap = fit.Reference(fit.CAP)
    normal = cap.view(cap.doc['images'][0]['bufferView'])
    OUT.mkdir(parents=True, exist_ok=True)
    build.write_glb(NAME, build.buffers(points, faces, uv), normal, output=OUT)
    path = OUT / f'{NAME}.glb'
    read_hat(path)
    if render_preview:
        strip = fit.render(ref, np.eye(4), [(0, 3), (38, 12), (90, 2), (-128, 32)],
                           (0, 2.058, -.102), .64, (520, 500), foil_data=preview.read(path))
        strip.save(OUT / 'fit-preview.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Stock bookworm GLB in bind pose')
    parser.add_argument('--no-preview', action='store_true')
    args = parser.parse_args()
    main(args.reference, not args.no_preview)
