"""Remove overlapping accessories and fit stock hair under the foil caps."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
import struct
import subprocess
import sys

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.extend([str(MODULE), str(MODULE / "vyper")])
from rem.compiled_model import append_buffer, read_buffer
from vyper.compiled_model import (
    field, items, optional_value, read_tangent_frame, resource, set_scalar, tangent_frame, value,
)


POSITION = struct.Struct("<3f")
FRAME = struct.Struct("<I")
INDEX_FORMATS = {2: "H", 4: "I"}
# Bounds are in the stock bind pose, in Source 2 inches.
# The first three entries are the x/y/z minima, then the x/y/z maxima.
X_MIN, Y_MIN, Z_MIN, X_MAX, Z_MAX = 0, 1, 2, 3, 5


@dataclass(frozen=True)
class Removal:
    mesh: str
    material: str
    counts: tuple[int, ...]
    above: tuple[tuple[int, float], ...] = ()
    below: tuple[tuple[int, float], ...] = ()
    join_by_position: bool = True
    closed_loops: int = 0
    seam_window: tuple[tuple[float, float], ...] = ()


# Each count is the audited triangle total at that LOD on Steam build 27334807.
# Empty bounds select the entire draw in a dedicated or head-only mesh.
RULES = {
    # Keep the flower at Lady Geist's temple. Only the three long pins cross the foil.
    "hero_ghost": (Removal("ghost", "geist_clothes", (994, 886, 468), above=((Z_MAX, 97),)),),
    "hero_tengu": (Removal("ivy", "ivy_gearv3", (3144, 2346, 975), above=((Z_MIN, 78),)),),
    "hero_inferno": (Removal("hat", "inferno_clothes", (2316, 1742, 1106, 992)),),
    "hero_magician": (Removal("magician_body", "magician", (716, 716, 716, 618), above=((Z_MIN, 90),)),),
    "hero_drifter": (Removal("drifter_model", "drifter_upper_body", (2388, 1294, 479, 271), above=((Z_MIN, 99),)),),
    "hero_artist": (Removal("artist", "artist_upperbody", (1420, 1082, 338, 158), above=((Z_MIN, 84),)),),
    "hero_baba": (Removal("base_model", "baba_head", (2396, 2160, 688, 347),
                          above=((Z_MAX, 102),), below=((X_MIN, -16),)),),
    "hero_astro": (
        Removal("body", "astro_v2", (2944, 2750, 1048, 312), above=((Z_MIN, 80), (Z_MAX, 88)),
                closed_loops=1, seam_window=((-4, 4), (-4, 4), (82.1, 88.7))),
    ),
    "hero_krill": (Removal("hat", "digger_shape", (3044, 1970, 1716, 1716)),),
    "hero_wraith": (
        Removal("wraith_model", "wraith_clothes", (4196, 4188, 1503), above=((Z_MIN, 86),)),
        Removal("wraith_model", "wraith_cards", (512, 302, 39)),
    ),
    "hero_nano": (
        Removal("body", "nanov2_body", (1200, 1132, 594), above=((Z_MIN, 87),)),
        Removal("cat_v2", "nano_cat", (1144, 699, 228), above=((Z_MAX, 87),),
                join_by_position=False, closed_loops=2),
    ),
    "hero_necro": (Removal("necro", "necro_hair", (2158, 1290, 425, 243), above=((Z_MIN, 84),)),),
    "hero_shiv": (
        Removal("hair", "shiv_hair", (3664, 1831, 1199)),
        # These triangles belong to the hair despite sharing the face material.
        Removal("hair", "shiv_head", (2, 1)),
    ),
    "hero_kelvin": (Removal("body", "kelvin_explorer_head", (1470, 434, 111),
                            above=((Z_MIN, 91.32),), join_by_position=False, closed_loops=1),),
    "hero_chessmaster": (
        Removal("chessmaster", "chessmaster_vc_hair", (5926, 4348, 1009, 449), above=((Z_MAX, 97.2),), below=((X_MIN, 3.5),)),
        Removal("chessmaster_hero_picker", "chessmaster_vc_hair", (5926, 4348, 1008, 445),
                above=((Z_MAX, 97.2),), below=((X_MIN, 3.5),)),
    ),
    "hero_nurse": (
        # The flared base hair is the only island reaching this far sideways.
        # Preserve it and remove both the high bun and its long pin.
        Removal("nurse_model", "nurse_upper", (1788, 1136, 644, 316, 155), above=((Z_MIN, 96),)),
        Removal("nurse_model", "nurse_hair", (5542, 2908, 1666, 1109, 448), above=((Y_MIN, -7.6),)),
        Removal("nurse_with_knees_model", "nurse_upper", (1788, 892), above=((Z_MIN, 96),)),
        Removal("nurse_with_knees_model", "nurse_hair", (5542, 2173), above=((Y_MIN, -7.6),)),
    ),
    "hero_bebop": (Removal("body", "bebop_head", (1260, 296, 100), above=((Z_MAX, 104.2),)),),
    "hero_haze": (
        Removal("body", "hazev2_head", (524, 504, 180, 38), above=((Z_MIN, 86),)),
        Removal("body", "hazev2_headsmoke", (2352, 2130, 1030, 286), above=((Z_MAX, 90),)),
    ),
    "hero_bookworm": (
        Removal("head", "bookworm_hair", (7282, 6555, 4166, 2890), below=((X_MIN, -7.5),),
                closed_loops=1, seam_window=((-5.8, -3.5), (-2.1, 2), (78.2, 82))),
        Removal("head", "boomworm_upper", (736, 736, 537, 358), above=((Z_MAX, 79),)),
    ),
    "hero_forge": (
        Removal("body", "vertcolor_pbr_basic", (22220, 14010, 3175, 2716), above=((Z_MAX, 90),)),
        Removal("body", "mcginnis_clothes", (688, 269, 58, 12), above=((Z_MIN, 87),)),
    ),
    "hero_mirage": (Removal("mirage", "miragev3_vertcolor", (4680, 3241, 1567, 595), above=((Z_MAX, 94),)),),
}


def vertex_positions(payload, descriptor, indices):
    stride = value(descriptor, "m_nElementSizeInBytes")
    position, = [entry for entry in items(descriptor, "m_inputLayoutFields")
                 if value(entry, "m_pSemanticName") == "POSITION"]
    offset = value(position, "m_nOffset")
    if (value(position, "m_Format") != 6 or offset + POSITION.size > stride
            or not indices or max(indices) >= value(descriptor, "m_nElementCount")):
        raise ValueError("Unexpected stock position stream")
    return {index: POSITION.unpack_from(payload, index * stride + offset) for index in set(indices)}


def position_key(position):
    return tuple(round(axis, 3) for axis in position)


def selected_triangles(indices, positions, rule):
    if not (rule.above or rule.below):
        return list(range(0, len(indices), 3))
    # Match at coincident positions across UV/normal seams. For the cat ears
    # and Kelvin's hair, the original index seam is the intended boundary.
    keys = {index: position_key(pos) if rule.join_by_position else index for index, pos in positions.items()}
    parents = {key: key for key in keys.values()}

    def root(key):
        while parents[key] != key:
            parents[key] = parents[parents[key]]
            key = parents[key]
        return key

    for a, b, c in zip(indices[::3], indices[1::3], indices[2::3]):
        first = root(keys[a])
        parents[root(keys[b])] = first
        parents[root(keys[c])] = first
    components = defaultdict(list)
    for offset in range(0, len(indices), 3):
        components[root(keys[indices[offset]])].append(offset)

    selected = []
    for offsets in components.values():
        vertices = {indices[offset + corner] for offset in offsets for corner in range(3)}
        axes = tuple(zip(*(positions[index] for index in vertices)))
        bounds = tuple(map(min, axes)) + tuple(map(max, axes))
        if (all(bounds[axis] > threshold for axis, threshold in rule.above)
                and all(bounds[axis] < threshold for axis, threshold in rule.below)):
            selected.extend(offsets)
    return sorted(selected)


def border_loops(indices, removed, positions, rule):
    keys = {index: position_key(pos) for index, pos in positions.items()}
    removed = set(removed)
    removed_edges = Counter()
    remaining_edges = defaultdict(list)
    for offset in range(0, len(indices), 3):
        a, b, c = indices[offset:offset + 3]
        for start, end in ((a, b), (b, c), (c, a)):
            edge = tuple(sorted((keys[start], keys[end])))
            if edge[0] == edge[1]:
                continue
            if offset in removed:
                removed_edges[edge] += 1
            else:
                remaining_edges[edge].append((start, end))

    # Orient each new cap edge opposite to the retained face.
    outgoing = defaultdict(list)
    for edge, kept in remaining_edges.items():
        if len(kept) == 1 and removed_edges[edge] == (0 if rule.seam_window else 1):
            end, start = kept[0]
            outgoing[keys[start]].append((start, keys[end]))

    starts = list(outgoing)
    if rule.seam_window:
        # Holliday and Paige have existing scalp openings under the old hat
        # and bun. Start at the highest vertex of the relevant opening.
        candidates = [point for point in starts
                      if all(low <= coordinate <= high
                             for coordinate, (low, high) in zip(point, rule.seam_window))]
        if not candidates:
            raise ValueError("Could not locate the stock scalp opening")
        starts = [max(candidates, key=lambda point: point[2])]

    loops = []
    for begin in starts:
        if begin not in outgoing:
            continue
        current = begin
        loop = []
        while True:
            edges = outgoing.pop(current, ())
            if len(edges) != 1:
                raise ValueError("Stock seam is open or branches at a retained vertex")
            index, current = edges[0]
            loop.append(index)
            if current == begin:
                break
        loops.append(loop)
    if len(loops) != rule.closed_loops or any(len(loop) < 3 for loop in loops):
        raise ValueError(f"Expected {rule.closed_loops} closed stock seams")
    return loops


def triangulate_loop(loop, positions):
    # These seams lie near the top of the head. Triangulate their horizontal
    # projection while retaining each stock seam vertex and its bone weights.
    xy = {index: positions[index][:2] for index in loop}

    def turn(a, b, c):
        ax, ay = xy[a]
        bx, by = xy[b]
        cx, cy = xy[c]
        return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

    area = sum(turn(loop[0], loop[i], loop[i + 1]) for i in range(1, len(loop) - 1))
    sign = 1 if area > 0 else -1
    remaining = list(loop)
    triangles = []
    while len(remaining) > 3:
        for i, b in enumerate(remaining):
            a, c = remaining[i - 1], remaining[(i + 1) % len(remaining)]
            if sign * turn(a, b, c) <= 1e-8:
                continue
            if any(
                sign * turn(a, b, p) >= -1e-8
                and sign * turn(b, c, p) >= -1e-8
                and sign * turn(c, a, p) >= -1e-8
                for p in remaining if p not in (a, b, c)
            ):
                continue
            triangles.append((a, b, c))
            del remaining[i]
            break
        else:
            raise ValueError("Stock seam could not be triangulated")
    triangles.append(tuple(remaining))
    return triangles


def inspect_draw(draw, mesh, blocks, rule, decoder, buffer_cache):
    index_handle = field(draw, "m_indexBuffer")
    index_number = value(index_handle, "m_hBuffer")
    index_descriptor = items(mesh, "m_indexBuffers")[index_number]
    width = value(index_descriptor, "m_nElementSizeInBytes")
    start, count = (value(draw, key) for key in ("m_nStartIndex", "m_nIndexCount"))
    if (width not in INDEX_FORMATS or start < 0 or count < 3 or count % 3
            or start + count > value(index_descriptor, "m_nElementCount")
            or value(draw, "m_nPrimitiveType") != "RENDER_PRIM_TRIANGLES"
            or value(draw, "m_nBaseVertex") or value(draw, "m_nNumMeshlets")
            or items(draw, "m_rigidMeshParts") or items(draw, "m_rootBvhNodes")
            or value(index_handle, "m_nBindOffsetBytes")
            or optional_value(index_descriptor, "m_bMeshoptIndexSequence", False)):
        raise ValueError("Unexpected stock triangle draw layout")

    def buffer(descriptor, kind):
        block_id = value(descriptor, "m_nBlockIndex")
        if block_id not in buffer_cache:
            try:
                buffer_cache[block_id] = read_buffer(blocks, descriptor, decoder, kind)
            except subprocess.CalledProcessError as exc:
                raise ValueError(f"Could not decode stock {kind} block {block_id}") from exc
        return buffer_cache[block_id]

    index_bytes = buffer(index_descriptor, "index")
    index_format = INDEX_FORMATS[width]
    indices = struct.unpack_from(f"<{count}{index_format}", index_bytes, start * width)
    positions = {}
    if rule.above or rule.below:
        stream, = items(draw, "m_vertexBuffers")
        if value(stream, "m_nBindOffsetBytes"):
            raise ValueError("Unexpected stock position stream offset")
        descriptor = items(mesh, "m_vertexBuffers")[value(stream, "m_hBuffer")]
        # The MIDX entries already contain the absolute vertex IDs.
        positions = vertex_positions(buffer(descriptor, "vertex"), descriptor, indices)
    selected = selected_triangles(indices, positions, rule)
    seams = []
    if rule.closed_loops:
        for loop in border_loops(indices, selected, positions, rule):
            seams.extend(triangulate_loop(loop, positions))
        if len(seams) > len(selected):
            raise ValueError("Stock seams need more entries than the removed triangles")
    return index_handle, index_descriptor, index_bytes, start, index_format, indices, selected, seams


# Three separate locks share Baba's head material with her face and glasses.
# Select them by component bounds before the original hat is suppressed.
BABA_FRINGE = Removal("base_model", "baba_head", (2066, 1198, 346, 180),
                      above=((X_MIN, -2), (X_MAX, 3), (Z_MAX, 98)))


def tuck_baba_fringe(draw, mesh, blocks, cache, indices, removed, lod):
    stream, = items(draw, "m_vertexBuffers")
    buffers = items(mesh, "m_vertexBuffers")
    descriptor = buffers[value(stream, "m_hBuffer")]
    stride = value(descriptor, "m_nElementSizeInBytes")
    layout = {value(attr, "m_pSemanticName"): (value(attr, "m_Format"), value(attr, "m_nOffset"))
              for attr in items(descriptor, "m_inputLayoutFields")}
    if stride != 28 or layout.get("POSITION") != (6, 0) or layout.get("NORMAL") != (42, 16):
        raise ValueError("Unexpected Baba head stream")

    # Other draws share this buffer. Give the head its own copy, retaining
    # the original vertex IDs, UVs and weights for the animated tips.
    vertices = bytearray(cache[value(descriptor, "m_nBlockIndex")])
    positions = vertex_positions(vertices, descriptor, indices)
    fringe = selected_triangles(indices, positions, BABA_FRINGE)
    if len(fringe) != BABA_FRINGE.counts[lod] or set(fringe).intersection(removed):
        raise ValueError(f"Unexpected Baba fringe at LOD {lod}")
    locks = {indices[i + corner] for i in fringe for corner in range(3)}
    start, reach, center, drop = (m / .0254 for m in (2.39, .07, -.025, .012))
    changed = 0
    for index in locks:
        x, y, z = positions[index]
        if z <= start:
            continue
        # Ease the roots in and down. Keep the curls below the brow intact.
        u = min((z - start) / reach, 1)
        blend = u * u * (3 - 2 * u)
        slope = 6 * u * (1 - u) / reach
        radius, dr, dz = 1 - .25 * blend, -.25 * slope, 1 - drop * slope
        dx = x - center
        offset = index * stride
        POSITION.pack_into(vertices, offset, center + radius * dx, radius * y, z - drop * blend)
        normal, tangent = read_tangent_frame(FRAME.unpack_from(vertices, offset + 16)[0])
        nx, ny, nz = normal
        tx, ty, tz, sign = tangent
        n = (nx / radius, ny / radius, (nz - dr * (dx * nx + y * ny) / radius) / dz)
        t = (radius * tx + dr * dx * tz, radius * ty + dr * y * tz, dz * tz, sign)
        FRAME.pack_into(vertices, offset + 16, tangent_frame(n, t))
        changed += 1
    number, _ = append_buffer(blocks, buffers, descriptor, b"MVTX", vertices)
    set_scalar(stream, "m_hBuffer", number, "uint32")
    return changed


def tuck_geist_hair(draws, mesh, blocks, decoder):
    """Fit the tall swept crown under the smaller cap without cutting the side curls."""
    draw, = [d for d in draws if value(d, "m_material").endswith("/geist_hair.vmat")]
    stream, = items(draw, "m_vertexBuffers")
    buffers = items(mesh, "m_vertexBuffers")
    descriptor = buffers[value(stream, "m_hBuffer")]
    stride = value(descriptor, "m_nElementSizeInBytes")
    count = value(descriptor, "m_nElementCount")
    layout = {value(attr, "m_pSemanticName"): (value(attr, "m_Format"), value(attr, "m_nOffset"))
              for attr in items(descriptor, "m_inputLayoutFields")}
    expected = {"ghost": (11388, 3921), "ghost_lod1": (6572, 2651), "ghost_lod2": (991, 425)}
    total, crown = expected[value(mesh, "m_Name")]
    if (stride != 32 or layout.get("POSITION") != (6, 0) or layout.get("NORMAL") != (42, 16)
            or value(stream, "m_nBindOffsetBytes") or value(draw, "m_nBaseVertex")
            or value(draw, "m_nVertexCount") != count or count != total):
        raise ValueError("Unexpected Lady Geist hair stream")

    # Above the temple, compress vertically and taper toward the part. Work in
    # Source inches. Leave all weights, UVs and the hair below the fold intact.
    start, reach, center = 2.38 / .0254, .14 / .0254, .014 / .0254
    height = .48
    vertices = bytearray(read_buffer(blocks, descriptor, decoder, "vertex"))
    changed = 0
    for offset in range(0, len(vertices), stride):
        x, y, z = POSITION.unpack_from(vertices, offset)
        if z <= start:
            continue
        dz = z - start
        radius = 1 - .27 * min(dz / reach, 1)
        slope = -.27 / reach if dz < reach else 0
        dx, dy = x - center, y - center
        POSITION.pack_into(vertices, offset, center + radius * dx, center + radius * dy, start + height * dz)
        # Apply the taper's Jacobian to tangents and its inverse transpose to normals.
        normal, tangent = read_tangent_frame(FRAME.unpack_from(vertices, offset + 16)[0])
        nx, ny, nz = normal
        tx, ty, tz, sign = tangent
        n = (nx / radius, ny / radius, (nz - slope * (dx * nx + dy * ny) / radius) / height)
        t = (radius * tx + slope * dx * tz, radius * ty + slope * dy * tz, height * tz, sign)
        FRAME.pack_into(vertices, offset + 16, tangent_frame(n, t))
        changed += 1
    if changed != crown:
        raise ValueError(f"Lady Geist hair fold selected {changed} vertices, expected {crown}")
    number, _ = append_buffer(blocks, buffers, descriptor, b"MVTX", vertices)
    set_scalar(stream, "m_hBuffer", number, "uint32")
    return changed


def suppress(hero, model_bytes, decoder_path):
    """Return model bytes and the per-draw counts after adding the foil draws."""
    if hero not in RULES:
        return model_bytes, {}
    if decoder_path is None or not Path(decoder_path).is_file():
        raise ValueError("Stock mesh suppression needs --meshopt-decoder")
    decoder = Path(decoder_path).resolve()
    version, blocks = resource._resource_blocks(model_bytes)
    control_index, = [index for index, (tag, _) in enumerate(blocks) if tag == b"CTRL"]
    controls, _ = resource._decode_entity_data(blocks[control_index][1])
    meshes = {value(mesh, "m_Name"): mesh for mesh in items(controls, "embedded_meshes")}
    writer = resource._load_kv3_layout_patch()

    def write_block(index, tree):
        payload = resource._EntityKV3Writer(writer).build(tree)
        restored, _ = resource._decode_entity_data(payload)
        if resource._semantic_node(restored) != resource._semantic_node(tree):
            raise ValueError(f"Stock mesh block {index} failed to round-trip")
        blocks[index] = blocks[index][0], payload

    targets = defaultdict(list)
    for rule in RULES[hero]:
        for lod in range(len(rule.counts)):
            mesh_name = f"{rule.mesh}_lod{lod}" if lod else rule.mesh
            targets[mesh_name].append((rule, lod))
    report = {}
    for mesh_name, rules in targets.items():
        mesh = meshes[mesh_name]
        mesh_block = value(mesh, "m_nDataBlock")
        if blocks[mesh_block][0] != b"MDAT":
            raise ValueError(f"Unexpected stock mesh block for {mesh_name}")
        mesh_data, _ = resource._decode_entity_data(blocks[mesh_block][1])
        scene, = items(mesh_data, "m_sceneObjects")
        if any(items(scene, key) for key in ("m_meshlets", "m_rtProxyDrawCalls")):
            raise ValueError(f"Unsupported stock scene layout in {mesh_name}")
        draws = items(scene, "m_drawCalls")
        buffers = items(mesh, "m_indexBuffers")
        cache = {}
        replacements = {}
        report[mesh_name] = {}
        if hero == "hero_ghost":
            report[mesh_name]["geist_hair"] = {"tucked_vertices": tuck_geist_hair(draws, mesh, blocks, decoder)}
        for rule, lod in rules:
            expected = rule.counts[lod]
            draw, = [draw for draw in draws
                     if value(draw, "m_material").rsplit("/", 1)[-1] == rule.material + ".vmat"]
            handle, descriptor, baseline, start, fmt, indices, selected, seams = inspect_draw(
                draw, mesh, blocks, rule, decoder, cache,
            )
            if len(selected) != expected:
                raise ValueError(
                    f"{mesh_name}/{rule.material} selected {len(selected)} stock triangles, expected {expected}"
                )
            old_handle = value(handle, "m_hBuffer")
            if old_handle not in replacements:
                replacements[old_handle] = (descriptor, bytearray(baseline), [])
            _, content, draw_ranges = replacements[old_handle]
            end = start + len(indices)
            if any(start < other_end and other_start < end
                   for _, other_start, other_end in draw_ranges):
                raise ValueError(f"Overlapping suppression draw ranges in {mesh_name}")
            draw_ranges.append((handle, start, end))
            width = value(descriptor, "m_nElementSizeInBytes")
            index_triangle = struct.Struct("<3" + fmt)
            # Keep draw ranges and all vertex data. Zero-area triangles have
            # no surface and cannot affect adjacent draws sharing the buffer.
            for offset in selected:
                i = indices[offset]
                index_triangle.pack_into(content, (start + offset) * width, i, i, i)
            for offset, triangle in zip(selected, seams):
                index_triangle.pack_into(content, (start + offset) * width, *triangle)

            report[mesh_name][rule.material] = {
                "removed_triangles": len(selected), "seam_triangles": len(seams),
            }
            if hero == "hero_baba" and rule.material == BABA_FRINGE.material:
                report[mesh_name][rule.material]["tucked_vertices"] = tuck_baba_fringe(
                    draw, mesh, blocks, cache, indices, selected, lod,
                )
        for descriptor, content, draw_ranges in replacements.values():
            number, _ = append_buffer(blocks, buffers, descriptor, b"MIDX", content)
            for handle, _, _ in draw_ranges:
                set_scalar(handle, "m_hBuffer", number, "uint32")
        write_block(mesh_block, mesh_data)
    write_block(control_index, controls)
    return resource._build_resource_blocks(blocks, version), report
