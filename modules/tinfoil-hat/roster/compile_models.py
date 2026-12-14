"""Attach the fitted caps using head-skinned draws in the installed models."""

import argparse
from functools import reduce
import hashlib
import json
from operator import or_
from pathlib import Path
import re
import sys


MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE / "vyper"))
from compiled_model import BODY_LODS as VYPER_LODS, STOCK_SHA256 as VYPER_STOCK_SHA256
from compiled_model import field, foil_vertex_format, items, optional_value, patch_hats, patch_model, read_hat, resource, value
from companions import patch_companions
from removals import suppress
from sculpted_caps import HEAD_SCULPTS, cap_path


SIGNATURE_MODELS = {
    "hero_atlas": ("abrams_model", "models/heroes_wip/abrams/materials/abrams_head.vmat",
                   {"head": "abrams/foil_single_abrams.glb"}),
    "hero_doorman": ("doorman", "models/heroes_wip/doorman_v2/materials/doorman_body.vmat",
                     {"head": "doorman/foil_single_doorman.glb"}),
    "hero_krill": ("body", "models/heroes_staging/digger/materials/digger_shape.vmat",
                   {"head": "mo-krill/steam-build-27334807/foil_single_mo_roster.glb",
                    "rider_head": "mo-krill/steam-build-27334807/foil_single_krill_roster.glb"}),
    "hero_punkgoat": ("punkgoat_model", "models/heroes_wip/punkgoat/materials/rebuild/punkgoat_head.vmat",
                      {"head": "billy/foil_single_billy.glb"}),
}
ACCESSORY = re.compile(r"(?:^arms(?:_|$)|(?:^|_)hand(?:_|$)|gun|weapon|cage|watch|eyes|hair|backface|stubble|flask|plate|jacket|horse|effect|fx|"
                       r"armglow|glow|wand|ammo|book_model|cards|briefcase|minion|collar|bell|sparkles|shawl)", re.I)


def model_info(stock):
    _, blocks = resource._resource_blocks(stock)

    def decode(kind):
        payload, = [payload for tag, payload in blocks if tag == kind]
        return resource._decode_entity_data(payload)[0]

    return blocks, decode(b"DATA"), decode(b"CTRL")


def choose_draw(stock, bone, mesh_group=None):
    blocks, model, control = model_info(stock)
    lods = [entry["value"] for entry in items(model, "m_refLODGroupMasks")]
    groups = [entry["value"] for entry in items(model, "m_refMeshGroupMasks")]
    active = value(model, "m_nDefaultMeshGroupMask")
    if mesh_group is not None:
        names = [entry["value"] for entry in items(model, "m_meshGroups")]
        active = 1 << names.index(mesh_group)
    required = reduce(or_, (mask for mask, group in zip(lods, groups) if group & active), 0)
    if not required:
        raise ValueError("No playable default model LODs")

    candidates = []
    for mesh in items(control, "embedded_meshes"):
        name = value(mesh, "m_Name")
        index = value(mesh, "m_nMeshIndex")
        if not (groups[index] & active and lods[index]) or ACCESSORY.search(name):
            continue
        tag, payload = blocks[value(mesh, "m_nDataBlock")]
        if tag != b"MDAT":
            continue
        data = resource._decode_entity_data(payload)[0]
        if bone not in {value(joint, "m_boneName") for joint in items(field(data, "m_skeleton"), "m_bones")}:
            continue
        scenes = items(data, "m_sceneObjects")
        if len(scenes) != 1 or any(items(scenes[0], key) for key in ("m_drawBounds", "m_meshlets", "m_rtProxyDrawCalls")):
            continue
        draws = items(scenes[0], "m_drawCalls")
        if any(value(draw, "m_nNumMeshlets") or items(draw, "m_rigidMeshParts") for draw in draws):
            continue
        vertex_buffers, index_buffers = (items(mesh, key) for key in ("m_vertexBuffers", "m_indexBuffers"))
        for offset, draw in enumerate(draws):
            material = value(draw, "m_material")
            if ACCESSORY.search(material):
                continue
            streams = items(draw, "m_vertexBuffers")
            if len(streams) != 1:
                continue
            vertex = vertex_buffers[value(streams[0], "m_hBuffer")]
            index_buffer = index_buffers[value(field(draw, "m_indexBuffer"), "m_hBuffer")]
            if foil_vertex_format(vertex) is None or value(index_buffer, "m_nElementSizeInBytes") not in (2, 4):
                continue
            # Body draws avoid eye, face, and static UI swaps where possible.
            morph = optional_value(mesh, "m_nMorphBlock", -1) >= 0
            face = bool(re.search(r"head|face", name, re.I))
            seasonal = bool(re.search(r"winter|xmas|ui|holiday|sleep|ragdoll", name, re.I))
            rank = (-lods[index].bit_count(), seasonal, morph, face, -value(draw, "m_nVertexCount"), name, offset)
            candidates.append((rank, name, lods[index], offset))

    selected = {}
    uncovered = required
    for _, name, mask, draw_index in sorted(candidates):
        if mask & uncovered and not mask & (required ^ uncovered):
            selected[name] = (mask, draw_index)
            uncovered &= ~mask
    if uncovered:
        raise ValueError(f"Default mesh has no compatible draw at LOD mask {uncovered:#x}")
    return selected


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("inventory", "stock", "fits", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--hero", action="append", help="Build only these hero symbols")
    parser.add_argument("--signature-fits", type=Path, help="Root of the separately sculpted hat GLBs")
    parser.add_argument("--rem-model", type=Path, help="Include Rem's compiled folded nightcap")
    parser.add_argument("--meshopt-decoder", type=Path, help="Path to meshoptimizer's meshopt_decoder.mjs")
    parser.add_argument("--cap", type=Path, default=MODULE / ".local/prototype/foil_single.glb",
                        help="Shared source cap for the companion fits")
    args = parser.parse_args()
    if args.output.resolve() == args.stock.resolve():
        parser.error("output must be separate from the stock model directory")
    heroes = json.loads(args.inventory.read_text(encoding="utf-8"))
    sculpted_heroes = SIGNATURE_MODELS.keys() | HEAD_SCULPTS.keys() | {"hero_viper"}
    default_heroes = {hero["hero"] for hero in heroes} - sculpted_heroes - {"hero_familiar"}
    if args.signature_fits:
        default_heroes.update(sculpted_heroes)
    if args.rem_model:
        default_heroes.add("hero_familiar")
    selected = set(args.hero) if args.hero else default_heroes
    report = {}
    for entry in heroes:
        hero = entry["hero"]
        if hero not in selected:
            continue
        try:
            stock = (args.stock / entry["model"]).read_bytes()
            if hero == "hero_familiar":
                if not args.rem_model:
                    raise ValueError("Rem needs --rem-model")
                model = args.rem_model.read_bytes()
                report[hero] = {"stock_sha256": hashlib.sha256(stock).hexdigest(), "existing_cap": True}
            elif hero == "hero_viper":
                if not args.signature_fits:
                    raise ValueError("Custom hats need --signature-fits")
                hat = read_hat(args.signature_fits / "vyper/foil_single_vyper.glb")
                model = patch_model(stock, hat)
                report[hero] = {"stock_sha256": VYPER_STOCK_SHA256, "bones": ["head"], "meshes": VYPER_LODS}
            elif hero in SIGNATURE_MODELS:
                if not args.signature_fits:
                    raise ValueError("Custom hats need --signature-fits")
                base, material, sources = SIGNATURE_MODELS[hero]
                hats = {bone: read_hat(args.signature_fits / source) for bone, source in sources.items()}
                masks = {base + suffix: 1 << index for index, suffix in enumerate(("", "_lod1", "_lod2", "_lod3"))}
                model = patch_hats(stock, hats, masks, material)
                report[hero] = {"stock_sha256": hashlib.sha256(stock).hexdigest(), "bones": list(hats), "meshes": masks}
            else:
                if hero in HEAD_SCULPTS:
                    if not args.signature_fits:
                        raise ValueError("Custom hats need --signature-fits")
                    fit = cap_path(args.signature_fits, HEAD_SCULPTS[hero])
                    bone = "head"
                else:
                    fit = args.fits / hero / "foil.glb"
                    bone = fit.with_name("bone.txt").read_text(encoding="utf-8").strip()
                routes = choose_draw(stock, bone)
                if hero == "hero_chessmaster":
                    picker = choose_draw(stock, bone, "head_@1_#&heropicker_head")
                    routes.update(picker)
                masks = {mesh: mask for mesh, (mask, _) in routes.items()}
                draws = {mesh: draw for mesh, (_, draw) in routes.items()}
                model = patch_hats(stock, {bone: read_hat(fit)}, masks, draws)
                report[hero] = {"stock_sha256": hashlib.sha256(stock).hexdigest(), "bones": [bone], "meshes": routes}
            model, removal_report = suppress(hero, model, args.meshopt_decoder)
            model, companion_report = patch_companions(hero, model, args.stock, args.output, args.cap)
            if removal_report:
                report[hero]["removed"] = removal_report
            if companion_report:
                report[hero]["companions"] = companion_report
            output = args.output / entry["model"]
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_bytes(model)
            print(f"{hero}  {len(model)} bytes", flush=True)
        except (OSError, KeyError, ValueError) as exc:
            report[hero] = {"error": str(exc)}
            print(f"{hero}: {exc}", flush=True)
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "models.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if selected != report.keys() or any("error" in result for result in report.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
