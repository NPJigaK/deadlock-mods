# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Billy's torn foil with a tall folded peak between the two horns."""
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from billy.horn_wrap import build, run

REFERENCE = dict(parts=('punkgoat.punkgoat_model',), material='punkgoat_horns',
                 bind=(0, 2.432855, .064104),
                 horn_bounds=((-272.5, 2555.7, -147), (14.1, 2555.7, -147)))

# (centre x, y, z, lateral radius, fore-aft radius) in millimetres.
PROFILE = [
    (0, 2570, 153, 153, 173), (0, 2555, 153, 158, 179),
    (0, 2550, 153, 167, 186), (0, 2553, 153, 174, 192),
    (0, 2563, 153, 176, 194), (0, 2575, 153, 176, 194),
    (0, 2583, 153, 174, 192), (0, 2587, 153, 170, 188),
    (0, 2595, 154, 171, 187), (0, 2606, 156, 170, 186),
    (0, 2618, 158, 168, 184), (0, 2630, 160, 165, 182),
    (0, 2642, 162, 161, 179), (0, 2654, 164, 157, 175),
    (0, 2666, 166, 153, 170), (0, 2678, 168, 148, 164),
    (0, 2690, 170, 142, 158), (0, 2702, 172, 136, 151),
    (0, 2714, 174, 129, 143), (0, 2726, 176, 122, 135),
    (0, 2738, 178, 114, 127), (0, 2750, 180, 105, 118),
    (0, 2762, 182, 95, 108), (0, 2774, 185, 84, 98),
    (0, 2786, 187, 72, 88), (0, 2798, 190, 59, 79),
    (0, 2810, 194, 48, 70), (0, 2822, 198, 41, 60),
    (1, 2834, 202, 35, 48), (4, 2848, 204, 31, 36),
    (9, 2863, 207, 27, 28), (16, 2879, 208, 23, 22),
    (22, 2895, 207, 19, 17), (25, 2909, 204, 15, 12),
    (23, 2922, 200, 10, 8), (17, 2933, 195, 5, 4),
]


def shape(row, angle, scale):
    # Dip over the mane and arch up beside the ear tags.
    row[:, 2] -= 57*scale**3*np.maximum(0, -np.cos(angle))**2
    row[:, 1] += 25*scale**3*np.sin(angle)**6
    return row


def turn_back(points, faces, corners, normals, count):
    # The cutouts are closed loops above the hem. Extend each loop first
    # along the horn, then back across the foil in torn, uneven petals.
    edges = np.concatenate([faces[:, [i, (i+1) % 3]] for i in range(3)])
    _, idx, uses = np.unique(np.sort(edges, axis=1), axis=0, return_index=True, return_counts=True)
    boundary = edges[idx[uses == 1]]
    boundary = boundary[boundary.min(1) >= count]
    extra, tex = [], []
    for side in (-1, 1):
        rim = boundary[points[boundary[:, 0], 0]*side > 0]
        links = dict(rim)
        loop = [rim[0, 0]]
        while links and loop[-1] in links:
            loop.append(links.pop(loop[-1]))
        if links or loop.pop() != loop[0]:
            raise ValueError('Expected one continuous cutout per horn')
        ids = np.array(loop)
        q = points[ids]
        for _ in range(3):
            q = .5*q + .25*(np.roll(q, 1, 0) + np.roll(q, -1, 0))
        points[ids] = q
        axis = build.unit(q.mean(0) - [side*75, 2560, 180])
        away = q-q.mean(0)
        away = build.unit(away - (away @ axis)[:, None]*axis)
        t = np.arange(len(q))*(2*np.pi/len(q))
        torn = (.5 + .5*np.cos(7*t+.8*side))**2
        rise = build.unit(.25*normals[ids] + .75*axis)
        for i, (h, spread) in enumerate(((10, 1), (16, 8), (18, 18))):
            nxt = np.arange(len(q)) + len(points)
            lift = h*(.6 + .65*torn)
            curl = spread*(.55 + .86*torn)
            points = np.vstack((points, q + lift[:, None]*rise + curl[:, None]*away))
            for a in range(len(q)):
                b = (a+1) % len(q)
                u, s = t[a]/np.pi, t[b]/np.pi
                s -= 2*round((s-u)/2)
                v, w = .07*i, .07*(i+1)
                extra.extend(((ids[b], ids[a], nxt[a]), (ids[b], nxt[a], nxt[b])))
                tex.extend((((s, v), (u, v), (u, w)), ((s, v), (u, w), (s, w))))
            ids = nxt
    faces = np.vstack((faces, extra))
    # Relax tight bends at the roots of the flaps where the rough cut
    # changes direction sharply. Keep the rest of the sheet untouched.
    for _ in range(12):
        a, b, c = points[faces].transpose(1, 0, 2)
        fn = np.cross(b-a, c-a)
        vn = np.zeros_like(points)
        for i in range(3):
            np.add.at(vn, faces[:, i], fn)
        bad = (build.unit(vn)[faces].mean(1)*build.unit(fn)).sum(1) < .13
        if not bad.any():
            break
        ids = np.unique(faces[bad])
        for j in ids:
            ring = np.unique(faces[(faces == j).any(1)])
            points[j] += .45*(points[ring].mean(0)-points[j])
    else:
        raise ValueError('A folded edge reversed a surface normal')
    return points, faces, np.vstack((corners, tex))


DESIGN = dict(profile=PROFILE, peak=(10, 2941, 191), slope=(.028, .08),
              width=176, height_limit=2790, seed=986, shape=shape, turn_back=turn_back)

if __name__ == '__main__':
    run('billy', REFERENCE, DESIGN, (0, 2.635, .126), 1.)
