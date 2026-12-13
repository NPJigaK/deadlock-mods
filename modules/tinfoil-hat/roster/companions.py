"""Fit the shared cap to stock companion meshes, preserving their visibility groups."""

import hashlib
import math
from typing import NamedTuple


HELPER = "models/abilities/familiar/familiar_helper_npc.vmdl_c"
GHOUL = "models/heroes_wip/necro/necro_shambler.vmdl_c"
RAT = "models/heroes_wip/ratking/ratking_minion.vmdl_c"

# The attached helper is an invisible camera dummy. Only the NPC wears a cap.
EXTRA_MODELS = {
    "hero_familiar": (HELPER,),
    "hero_necro": (GHOUL,),
    "hero_ratking": (RAT,),
}


class Fit(NamedTuple):
    """Opening center in glTF meters, uniform scale and pitch around glTF X."""

    center: tuple[float, float, float]
    scale: float
    pitch: float = 0

    def place(self, source):
        positions, normals, uv, tangents, indices = source
        angle = math.radians(self.pitch)
        c, s = math.cos(angle), math.sin(angle)

        def rotate(x, y, z):
            return x, c * y - s * z, s * y + c * z

        points = [tuple(offset + self.scale * v for offset, v in zip(self.center, rotate(*p))) for p in positions]
        return (points, [rotate(*n) for n in normals], uv,
                [(*rotate(x, y, z), sign) for x, y, z, sign in tangents], indices)


class Mount(NamedTuple):
    bone: str
    meshes: tuple[str, ...]
    lods: int
    fit: Fit
    material: str | int = 0
    replace: bool = False

    def masks(self):
        if self.lods == 1:
            return {name: 0xff for name in self.meshes}
        return {name + (f"_lod{i}" if i else ""): 1 << i for name in self.meshes for i in range(self.lods)}


# All three riders and the independently spawned rat use the same bind pose.
RAT_FIT = Fit((0, .276, .161), .26, -10)
EMBEDDED = {
    "hero_baba": (
        Mount("pidge_torso_3", ("baba_pidge_folded_model", "baba_pidge_model"), 4,
              Fit((0, .409, .046), .41, -3)),
    ),
    "hero_nano": (Mount("cat_head", ("cat_v2",), 3, Fit((.1699, 2.148, .269), .70, -13)),),
    "hero_ratking": tuple(
        Mount(f"minion{i}_head", (f"ratking_minion{i}_model",), 4, RAT_FIT) for i in range(3)
    ),
}
STANDALONE = {
    # Replace the seasonal cap draw. Its hat_0 bounces clear of the head
    # in the run cycle, so follow the skull's squash and stretch instead.
    HELPER: Mount("inner_cog_scale", ("unnamed_1",), 1, Fit((0, .25, .001), .89),
                  "models/abilities/familiar/materials/helper_hat_xmas.vmat", replace=True),
    GHOUL: Mount("head", ("necro_shambler",), 1, Fit((0, 2.434, -.024), 1.12),
                 "models/heroes_wip/necro/materials/necro_shambler.vmat"),
    RAT: Mount("minion0_head", ("ratking_minion",), 3, RAT_FIT),
}


def patch_companions(hero, model, stock_root, output_root, cap_path):
    """Patch a compiled hero in memory and stage its separate NPC overrides."""
    if hero not in EMBEDDED and hero not in EXTRA_MODELS:
        return model, {}

    # compile_models sets up the shared Source 2 tools. Inventory and packaging
    # only need EXTRA_MODELS and can import this module without loading them.
    from compiled_model import patch_hats, read_hat

    source = read_hat(cap_path)
    report = {}

    def patch(data, mount):
        masks = mount.masks()
        template = mount.material
        if isinstance(template, int):
            template = dict.fromkeys(masks, template)
        return patch_hats(data, {mount.bone: mount.fit.place(source)}, masks, template,
                          replace_template=mount.replace)

    for mount in EMBEDDED.get(hero, ()):
        model = patch(model, mount)
        report[mount.bone] = {"meshes": mount.masks()}

    for path in EXTRA_MODELS.get(hero, ()):
        mount = STANDALONE[path]
        stock = (stock_root / path).read_bytes()
        result = patch(stock, mount)
        destination = output_root / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(result)
        report[path] = {"stock_sha256": hashlib.sha256(stock).hexdigest(),
                        "bone": mount.bone, "meshes": mount.masks()}
    return model, report
