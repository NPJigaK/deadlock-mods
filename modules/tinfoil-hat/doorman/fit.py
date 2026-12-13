# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Form one foil sheet over The Doorman's tilted pillbox cap in bind pose."""
import argparse
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from prototype import build, preview
from vyper import fit
from vyper.modeldoc_tools.stage_vyper import read_hat

OUT = MODULE / '.local' / 'doorman'
NAME = 'foil_single_doorman'
PARTS = ('doorman.doorman', 'doorman.head')
# Millimetres in the plane of the gold band. +Z points towards the face.
ORIGIN = np.array([0., 2450., -75.])
TILT = Rotation.from_euler('x', -25, degrees=True).as_matrix()


class Doorman(fit.Reference):
    def __init__(self, source):
        super().__init__(source)
        nodes = self.doc['nodes']
        skin, = self.doc['skins']
        head, = [j for j in skin['joints'] if nodes[j].get('name') == 'head']
        if not np.allclose(self.world[head][:3, 3], (0., 2.346265, -.057851), atol=1e-5, rtol=0):
            raise ValueError('Unexpected Doorman bind pose')
        bind = np.stack([self.world[j] for j in skin['joints']])
        inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        if not np.allclose(bind @ inverse, np.eye(4), atol=1e-5, rtol=0):
            raise ValueError('Expected world-space bind vertices')
        self.parts = []
        for name in PARTS:
            node, = [nodes[i] for i in self.world if nodes[i].get('name') == name]
            if node.get('skin') != 0:
                raise ValueError(f'Unexpected skin for {name}')
            self.parts.extend(self.doc['meshes'][node['mesh']]['primitives'])
        body, = [p for p in self.parts if self.doc['materials'][p['material']]['name'] == 'doorman_body']
        attrs = body['attributes']
        ids = np.unique(self.accessor(body['indices']))
        pos = self.accessor(attrs['POSITION'])[ids]
        top = ids[pos[:, 1] > 2.495]
        weights = self.accessor(attrs['WEIGHTS_0'])[top]
        joints = self.accessor(attrs['JOINTS_0'])[top]
        if (not np.isclose(pos[:, 1].max(), 2.601297, atol=1e-5, rtol=0)
                or not np.allclose((weights * (joints == skin['joints'].index(head))).sum(1), 1.)):
            raise ValueError('Expected the original cap rigidly attached to head')

    def geometry(self):
        for prim in self.parts:
            attrs = prim['attributes']
            data = [self.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
            yield prim['material'], np.hstack(data).astype('f4'), self.accessor(prim['indices']).astype('u4')


def sculpt():
    """Loft from the underfold to a single pinched point. No stock triangles."""
    rng = np.random.default_rng(1867)
    count = 64
    angle = np.arange(count) * (2 * np.pi / count) - np.pi
    rows = []
    # The first turns tuck around the gold band. The side walls flare out
    # slightly, roll over the lip, then draw in across the button and braid.
    # Each row gives lateral and fore-aft radii, height, and fall at the sides.
    profile = [
        (99, 123, 7, 0), (110, 138, 4, 0), (119, 148, 3, 0),
        (123, 151, 6, 0), (124, 151, 13, 0), (122, 150, 17, 0),
        (121, 149, 19, 0), (122, 150, 23, 0), (123, 151, 32, 2),
        (124, 152, 46, 4), (125, 153, 60, 6), (126, 154, 73, 9),
        (128, 155, 86, 12), (128, 155, 96, 14), (126, 153, 102, 14),
        (121, 148, 107, 15), (112, 137, 112, 14), (101, 124, 116, 13),
        (87, 109, 118, 10), (74, 94, 119, 8), (61, 79, 120, 5),
        (49, 62, 122, 3), (38, 46, 125, 1), (30, 35, 129, 0),
    ]
    hem = 1.7*np.sin(4*angle) + 1.3*np.cos(7*angle) + rng.normal(0, .6, count)
    for i, (rx, rz, height, drop) in enumerate(profile):
        q = height / 130
        t = angle + rng.uniform(-.017, .017, count) * min(1., height / 30)
        pleat = 1.6*np.sin(6*t + 2*q) + 1.2*np.cos(11*t - 4*q)
        pleat += 2.6*(abs(np.sin(8*t + 3*q)) - .64)
        r = pleat + rng.normal(0, .52 if i < 8 else 1., count)
        y = height - drop*np.sin(t)**2 + 3*q*np.cos(t)
        y += hem*(1 - q) + min(q, rz/80)*(pleat + rng.normal(0, 1.1, count))
        offset = 6 + max(0, 100-rz)*.35
        rows.append(np.column_stack(((rx+r)*np.sin(t), y, offset+(rz+r)*np.cos(t))))
    # Squeeze the surplus into a twisted, flattened fold, and turn its end
    # back on itself. Bring it forward so it clears the crown in front view.
    pinch = [
        (25, 136, 0, 31), (22, 145, 1, 35), (20, 155, 0, 39),
        (18, 166, -3, 43), (16, 177, -8, 48), (14, 187, -14, 52),
        (12, 196, -19, 55), (9, 204, -21, 58), (6, 211, -19, 61),
        (3, 217, -15, 63),
    ]
    for i, (radius, height, x, z) in enumerate(pinch):
        q = (i+1)/len(pinch)
        t = angle + .55*q
        r = radius*(1 + .1*np.sin(5*t-2*q) + .08*np.cos(3*t+q) + rng.normal(0, .018, count))
        y = height + rng.normal(0, radius*.017, count)
        rows.append(np.column_stack((x+r*np.sin(t), y, z+r*np.cos(t)*(1-.36*q))))

    points = np.vstack([*rows, (-11, 222, 64)])
    faces, corners = [], []
    v = 0.
    for i, row in enumerate(rows):
        end = i == len(rows)-1
        distance = np.linalg.norm((points[-1] if end else rows[i+1]) - row, axis=1).mean()
        turns = 3 if i < 18 else 2 if i < 22 else 1
        next_v = v - distance / (220 if i < 22 else 95)
        for j in range(count):
            a, b = i*count + j, i*count + (j+1) % count
            u, s = j*turns/count, (j+1)*turns/count
            faces.append((a, b, len(points)-1 if end else b+count))
            corners.append(((u, v), (s, v), (s, next_v)))
            if not end:
                faces.append((a, b+count, a+count))
                corners.append(((u, v), (s, next_v), (u, next_v)))
        v = next_v
    return (points @ TILT.T + ORIGIN) * .001, np.array(faces), np.array(corners)


def main(source, render_preview=True):
    ref = Doorman(source)
    OUT.mkdir(parents=True, exist_ok=True)
    cap = fit.Reference(fit.CAP)
    normal = cap.view(cap.doc['images'][0]['bufferView'])
    build.write_glb(NAME, build.buffers(*sculpt()), normal, output=OUT)
    path = OUT / f'{NAME}.glb'
    read_hat(path)
    if render_preview:
        strip = fit.render(ref, np.eye(4), [(0, 2), (35, 8), (90, 0), (165, 24)],
                           (0, 2.464, -.063), .55, (500, 500), foil_data=preview.read(path))
        strip.save(OUT / 'fit-preview.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Stock doorman_v2 GLB in bind pose')
    parser.add_argument('--no-preview', action='store_true')
    args = parser.parse_args()
    main(args.reference, not args.no_preview)
