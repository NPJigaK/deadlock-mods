"""Build a map-free projector surface from the installed Hideout rank board."""

from __future__ import annotations

import argparse
import copy
import pathlib
import struct
import sys
import tempfile
import xml.etree.ElementTree as ET

PROJECTOR_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(PROJECTOR_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECTOR_ROOT))

import build as projector_build  # noqa: E402
import map_patch as source2_mesh  # noqa: E402
from distribution import screen_material  # noqa: E402


MODEL = "models/hideout/hideout_rank_blackboard.vmdl_c"
LAYOUT = "panorama/layout/hideout/hideout_in_world_ranked.vxml_c"
MATERIAL = "models/hideout/materials/hideout_inworld_rank_pano.vmat"
ATLAS_SIZE = 1024
ATLAS_X, ATLAS_Y, ATLAS_WIDTH, ATLAS_HEIGHT = 752, 96, 160, 120

# [PR#]blackboard_RankModel is at (11487, -6716, -270.5) with zero angles.
# The audited screen corners are transformed into that model's local space.
SCREEN_MIN = (690.238, 1306.603, -23.267)
SCREEN_MAX = (829.646, 1306.603, 74.791)
STOCK_PANEL_NORMAL_TANGENT = 0x7FC00402


def field(node, name):
    return source2_mesh._object_value(node, name)


def set_scalar(node, name, value, kind=None):
    original = field(node, name)
    replacement = source2_mesh._scalar_like(original, value)
    if kind is not None:
        replacement["kind"] = kind
    source2_mesh._set_object_value(node, name, replacement)


def set_vec3(node, name, values):
    existing = field(node, name)
    if existing["subtype"] == "float":
        values = struct.unpack("<3f", struct.pack("<3f", *values))
    source2_mesh._set_object_value(node, name, source2_mesh._number_array_like(existing, values))


def vec3(node, name):
    return [entry["value"] for entry in field(node, name)["items"]]


def quad_buffers():
    x_min, y, z_min = SCREEN_MIN
    x_max, _, z_max = SCREEN_MAX
    u_min = ATLAS_X + 0.5
    u_max = ATLAS_X + ATLAS_WIDTH - 0.5
    v_min = ATLAS_Y + 0.5
    v_max = ATLAS_Y + ATLAS_HEIGHT - 0.5
    corners = (
        (x_min, y, z_max, u_min, v_min),
        (x_min, y, z_min, u_min, v_max),
        (x_max, y, z_min, u_max, v_max),
        (x_max, y, z_max, u_max, v_min),
    )
    vertices = b"".join(
        struct.pack(
            "<3f2hI",
            x, model_y, z,
            round(u * 32767 / ATLAS_SIZE),
            round(v * 32767 / ATLAS_SIZE),
            STOCK_PANEL_NORMAL_TANGENT,
        )
        for x, model_y, z, u, v in corners
    )
    # The winding faces the audience at negative Y.
    return vertices, struct.pack("<6H", 0, 1, 2, 0, 2, 3)


def add_buffer(buffers, template, block_index, element_count):
    descriptor = copy.deepcopy(buffers[template])
    set_scalar(descriptor, "m_nBlockIndex", block_index)
    set_scalar(descriptor, "m_nElementCount", element_count)
    set_scalar(descriptor, "m_bMeshoptCompressed", False, "boolean_false")
    buffers.append(descriptor)
    return len(buffers) - 1


def patch_model(stock, playback_material=MATERIAL):
    resource_version, blocks = source2_mesh._resource_blocks(stock)
    block_indices = {
        tag: next(index for index, block in enumerate(blocks) if block[0] == tag)
        for tag in (b"DATA", b"CTRL", b"MDAT")
    }
    model, controls, mesh = (
        source2_mesh._decode_entity_data(blocks[block_indices[tag]][1])[0]
        for tag in (b"DATA", b"CTRL", b"MDAT")
    )
    mesh_controls, = field(controls, "embedded_meshes")["items"]
    scene, = field(mesh, "m_sceneObjects")["items"]
    vertex_buffers = field(mesh_controls, "m_vertexBuffers")["items"]
    index_buffers = field(mesh_controls, "m_indexBuffers")["items"]
    tools_buffers = field(mesh_controls, "m_toolsBuffers")["items"]
    draws = field(scene, "m_drawCalls")["items"]
    stock_draw, = [draw for draw in draws if field(draw, "m_material").get("value") == MATERIAL]
    stock_vertex_handle, = field(stock_draw, "m_vertexBuffers")["items"]
    stock_vertex_index = field(stock_vertex_handle, "m_hBuffer")["value"]
    stock_index_index = field(field(stock_draw, "m_indexBuffer"), "m_hBuffer")["value"]
    if (
        field(vertex_buffers[stock_vertex_index], "m_nElementSizeInBytes")["value"] != 20
        or field(index_buffers[stock_index_index], "m_nElementSizeInBytes")["value"] != 2
        or field(stock_draw, "m_nVertexCount")["value"] != 4
        or field(stock_draw, "m_nIndexCount")["value"] != 6
        or field(stock_draw, "m_nNumMeshlets")["value"] != 0
        or field(scene, "m_drawBounds")["items"]
    ):
        raise ValueError("installed rank board mesh no longer matches the inspected vertex and index layout")

    vertex_bytes, index_bytes = quad_buffers()
    vertex_index = add_buffer(vertex_buffers, stock_vertex_index, len(blocks), 4)
    blocks.append((b"MVTX", vertex_bytes))
    index_index = add_buffer(index_buffers, stock_index_index, len(blocks), 6)
    blocks.append((b"MIDX", index_bytes))
    unused_tools_buffer = next(
        entry for entry in tools_buffers if field(entry, "m_nBlockIndex")["value"] == -1
    )
    tools_buffers.append(copy.deepcopy(unused_tools_buffer))

    draw = copy.deepcopy(stock_draw)
    vertex_handle, = field(draw, "m_vertexBuffers")["items"]
    set_scalar(vertex_handle, "m_hBuffer", vertex_index, "uint32")
    set_scalar(field(draw, "m_indexBuffer"), "m_hBuffer", index_index, "uint32")
    if playback_material != MATERIAL:
        source2_mesh._set_object_value(
            draw, "m_material", source2_mesh._string(playback_material, field(draw, "m_material")),
        )
        reference_index = next(index for index, (tag, _) in enumerate(blocks) if tag == b"RERL")
        blocks[reference_index] = (
            b"RERL",
            screen_material.add_material_reference(blocks[reference_index][1], playback_material),
        )
    draws.append(draw)

    minimum = [min(old, new) for old, new in zip(vec3(scene, "m_vMinBounds"), SCREEN_MIN)]
    maximum = [max(old, new) for old, new in zip(vec3(scene, "m_vMaxBounds"), SCREEN_MAX)]
    set_vec3(scene, "m_vMinBounds", minimum)
    set_vec3(scene, "m_vMaxBounds", maximum)
    model_info = field(model, "m_modelInfo")
    set_vec3(model_info, "m_vViewMin", minimum)
    set_vec3(model_info, "m_vViewMax", maximum)

    writer = source2_mesh._load_kv3_layout_patch()
    for tag, ast in ((b"DATA", model), (b"CTRL", controls), (b"MDAT", mesh)):
        payload = source2_mesh._EntityKV3Writer(writer).build(ast)
        reopened, _ = source2_mesh._decode_entity_data(payload)
        if source2_mesh._semantic_node(reopened) != source2_mesh._semantic_node(ast):
            raise ValueError(f"rank model {tag.decode()} did not round-trip")
        blocks[block_indices[tag]] = tag, payload
    return source2_mesh._build_resource_blocks(blocks, resource_version)


def atlas_controls(layout, surface):
    if surface == "embedded":
        return projector_build.embedded_controls(layout, 1)

    def label(text, font, vertical):
        return layout._panel_node("Label", [
            ("text", text),
            ("hittest", "false"),
            ("style", f"color: #f1d6af; horizontal-align: center; font-size: {font}px; {vertical}"),
        ])

    def button(panel_id, position, labels, *, hidden=False):
        style = f"background-color: #160f0c; z-index: 2; {position}"
        if hidden:
            style += " visibility: collapse;"
        return layout._panel_node("Button", [
            ("id", panel_id), ("hittest", "true"), ("style", style),
        ], labels)

    return [
        layout._panel_node("Label", [
            ("id", projector_build.PATTERN_ID),
            ("text", "PROJECTOR"),
            ("hittest", "false"),
            ("style", "visibility: collapse; color: #f1d6af; horizontal-align: center; vertical-align: center; font-size: 15px;"),
        ]),
        button(projector_build.ACTIVATE_ID, "width: 100%; height: 100%;", [
            label("F8  DOOM", 18, "margin-top: 31px;"),
            label("I/K MOVE   J/L TURN", 9, "margin-top: 61px;"),
            label("F6 FIRE   F9 USE", 9, "margin-top: 75px;"),
        ]),
        button(
            projector_build.CLOSE_ID,
            "width: 11px; height: 11px; margin-top: 2px; margin-right: 2px; "
            "horizontal-align: right; vertical-align: top;",
            [label("×", 10, "vertical-align: center;")], hidden=True,
        ),
    ]


def patch_layout(layout_tools, stock, *, scripts=(), surface="canary"):
    root, _ = layout_tools._decode_bytes(layout_tools._resource_block(stock, b"LaCo"))
    native_root, = [
        node for node in layout_tools._node_children(layout_tools._root_node(root))
        if layout_tools._type(node) == "PANEL"
    ]
    if projector_build.find_panel(layout_tools, native_root, "RankPanelRoot") is None:
        raise ValueError("installed rank layout has no RankPanelRoot")
    style = (
        f"position: {ATLAS_X}px {ATLAS_Y}px 0px; width: {ATLAS_WIDTH}px; "
        f"height: {ATLAS_HEIGHT}px; z-index: 1; overflow: clip; background-color: #0c0908;"
    )
    host = layout_tools._panel_node("Panel", [
        ("id", projector_build.ROOT_ID),
        ("class", "doom-projector-surface"),
        ("hittest", "false"),
        ("hittestchildren", "false"),
        ("style", style),
    ])
    if surface == "canary":
        for index, color in enumerate(("#ff2d3c", "#34ec96", "#34b4ff", "#ffd436")):
            x = index % 2 * (ATLAS_WIDTH // 2)
            y = index // 2 * (ATLAS_HEIGHT // 2)
            tile_style = (
                f"position: {x}px {y}px 0px; width: {ATLAS_WIDTH // 2}px; "
                f"height: {ATLAS_HEIGHT // 2}px; background-color: {color};"
            )
            layout_tools._append_child(host, layout_tools._panel_node("Panel", [("style", tile_style)]))
    else:
        surface_type, surface_id = {
            "embedded": ("Panel", "DeadlockDoomEmbeddedFrame"),
            "html": ("CitadelHTMLPanel", projector_build.HTML_ID),
        }[surface]
        layout_tools._append_child(host, layout_tools._panel_node(surface_type, [
            ("id", surface_id),
            ("hittest", "false"),
            ("acceptsfocus", "false"),
            ("style", "width: 100%; height: 100%; visibility: collapse;"),
        ]))
        for control in atlas_controls(layout_tools, surface):
            layout_tools._append_child(host, control)
    # LaCo stores a single child as `child` instead of `vecChildren`.
    # Promote it to the list representation before adding a second child.
    only_child = layout_tools._object_value(native_root, "child", required=False)
    if only_child is not None:
        native_root["items"] = [item for item in native_root["items"] if item["name"] != "child"]
        layout_tools._append_child(native_root, only_child)
    layout_tools._append_child(native_root, host)
    if scripts:
        projector_build.add_scripts(layout_tools, root, scripts)
    compiled = layout_tools._build_authentic_layout_resource(root, stock)
    reopened, _ = layout_tools._decode_bytes(layout_tools._resource_block(compiled, b"LaCo"))
    xml = ET.fromstring(layout_tools._render(reopened))
    if (
        len(xml.findall(f".//*[@id='{projector_build.ROOT_ID}']")) != 1
        or len(xml.findall(".//*[@id='RankPanelRoot']")) != 1
    ):
        raise ValueError("projector and rank layout did not round-trip")
    return compiled


def build_resources(game_root, *, scripts=(), surface="canary", playback_material="stock"):
    stock_reader, layout_tools, _ = projector_build.source2._helpers()
    read_stock = stock_reader.read_stock_resource
    material_path = screen_material.SCREEN_MATERIAL if playback_material == "unlit" else MATERIAL
    resources = {
        MODEL: patch_model(read_stock(game_root, MODEL).data, material_path),
        LAYOUT: patch_layout(
            layout_tools, read_stock(game_root, LAYOUT).data, scripts=scripts, surface=surface,
        ),
    }
    if playback_material == "unlit":
        resources[screen_material.RESOURCE_PATH] = screen_material.retarget_material(
            read_stock(game_root, screen_material.TEMPLATE_PATH).data,
            read_stock(game_root, screen_material.RANK_MATERIAL_PATH).data,
        )
    return resources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game-root", type=pathlib.Path, required=True)
    parser.add_argument("--output-dir", type=pathlib.Path, required=True)
    parser.add_argument("--playback-material", choices=("stock", "unlit"), default="stock")
    args = parser.parse_args()
    output = projector_build.check_output(args.output_dir, args.game_root)
    resources = build_resources(args.game_root, playback_material=args.playback_material)
    packer = projector_build.source2._pack_helper()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="rank-surface-", dir=output.parent) as temporary:
        staging = pathlib.Path(temporary) / "resources"
        for path, data in resources.items():
            target = staging / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        vpk = packer.build_vpk(staging)
        if packer.verify_vpk(vpk) != len(resources):
            raise ValueError("map-free surface VPK failed verification")
        artifact = pathlib.Path(temporary) / "artifact"
        artifact.mkdir()
        (artifact / "doom_rank_surface_canary_dir.vpk").write_bytes(vpk)
        artifact.rename(output)
    print(output / "doom_rank_surface_canary_dir.vpk")


if __name__ == "__main__":
    main()
