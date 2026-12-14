# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Place two copies of the shared cap on the stock Mo & Krill bind pose."""
import argparse
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE))
from vyper import fit

BUILD = '27334807'
OUT = MODULE / '.local' / 'mo-krill' / f'steam-build-{BUILD}'
PARTS = {'mo': ('digger.body', 'digger.hat'), 'krill': ('digger.rider',)}
# glTF metres, +Y up, +Z forward. The comparison build wraps Mo's visor.
# The roster replaces the visor and tucks Krill's crown under his brim.
HATS = {
    'mo': ('head', (0, 2.00032, .61507), fit.placement((-.005, 2.160, .790), (25, 0, 1), 2.29)),
    'krill': ('rider_head', (0, 1.05767, .64006), fit.placement((.003, 1.228, .600), (3, 0, 1), .72)),
}
ROSTER_HATS = {
    'mo': fit.placement((0, 2.080, .717), (26, 0, 1), 2.51),
    'krill': fit.placement((.003, 1.192, .625), (3, 0, 1), .882),
}


class Digger(fit.Reference):
    def __init__(self, source, replace_mo_hat):
        super().__init__(source)
        if len(self.doc.get('skins', [])) != 1:
            raise ValueError('Expected a single Mo & Krill skin')
        skin = self.doc['skins'][0]
        nodes = self.doc['nodes']
        self.parts_by_wearer = PARTS | {'mo': ('digger.body',)} if replace_mo_hat else PARTS
        self.parts = {}
        for name in self.parts_by_wearer['mo'] + self.parts_by_wearer['krill']:
            parts = [nodes[i] for i in self.world if nodes[i].get('name') == name]
            if len(parts) != 1 or parts[0].get('skin') != 0:
                raise ValueError(f'Expected {name} on the shared skin')
            self.parts[name] = self.doc['meshes'][parts[0]['mesh']]

        # In this export the weighted bind transforms cancel for the entire
        # skeleton, so unposed vertex attributes already use world coordinates.
        joints = skin['joints']
        bind = np.stack([self.world[i] for i in joints])
        inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        if not np.allclose(bind @ inverse, np.eye(4), atol=1e-5, rtol=0):
            raise ValueError('Expected the original bind pose')
        self.heads = {}
        for wearer, (bone, expected, _) in HATS.items():
            matches = [i for i in joints if nodes[i].get('name') == bone]
            if len(matches) != 1:
                raise ValueError(f'Expected exactly one {bone} joint')
            head = matches[0]
            if not np.allclose(self.world[head][:3, 3], expected, atol=1e-5, rtol=0):
                raise ValueError(f'Unexpected bind position of {bone} for Steam build {BUILD}')
            self.heads[wearer] = (head, joints.index(head))

    def geometry(self):
        # Krill stands below Mo in bind pose. Isolate them by mesh for the
        # two rows of the contact sheet without changing either transform.
        for name in self.parts_by_wearer[self.wearer]:
            for prim in self.parts[name]['primitives']:
                attrs = prim['attributes']
                data = [self.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
                yield prim['material'], np.hstack(data).astype('f4'), self.accessor(prim['indices']).astype('u4')


def save_cap(wearer, matrix):
    # Only change the root node. Keep the entire binary chunk byte-for-byte.
    raw = fit.CAP.read_bytes()
    size, = struct.unpack_from('<I', raw, 12)
    doc = json.loads(raw[20:20 + size])
    node, = doc['nodes']
    if set(node) != {'mesh', 'name'} or len(doc['meshes']) != 1:
        raise ValueError('Expected the unplaced single-tip prototype')
    target = OUT / f'foil_single_{wearer}.glb'
    node.update(name=target.stem, matrix=matrix.T.ravel().tolist())
    meta = json.dumps(doc, separators=(',', ':')).encode('utf8')
    meta += b' ' * (-len(meta) % 4)
    tail = raw[20 + size:]
    header = struct.pack('<4sIII4s', b'glTF', 2, 20 + len(meta) + len(tail), len(meta), b'JSON')
    target.write_bytes(header + meta + tail)
    placed = fit.Reference(target).world[0]
    if not np.array_equal(placed, matrix):
        raise ValueError(f'Failed to round-trip {target.name}')
    return target.name, placed


def preview(ref, placed):
    views = [(0, 2), (28, 7), (90, 0), (150, 30)]
    crops = {'mo': ((0, 2.146, .80), 1.12), 'krill': ((0, 1.173, .635), .55)}
    tile = 560
    sheet = Image.new('RGB', (tile * len(views), 2 * tile))
    for row, (wearer, (focus, span)) in enumerate(crops.items()):
        ref.wearer = wearer
        strip = fit.render(ref, placed[wearer], views, focus, span, (tile, tile))
        sheet.paste(strip, (0, row * tile))
    sheet.save(OUT / 'fit-preview.png')

    # Match Mo's framing in metres to compare silhouettes at a smaller size.
    width = 180
    scale = Image.new('RGB', (width * len(views), 2 * width))
    mo = sheet.crop((0, 0, sheet.width, tile))
    scale.paste(mo.resize((scale.width, width), Image.Resampling.LANCZOS), (0, 0))
    ref.wearer = 'krill'
    rider = fit.render(ref, placed['krill'], views, (0, .95, .61), crops['mo'][1], (tile, tile))
    scale.paste(rider.resize((scale.width, width), Image.Resampling.LANCZOS), (0, width))
    scale.save(OUT / 'fit-scale.png')


def main(source, render_preview=True, replace_mo_hat=False):
    ref = Digger(source, replace_mo_hat)
    OUT.mkdir(parents=True, exist_ok=True)
    info = dict(
        reference=dict(build_id=BUILD, model='models/heroes_staging/digger/digger.vmdl_c',
                       exporter=ref.doc['asset']['generator'], skin=0),
        cap='../../prototype/foil_single.glb',
        coordinates='glTF metres, right handed, +Y up, +Z forward. Origin at centre of opening.',
        matrices='Row arrays multiplying column vectors. world(t) = head_world(t) @ hat_to_head.',
        hats={})
    placed = {}
    for wearer, (bone, _, matrix) in HATS.items():
        filename_key = wearer
        if replace_mo_hat:
            matrix = ROSTER_HATS[wearer]
            filename_key = f'{wearer}_roster'
        node, joint = ref.heads[wearer]
        bind = ref.world[node]
        local = np.linalg.solve(bind, matrix)
        filename, placed[wearer] = save_cap(filename_key, matrix)
        info['hats'][wearer] = dict(file=filename, bone=bone, node=node, joint_index=joint,
                                    hat_to_world=fit.describe(matrix), hat_to_head=fit.describe(local),
                                    head_to_world_bind=fit.describe(bind))
        print(filename, bone, 'skin joint', joint, 'local origin (m)', local[:3, 3])
    report = 'roster-fit.json' if replace_mo_hat else 'fit.json'
    (OUT / report).write_text(json.dumps(info, indent=2) + '\n', encoding='utf8')
    if render_preview:
        preview(ref, placed)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Stock digger GLB in bind pose')
    parser.add_argument('--no-preview', action='store_true', help='Only write JSON and the standalone hats')
    parser.add_argument('--replace-mo-hat', action='store_true', help="Fit both roster hats with Mo's visor removed and Krill's hair tucked")
    args = parser.parse_args()
    main(args.reference, not args.no_preview, args.replace_mo_hat)
