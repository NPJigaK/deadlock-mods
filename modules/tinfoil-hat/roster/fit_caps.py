# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Place the shared foil cap against the stock skinned heads and render fit sheets."""

import argparse
import json
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw


MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from vyper.fit import Reference
from sculpted_caps import HEAD_SCULPTS


HEAD_BONES = {"hero_baba": "baba_head"}
CUSTOM = HEAD_SCULPTS.keys() | {"hero_atlas", "hero_doorman", "hero_familiar", "hero_krill", "hero_punkgoat", "hero_viper"}
CAP = MODULE / ".local/prototype/foil_single.glb"


def head_geometry(reference, bone):
    doc = reference.doc
    node_index, = [i for i, node in enumerate(doc["nodes"]) if node.get("name") == bone]
    seen = set()
    pending = [node_index]
    while pending:
        index = pending.pop()
        if index in seen:
            continue
        seen.add(index)
        pending.extend(doc["nodes"][index].get("children", []))

    clouds = []
    for node in doc["nodes"]:
        if "mesh" not in node or "skin" not in node:
            continue
        mesh, skin = doc["meshes"][node["mesh"]], doc["skins"][node["skin"]]
        if any(part in mesh["name"].lower() for part in ("weapon", "_ui_", "_static", "ammo", "headless")):
            continue
        head_joints = [i for i, joint in enumerate(skin["joints"]) if joint in seen]
        for primitive in mesh["primitives"]:
            attrs = primitive["attributes"]
            if "JOINTS_0" not in attrs:
                continue
            positions = reference.accessor(attrs["POSITION"])
            joint_weights = np.zeros(len(positions))
            for suffix in ("0", "1"):
                joint_name, weight_name = f"JOINTS_{suffix}", f"WEIGHTS_{suffix}"
                if joint_name in attrs:
                    joints = reference.accessor(attrs[joint_name])
                    weights = reference.accessor(attrs[weight_name])
                    joint_weights += (weights * np.isin(joints, head_joints)).sum(axis=1)
            clouds.append(positions[joint_weights >= .55])
    if not clouds:
        raise ValueError(f"No stock vertices weighted to {bone}")
    cloud = np.unique(np.round(np.concatenate(clouds), 5), axis=0)
    if len(cloud) < 30:
        raise ValueError(f"Only {len(cloud)} vertices weighted to {bone}")
    pivot = reference.world[node_index][:3, 3]
    # Discard occasional distant props weighted to the hero's head.
    distance = np.linalg.norm(cloud - pivot, axis=1)
    near = distance <= max(.22, np.quantile(distance, .84) * 1.6)
    return cloud[near], pivot


def placement(cloud, cap_vertices):
    low, mid, high, crown = np.quantile(cloud[:, 1], [.08, .48, .83, .985])
    height = crown - low
    bulk = cloud[(cloud[:, 1] >= mid) & (cloud[:, 1] <= high)]
    lo, hi = np.quantile(bulk[:, [0, 2]], [.06, .94], axis=0)
    center = (lo + hi) / 2
    base = crown - .15 * height
    head_width, head_depth = (hi - lo).clip(min=.10)
    cap_width, _, cap_depth = np.ptp(cap_vertices, axis=0)
    width = head_width * 1.04 / cap_width
    depth = head_depth * 1.06 / cap_depth
    scale = np.array([width, np.sqrt(width * depth) * .89, depth])
    return np.array([center[0], base, center[1]]), scale


def shape_brim(points, scale, rotation, *, front_mm, side_mm, rim_scale=(1, 1), crown_scale=(1, 1)):
    """Extend the folded edge around the temples, keeping the original tip."""
    def smoothstep(low, high, v):
        t = np.clip((v - low) / (high - low), 0, 1)
        return t * t * (3 - 2 * t)

    # Measure the falloff in the shared cap's local metres. The first band
    # moves the whole fold together. The second makes room for hair above it.
    x, height, z = points.T
    rim = 1 - smoothstep(.018, .114, height)
    crown = smoothstep(-.002, .05, height) * (1 - smoothstep(.057, .109, height))
    # Normalize by the opening radii so a wide head keeps the same brow arc.
    front = z / .126
    facing = front / np.maximum(np.hypot(x / .110, front), .01)
    drop = side_mm + (front_mm - side_mm) * smoothstep(.04, 1, facing)

    offsets = (points * scale) @ rotation.T
    offsets[:, 1] -= rim * drop / 1000
    offsets[:, (0, 2)] *= (1 + rim[:, None] * (np.asarray(rim_scale) - 1)
                           + crown[:, None] * (np.asarray(crown_scale) - 1))
    return offsets


def placed_glb(source, destination, origin, scale, pitch_degrees=0, brim=None):
    doc = json.loads(json.dumps(source.doc))
    # Bake nonuniform placement and transform the tangent basis with it.
    blob = bytearray(source.blob)
    primitive = doc["meshes"][0]["primitives"][0]
    # A negative pitch lowers the back of the brim without covering the eyes.
    angle = np.deg2rad(pitch_degrees)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if brim is not None:
        points = source.accessor(primitive["attributes"]["POSITION"]).astype(float)
        offsets = shape_brim(points, scale, rotation, **brim)
        # The curved brim changes the local surface directions. Differentiate
        # the same deformation on both sides of each vertex, including UV seams.
        step = .0001
        jacobian = np.stack([
            (shape_brim(points + delta, scale, rotation, **brim)
             - shape_brim(points - delta, scale, rotation, **brim)) / (2 * step)
            for delta in np.eye(3) * step
        ], axis=2)
        if not np.all(np.linalg.det(jacobian) > 0):
            raise ValueError("Brim profile inverts or collapses the cap surface")
    for name in ("POSITION", "NORMAL", "TANGENT"):
        index = primitive["attributes"][name]
        accessor = doc["accessors"][index]
        view = doc["bufferViews"][accessor["bufferView"]]
        values = source.accessor(index).copy()
        if name == "POSITION":
            if brim is None:
                offsets = (values[:, :3] * scale) @ rotation.T
            values[:, :3] = offsets + origin
            accessor["min"] = values.min(axis=0).tolist()
            accessor["max"] = values.max(axis=0).tolist()
            placed = values
        else:
            if brim is None:
                values[:, :3] *= (1 / scale if name == "NORMAL" else scale)
                values[:, :3] = values[:, :3] @ rotation.T
            elif name == "NORMAL":
                values[:, :3] = np.linalg.solve(jacobian.transpose(0, 2, 1), values[:, :3, None])[:, :, 0]
            else:
                values[:, :3] = np.einsum("nij,nj->ni", jacobian, values[:, :3])
            values[:, :3] /= np.linalg.norm(values[:, :3], axis=1, keepdims=True)
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        data = values.astype("<f4").tobytes()
        blob[start:start + len(data)] = data
    meta = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    meta += b" " * (-len(meta) % 4)
    with destination.open("wb") as stream:
        stream.write(struct.pack("<4sIII4s", b"glTF", 2, len(meta) + len(blob) + 28, len(meta), b"JSON"))
        stream.write(meta)
        stream.write(struct.pack("<I4s", len(blob), b"BIN\0"))
        stream.write(blob)
    return placed


def views(cloud, foil, indices):
    result = Image.new("RGB", (240, 164), (29, 35, 45))
    draw = ImageDraw.Draw(result)
    points = np.concatenate([cloud, foil])
    low, high = np.quantile(points, [.01, .995], axis=0)
    center = (high + low) / 2
    span = max(float(np.max(high - low)), .25)
    projection = 112 / span
    for slot, (horizontal, depth, sign) in enumerate(((0, 2, 1), (2, 0, -1))):
        def screen(vertices):
            u = slot * 120 + 60 + (vertices[:, horizontal] - center[horizontal]) * projection
            v = 74 - (vertices[:, 1] - center[1]) * projection
            return np.column_stack((u, v))

        head = screen(cloud)
        draw.point([tuple(p) for p in head], fill=(106, 126, 148))
        foil_xy = screen(foil)
        foil_z = foil[indices, depth].mean(axis=1) * sign
        for triangle in indices[np.argsort(foil_z)]:
            norm = np.cross(foil[triangle[1]] - foil[triangle[0]], foil[triangle[2]] - foil[triangle[0]])
            value = norm[depth] * sign / max(np.linalg.norm(norm), 1e-10)
            if value < 0:
                continue
            gray = min(245, int(126 + 111 * value))
            draw.polygon([tuple(p) for p in foil_xy[triangle]], fill=(gray, gray, min(255, gray + 8)))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("inventory", "geometry", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--placements", type=Path, help="Optional per-hero bind-space origin and scale overrides")
    args = parser.parse_args()
    overrides = json.loads(args.placements.read_text(encoding="utf-8")) if args.placements else {}
    source = Reference(CAP)
    primitive = source.doc["meshes"][0]["primitives"][0]
    positions = source.accessor(primitive["attributes"]["POSITION"])
    indices = source.accessor(primitive["indices"]).reshape(-1, 3)
    report, images = {}, []
    for entry in json.loads(args.inventory.read_text(encoding="utf-8")):
        hero = entry["hero"]
        if hero in CUSTOM:
            continue
        bone = HEAD_BONES.get(hero, "head")
        ref = Reference(args.geometry / f"{hero}.glb")
        cloud, pivot = head_geometry(ref, bone)
        origin, scale = placement(cloud, positions)
        spec = overrides.get(hero, {})
        origin = np.asarray(spec.get("origin", origin))
        scale = np.asarray(spec.get("scale", scale))
        pitch = spec.get("pitch_degrees", 0)
        folder = args.output / hero
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "bone.txt").write_text(bone + "\n", encoding="utf-8")
        brim = spec.get("brim")
        foil = placed_glb(source, folder / "foil.glb", origin, scale, pitch, brim)
        images.append((hero, views(cloud, foil, indices)))
        report[hero] = {"bone": bone, "head_pivot": pivot.tolist(), "origin": origin.tolist(), "scale": scale.tolist()}
        if pitch:
            report[hero]["pitch_degrees"] = pitch
        if brim is not None:
            report[hero]["brim"] = brim
        print(hero, len(cloud), np.round(origin, 3), np.round(scale, 2), flush=True)
    (args.output / "fits.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    for start in range(0, len(images), 12):
        sheet = Image.new("RGB", (240 * 4, 184 * 3), (18, 22, 30))
        labels = ImageDraw.Draw(sheet)
        for index, (name, preview) in enumerate(images[start:start + 12]):
            x, y = index % 4 * 240, index // 4 * 184
            sheet.paste(preview, (x, y + 19))
            labels.text((x + 9, y + 4), name.removeprefix("hero_"), fill="white")
        sheet.save(args.output / f"fits-{1 + start // 12}.png")


if __name__ == "__main__":
    main()
