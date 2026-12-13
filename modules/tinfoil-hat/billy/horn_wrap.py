"""Loft a creased foil crown and break its surface around two rigid horns."""
import argparse
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import ConvexHull

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from prototype import build, preview
from vyper import fit
from vyper.modeldoc_tools.stage_vyper import read_hat


class Reference(fit.Reference):
    def __init__(self, path, parts, material, bind, horn_bounds):
        super().__init__(path)
        nodes = self.doc['nodes']
        skin, = self.doc['skins']
        head, = [j for j in skin['joints'] if nodes[j].get('name') == 'head']
        if not np.allclose(self.world[head][:3, 3], bind, atol=1e-5, rtol=0):
            raise ValueError('Unexpected head bind pose')
        transforms = np.stack([self.world[j] for j in skin['joints']])
        inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        if not np.allclose(transforms @ inverse, np.eye(4), atol=1e-5, rtol=0):
            raise ValueError('Expected world-space bind vertices')
        self.parts = []
        for name in parts:
            node, = [nodes[i] for i in self.world if nodes[i].get('name') == name]
            if node.get('skin') != 0:
                raise ValueError(f'Unexpected skin for {name}')
            self.parts.append(self.doc['meshes'][node['mesh']]['primitives'])
        prim, = [p for p in self.parts[0] if self.doc['materials'][p['material']]['name'] == material]
        attrs = prim['attributes']
        pos = self.accessor(attrs['POSITION']).astype(float)*1000
        weights = self.accessor(attrs['WEIGHTS_0'])
        joints = self.accessor(attrs['JOINTS_0'])
        rigid = (weights * (joints == skin['joints'].index(head))).sum(1)
        # Join UV seams for component selection only. These points are fit
        # guides in millimetres. None of the stock triangles go into the GLB.
        welded, ids = np.unique(pos.round(2), axis=0, return_inverse=True)
        tri = ids[self.accessor(prim['indices']).reshape(-1, 3)]
        graph = coo_matrix((np.ones(tri.size), (tri.ravel(), tri[:, [1, 2, 0]].ravel())),
                           shape=(len(welded), len(welded)))
        labels = connected_components(graph, directed=False)[1][ids]
        bounds = np.full((labels.max()+1, 3), np.inf)
        np.minimum.at(bounds, labels, pos)
        self.horns = []
        for anchor in horn_bounds:
            component, = np.flatnonzero(np.all(np.isclose(bounds, anchor, atol=.2), axis=1))
            mask = labels == component
            points = pos[mask]
            if (not np.allclose(points.min(0), anchor, atol=.2)
                    or not np.allclose(rigid[mask], 1.)):
                raise ValueError('Unexpected horn geometry or skin weights')
            self.horns.append(points)

    def geometry(self):
        for parts in self.parts:
            for prim in parts:
                attrs = prim['attributes']
                data = [self.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
                yield prim['material'], np.hstack(data).astype('f4'), self.accessor(prim['indices']).astype('u4')


def sculpt(horns, profile, peak, slope, width, height_limit, seed, shape, turn_back=None):
    """Dimensions in glTF millimetres, +Y up, +Z forward."""
    rng = np.random.default_rng(seed)
    count = 80
    angle = np.arange(count) * (2*np.pi / count) - np.pi
    lip = width*(.012*np.cos(6*angle) + .013*np.sin(4*angle) + rng.normal(0, .005, count))
    rows = []
    for i, (x, y, z, rx, rz) in enumerate(profile):
        scale = rx / width
        pinch = max(0, 1 - scale*2)
        t = angle + .53*pinch + rng.uniform(-.011, .011, count) * scale
        pleat = .014*np.sin(6*t+4*scale) + .011*np.cos(9*t-3*scale)
        pleat += .024*(abs(np.sin(7*t+3*scale)) - .64)
        pleat += pinch*(.1*np.sin(5*t-2*pinch)+.072*np.cos(3*t+pinch))
        r = 1 + pleat + rng.normal(0, .005 if i < 7 else .009, count)
        dx, dz = rx*r*np.sin(t), rz*r*np.cos(t)
        h = y + slope[0]*dx + slope[1]*dz + lip*scale
        h += rng.normal(0, .003 if i < 9 else .010, count)*rx
        rows.append(shape(np.column_stack((x+dx, h, z+dz)), t, scale))
    points = np.vstack([*rows, peak])
    faces, corners = [], []
    v = 0.
    for i, row in enumerate(rows):
        end = i == len(rows)-1
        distance = np.linalg.norm((points[-1] if end else rows[i+1]) - row, axis=1).mean()
        scale = profile[i][3] / width
        turns = 3 if scale > .65 else 2 if scale > .33 else 1
        next_v = v - distance / (width*(.9 if turns == 1 else 1.85))
        for j in range(count):
            a, b = i*count + j, i*count + (j+1) % count
            u, s = j*turns/count, (j+1)*turns/count
            faces.append((a, b, len(points)-1 if end else b+count))
            corners.append(((u, v), (s, v), (s, next_v)))
            if not end:
                faces.append((a, b+count, a+count))
                corners.append(((u, v), (s, next_v), (u, next_v)))
        v = next_v
    faces, corners = np.array(faces), np.array(corners)

    # Only the straight lower section of each horn pierces the crown. Carve
    # back to just inside it, gathering the cut edge into short lifted flaps.
    skin = points[faces]
    normals = np.zeros_like(points)
    fn = np.cross(skin[:, 1]-skin[:, 0], skin[:, 2]-skin[:, 0])
    for i in range(3):
        np.add.at(normals, faces[:, i], fn)
    normals = build.unit(normals)
    keep = np.ones(len(faces), dtype=bool)
    for horn in horns:
        planes = ConvexHull(horn[horn[:, 1] <= height_limit]).equations
        d = (points @ planes[:, :3].T + planes[:, 3]).max(1)
        inside = d[faces].mean(1) < -.012*width
        if not inside.any():
            raise ValueError('Expected a horn to pierce the foil')
        keep &= ~inside
        fringe = np.exp(-((d/width - .025)/.082)**2)
        # Keep the folded hem intact where the two layers are close together.
        fringe[:8*count] *= .25
        lift = width * fringe * rng.uniform(.008, .067, len(points))
        points += lift[:, None]*normals
    faces, corners = faces[keep], corners[keep]
    if turn_back:
        points, faces, corners = turn_back(points, faces, corners, normals, count)
    return points*.001, faces, corners


def run(hero, reference, design, focus, span):
    parser = argparse.ArgumentParser(description=f'Fit the {hero} foil to the stock bind pose')
    parser.add_argument('reference', type=Path)
    parser.add_argument('--no-preview', action='store_true')
    args = parser.parse_args()
    ref = Reference(args.reference, **reference)
    out = MODULE / '.local' / hero
    out.mkdir(parents=True, exist_ok=True)
    cap = fit.Reference(fit.CAP)
    normal = cap.view(cap.doc['images'][0]['bufferView'])
    name = f'foil_single_{hero}'
    build.write_glb(name, build.buffers(*sculpt(ref.horns, **design)), normal, output=out)
    path = out / f'{name}.glb'
    read_hat(path)
    if not args.no_preview:
        strip = fit.render(ref, np.eye(4), [(0, 2), (36, 10), (-72, 8), (165, 15)],
                           focus, span, (500, 500), foil_data=preview.read(path))
        strip.save(out / 'fit-preview.png')
