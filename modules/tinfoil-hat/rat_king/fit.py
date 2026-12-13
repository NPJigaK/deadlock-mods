# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Crimp a foil cap around Rat King's five crown points in bind pose."""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from billy import horn_wrap
from prototype import build, preview
from vyper import fit
from vyper.modeldoc_tools.stage_vyper import read_hat

OUT = MODULE / '.local' / 'rat-king'
NAME = 'foil_single_rat_king'


class RatKing(fit.Reference):
    def __init__(self, source):
        super().__init__(source)
        nodes = self.doc['nodes']
        body, = [n for n in nodes if n.get('name') == 'ratking.ratking_model']
        self.parts = self.doc['meshes'][body['mesh']]['primitives']
        skin = self.doc['skins'][body['skin']]
        head, = [j for j in skin['joints'] if nodes[j].get('name') == 'head']
        if not np.allclose(self.world[head][:3, 3], (0, 2.174227, 1.281316), atol=1e-5, rtol=0):
            raise ValueError('Unexpected head bind pose')
        bind = np.stack([self.world[j] for j in skin['joints']])
        inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        if not np.allclose(bind @ inverse, np.eye(4), atol=1e-5, rtol=0):
            raise ValueError('Expected world-space bind vertices')
        # The visible crown is attached to head, despite the separate crown_0 bone.
        part = self.parts[2]
        attrs = part['attributes']
        tri = self.accessor(part['indices']).reshape(-1, 3)
        ids = np.unique(tri)
        pos = self.accessor(attrs['POSITION'])[ids]
        crown = ids[(pos[:, 1] > 2.32) & (pos[:, 2] > 1.)]
        weight = self.accessor(attrs['WEIGHTS_0'])[crown]
        joints = self.accessor(attrs['JOINTS_0'])[crown]
        if (not np.isclose(pos[:, 1].max(), 3.00275, atol=1e-5, rtol=0)
                or not np.allclose((weight * (joints == skin['joints'].index(head))).sum(1), 1.)):
            raise ValueError('Expected all five crown points rigidly weighted to head')
        # Above the last wire binding, welding UV seams separates five spires.
        # Only their hulls guide the openings. No stock faces enter the cap.
        points = self.accessor(attrs['POSITION'])[tri].astype(float)*1000
        tips = points[(points[:, :, 2] > 1000).all(1) & (points[:, :, 1] > 2528).any(1)]
        verts, ix = np.unique(tips.reshape(-1, 3).round(2), axis=0, return_inverse=True)
        edges = ix.ravel(), np.roll(ix.reshape(-1, 3), 1, axis=1).ravel()
        graph = coo_matrix((np.ones(ix.size), edges), shape=(len(verts),)*2)
        count, labels = connected_components(graph, directed=False)
        self.spires = [verts[labels == i] for i in range(count)]
        if count != 5 or min(p[:, 1].max() for p in self.spires) < 2850:
            raise ValueError('Unexpected Rat King spires')
        # The roster export omits textures. Show the body only, excluding the
        # banner and detached props that overlap the crown in the bind pose.
        self.doc['materials'] = [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}]

    def image(self, texture):
        return Image.new('RGBA', (1, 1), (112, 151, 182, 255))

    def geometry(self):
        for part in self.parts:
            attrs = part['attributes']
            data = [self.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
            yield 0, np.hstack(data).astype('f4'), self.accessor(part['indices']).astype('u4')


# Bind millimetres, +Y up, +Z forward. Tuck under the last twist of wire,
# roll a cuff, then gather the point through the gap on the front right.
# x, height, z, lateral radius, fore-aft radius.
PROFILE = [
    (-1, 2474, 1306, 66, 76), (-1, 2461, 1306, 79, 90),
    (-1, 2456, 1306, 90, 101), (-1, 2458, 1306, 99, 108),
    (-1, 2465, 1306, 103, 111), (-1, 2479, 1306, 105, 113),
    (-1, 2486, 1306, 103, 111), (-1, 2490, 1306, 100, 108),
    (-1, 2495, 1306, 103, 111), (-1, 2505, 1306, 105, 112),
    (-1, 2517, 1306, 108, 114), (-1, 2530, 1306, 110, 115),
    (-1, 2542, 1306, 111, 114), (-1, 2554, 1306, 110, 113),
    (-1, 2565, 1306, 107, 111), (-1, 2574, 1306, 102, 106),
    (0, 2582, 1307, 95, 99), (2, 2589, 1309, 88, 91),
    (5, 2595, 1312, 81, 83), (9, 2601, 1316, 73, 75),
    (14, 2606, 1321, 65, 67), (19, 2611, 1326, 57, 59),
    (24, 2616, 1331, 49, 51), (29, 2621, 1336, 42, 44),
    (34, 2628, 1341, 35, 37), (38, 2637, 1345, 29, 31),
    (41, 2648, 1348, 27, 28), (43, 2660, 1351, 25, 26),
    (45, 2673, 1353, 24, 24), (49, 2686, 1355, 23, 23),
    (55, 2699, 1358, 22, 21), (63, 2711, 1363, 21, 19),
    (71, 2721, 1370, 20, 17), (78, 2730, 1377, 18, 15),
    (81, 2740, 1381, 15, 13), (81, 2752, 1382, 12, 10),
    (77, 2764, 1381, 8, 6), (70, 2774, 1379, 4, 3),
]


def shape(row, angle, scale):
    # Compress the sheet into scallops between the four flared points.
    fold = np.abs(np.sin(4*angle + (row[:, 1]-2460)*.012))
    r = 1 + scale**2 * (.065*np.cos(4*angle + .29) + .066*(fold-.64))
    row[:, 0] = -1 + (row[:, 0]+1)*r
    row[:, 2] = 1306 + (row[:, 2]-1306)*r
    row[:, 1] += 5 * scale**2 * np.cos(4 * angle - .25)
    return row


def crimp(points, faces, corners, normals, count):
    # Follow the boundary of each opening except the hem. Draw torn tabs up
    # along each spike, then turn them outwards into a narrow rolled edge.
    edges = np.concatenate([faces[:, [i, (i+1) % 3]] for i in range(3)])
    _, first, uses = np.unique(np.sort(edges, axis=1), axis=0, return_index=True, return_counts=True)
    border = edges[first[uses == 1]]
    cuts = border[border.min(1) >= count]
    links = dict(cuts)
    if len(links) != len(cuts):
        raise ValueError('Two spire cuts met')
    extra, tex = [], []
    for _ in range(5):
        if not links:
            raise ValueError('Expected five cutouts')
        loop = [next(iter(links))]
        while loop[-1] in links:
            loop.append(links.pop(loop[-1]))
        if loop.pop() != loop[0]:
            raise ValueError('Broken cut at the edge of a spire')
        ids = np.array(loop)
        q = points[ids]
        for _ in range(3):
            q = .5*q + .25*(np.roll(q, 1, 0) + np.roll(q, -1, 0))
        points[ids] = q
        axis = build.unit(q.mean(0) - [-4, 2310, 1304])
        lift = build.unit(axis + .3*normals[ids])
        along = q-q.mean(0)
        outward = build.unit(along - (along @ axis)[:, None]*axis)
        t = np.arange(len(q))*2*np.pi/len(q)
        pleats = .62 + .58*(.5 + .5*np.cos(5*t))**2
        for i, (rise, curl) in enumerate(((10, 2), (21, 8), (24, 16))):
            nxt = np.arange(len(q)) + len(points)
            points = np.vstack((points, q + pleats[:, None]*(rise*lift + curl*outward)))
            for a in range(len(q)):
                b = (a+1) % len(q)
                u, s = a/len(q), (a+1)/len(q)
                v, w = .06*i, .06*(i+1)
                extra.extend(((ids[b], ids[a], nxt[a]), (ids[b], nxt[a], nxt[b])))
                tex.extend((((s, v), (u, v), (u, w)), ((s, v), (u, w), (s, w))))
            ids = nxt
    if links:
        raise ValueError('Unexpected extra opening')
    faces = np.vstack((faces, extra))
    # Relax only the sharp corners left where a cut ran through a diagonal.
    for _ in range(12):
        a, b, c = points[faces].transpose(1, 0, 2)
        fn = np.cross(b-a, c-a)
        vn = np.zeros_like(points)
        for i in range(3):
            np.add.at(vn, faces[:, i], fn)
        bad = (build.unit(vn)[faces].mean(1)*build.unit(fn)).sum(1) < .13
        if not bad.any():
            return points, faces, np.vstack((corners, tex))
        for j in np.unique(faces[bad]):
            ring = np.unique(faces[(faces == j).any(1)])
            points[j] += .45*(points[ring].mean(0)-points[j])
    raise ValueError('A folded edge reversed a surface normal')


def sculpt(spires):
    return horn_wrap.sculpt(spires, PROFILE, (62, 2782, 1377), (.02, .05),
                            111, 3010, 273, shape, crimp)


def main(source, render_preview=True):
    ref = RatKing(source)
    OUT.mkdir(parents=True, exist_ok=True)
    cap = fit.Reference(fit.CAP)
    normal = cap.view(cap.doc['images'][0]['bufferView'])
    build.write_glb(NAME, build.buffers(*sculpt(ref.spires)), normal, output=OUT)
    path = OUT / f'{NAME}.glb'
    read_hat(path)
    if render_preview:
        strip = fit.render(ref, np.eye(4), [(0, 2), (36, 10), (90, 0), (160, 24)],
                           (0, 2.48, 1.31), 1.17, (500, 500), foil_data=preview.read(path))
        strip.save(OUT / 'fit-preview.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Stock hero_ratking GLB in bind pose')
    parser.add_argument('--no-preview', action='store_true')
    args = parser.parse_args()
    main(args.reference, not args.no_preview)
