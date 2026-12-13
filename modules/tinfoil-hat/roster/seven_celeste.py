# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Sculpt Seven's three-tip crown and fit a miniature cap to Celeste's horn."""

import argparse
from pathlib import Path
import sys

import numpy as np
from scipy.spatial import Delaunay
from scipy.spatial.transform import Rotation

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from prototype.build import buffers, polar, write_glb
from sculpted_caps import cap_path
from vyper.fit import Reference


def foil_normal(reference):
    normal = reference.doc["images"][0]
    return bytes(reference.view(normal["bufferView"]))


def seven_crown():
    # The headgear plate slopes down towards the face. Its three connectors
    # sit in a triangle, with the tall one behind the two shorter ones.
    rng = np.random.default_rng(808)
    positions, faces, corners = [], [], []

    def ring(center, radius, angles, height, wrinkle=.003):
        ripples = rng.uniform(-wrinkle, wrinkle, len(angles))
        horizontal = center + polar(angles) * (radius + ripples)[:, None]
        vertical = height(horizontal) + rng.uniform(-wrinkle, wrinkle, len(angles))
        indices = np.arange(len(positions), len(positions) + len(angles))
        positions.extend(np.column_stack((horizontal[:, 0], vertical, horizontal[:, 1])))
        return indices

    def stitch(lower, upper, lower_v, upper_v, turns=6):
        for i in range(len(lower)):
            j = (i + 1) % len(lower)
            u0, u1 = turns * i / len(lower), turns * (i + 1) / len(lower)
            quad = (lower[i], upper[i], upper[j], lower[j])
            uv = ((u0, lower_v), (u0, upper_v), (u1, upper_v), (u1, lower_v))
            for group in ((0, 1, 2), (0, 2, 3)):
                faces.append(tuple(quad[k] for k in group))
                corners.append(tuple(uv[k] for k in group))

    def plane(xz):
        return 2.395 - .19 * (xz[:, 1] - .046)

    edge_center = np.array([0, .046])
    edge_angles = np.linspace(0, np.pi * 2, 112, endpoint=False)
    rim = ((.411, -.050), (.426, -.060), (.443, -.052), (.450, -.035),
           (.450, -.012), (.447, .011), (.435, .025), (.415, .032))
    edge = None
    for i, (radius, y) in enumerate(rim):
        next_edge = ring(edge_center, radius, edge_angles, lambda xz: plane(xz) + y)
        if edge is not None:
            stitch(edge, next_edge, (i - 1) * .11, i * .11)
        edge = next_edge

    # Follow the stock posts through their full-width sections. Above each
    # post, the loose roll bends and pinches shut in a different direction.
    # Each row gives the root in XZ, lean per metre, peak Y and final bend.
    stems = (
        ((0, -.195), (0, .016), 2.801, (-.048, -.026)),
        ((-.224, .243), (-.130, .318), 2.672, (-.026, -.022)),
        ((.224, .243), (.130, .318), 2.705, (.027, .032)),
    )
    root_radius = .057

    def crown_height(xz):
        radius = np.linalg.norm(xz - edge_center, axis=1) / rim[-1][0]
        return plane(xz) + .032 + .120 * np.maximum(0, 1 - radius ** 2)

    tip_angles = np.linspace(0, np.pi * 2, 24, endpoint=False)
    roots = [ring(center, root_radius, tip_angles, crown_height, .001)
             for center, _, _, _ in stems]
    xy = rng.uniform(-.41, .41, (2000, 2)) + edge_center
    inner = np.linalg.norm(xy - edge_center, axis=1) < .402
    for center, _, _, _ in stems:
        inner &= np.linalg.norm(xy - center, axis=1) > root_radius + .003
    xy = xy[inner]
    fill = np.arange(len(positions), len(positions) + len(xy))
    y = crown_height(xy) + rng.uniform(-.004, .004, len(xy))
    positions.extend(np.column_stack((xy[:, 0], y, xy[:, 1])))
    crown_indices = np.concatenate((edge, *roots, fill))
    # Triangulate before the radial wrinkles. An irregular convex hull can
    # bridge over the cuff or skip stitches around a rod's opening.
    crown = np.vstack((edge_center + rim[-1][0] * polar(edge_angles),
                       *(center + root_radius * polar(tip_angles) for center, _, _, _ in stems),
                       xy))
    for tri in Delaunay(crown).simplices:
        indices = crown_indices[tri]
        if any(np.isin(indices, root).all() for root in roots):
            continue
        faces.append(indices[::-1])
        corners.append(crown[tri[::-1]] * 7)

    # A short flared join, a tight twisted shaft, then a folded-over end.
    profile = ((0, root_radius), (.065, .039), (.14, .033), (.42, .033),
               (.54, .025), (.84, .024), (.94, .026), (.98, .021))
    for root, (center, lean, peak, bend) in zip(roots, stems):
        start_y = crown_height(np.array([center]))[0]
        rise = peak - start_y
        slope = np.asarray(lean) * rise
        folds = .0015 * np.sin(3 * tip_angles) + .001 * np.cos(5 * tip_angles)
        last = root
        v = 0
        for q in (*np.linspace(.065, .94, 17), .98):
            curl = np.interp(q, (.49, .64, .80, 1), (0, -.20, .55, 1))
            axis = center + q * slope + curl * np.asarray(bend)
            opening = np.interp(q, *zip(*profile)) + folds
            # Ease the sloped crown into a level cross section at the base.
            row = ring(axis, opening, tip_angles + 2.3 * q,
                       lambda xz: start_y + q * rise + max(0, 1 - q * 5) * (crown_height(xz) - start_y),
                       .0016)
            stitch(last, row, v, q * rise * 6, turns=1)
            last = row
            v = q * rise * 6
        tip = center + slope + bend
        end = len(positions)
        positions.append((tip[0], peak, tip[1]))
        for i in range(len(last)):
            j = (i + 1) % len(last)
            u0, u1 = i / len(last), (i + 1) / len(last)
            faces.append((last[i], end, last[j]))
            corners.append(((u0, v), ((u0 + u1) * .5, v + .08), (u1, v)))

    return buffers(np.asarray(positions), np.asarray(faces), np.asarray(corners))


def celeste_tip(reference):
    primitive, = reference.doc["meshes"][0]["primitives"]
    attrs = primitive["attributes"]
    positions, normals, uv, tangents = (reference.accessor(attrs[key]).copy()
                                       for key in ("POSITION", "NORMAL", "TEXCOORD_0", "TANGENT"))
    # Only the upper part of the horn enters the cap. Its opening faces down
    # the horn axis, leaving the forehead and the horn's glowing shaft clear.
    scale = np.array((.30, .49, .30))
    rotation = Rotation.from_euler("x", 37, degrees=True).as_matrix()
    positions = (positions * scale) @ rotation.T + (.001, 2.417, .315)
    normals = (normals / scale) @ rotation.T
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    tangent = (tangents[:, :3] * scale) @ rotation.T
    tangents[:, :3] = tangent / np.linalg.norm(tangent, axis=1, keepdims=True)
    return positions, normals, uv, tangents, reference.accessor(primitive["indices"]).reshape(-1, 3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cap", type=Path, default=MODULE / ".local/prototype/foil_single.glb")
    parser.add_argument("--output", type=Path, default=MODULE / ".local")
    args = parser.parse_args()
    source = Reference(args.cap)
    normal = foil_normal(source)
    for name, make in (("seven", seven_crown), ("celeste", lambda: celeste_tip(source))):
        target = cap_path(args.output, name)
        target.parent.mkdir(parents=True, exist_ok=True)
        write_glb(target.stem, make(), normal, output=target.parent)


if __name__ == "__main__":
    main()
