# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Preview Rem's folded foil nightcap on the stock rig in build 27334807."""
import argparse
from functools import cache
from pathlib import Path
import sys


MODULE = Path(__file__).resolve().parents[1]
OUT = MODULE / '.local' / 'rem' / 'steam-build-27334807'


def foil_uv(position, stock_uv, seasonal):
    """Keep the stock UV islands and their orientation on the animated cap.

    Only the seasonal trim and pom-pom (helper_hat_xmas) use a different
    atlas. The two crowns share the ordinary clothes unwrap. Uniform scales
    match the two atlases at about 2.35 repeats per metre. Centre them near
    zero before packing as half floats to preserve precision along the seams.
    """
    u, v = stock_uv
    if seasonal:
        return (u - .5) * 1.92, (v - .5) * 1.92
    return (u - .17) * 4.6, (v - .75) * 4.6


def preview(source, motion=False):
    # The model patcher also imports foil_uv on stock Python without the
    # renderer dependencies.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(MODULE))
    import numpy as np
    from PIL import Image, ImageDraw
    from scipy.spatial.transform import Rotation, Slerp
    from rem.foil_geometry import foil_frame, foil_position
    from vyper import fit
    from vyper.build_material import foil_maps

    class Rem(fit.Reference):
        def geometry(self):
            yield from self.body

    ref = Rem(source)
    skin, = ref.doc['skins']
    joints = [ref.doc['nodes'][i]['name'] for i in skin['joints']]
    hat = [joints.index(name) for name in ('hat', 'hat_flop_0', 'hat_flop_1')]
    meshes = {mesh['name']: mesh for mesh in ref.doc['meshes']}
    _, _, material, normal = fit.preview.read(fit.CAP)
    pbr = material['pbrMetallicRoughness']
    normal, _ = foil_maps(normal, material['normalTexture']['scale'], pbr['baseColorFactor'][:3])
    material['normalTexture']['scale'] = 1.0
    pbr['roughnessFactor'] = .17

    def winding(coords, faces):
        triangles = coords.astype('f4')[faces.reshape(-1, 3)]
        return np.sign(np.linalg.det(triangles[:, 1:] - triangles[:, :1]))

    @cache
    def fold_vertex(position, normal, tangent, trim):
        folded = foil_position(position, trim)
        if folded != position:
            normal, tangent = foil_frame(position, normal, tangent, trim)
        return (*folded, *normal, *tangent[:3])

    def assemble(clothes, expected, joint_matrices=None):
        # Identify the cap independently of the mesh's material boundaries.
        # All three variants have the same hat joints in the bind pose.
        ref.body = []
        vertices, indices = [], []
        for part in ('head', 'familiar', clothes):
            for primitive in meshes['familiar_wip.' + part]['primitives']:
                attrs = primitive['attributes']
                pos, norm, uv = (ref.accessor(attrs[key]) for key in ('POSITION', 'NORMAL', 'TEXCOORD_0'))
                faces = ref.accessor(primitive['indices']).reshape(-1, 3)
                index = primitive['material']
                bones = ref.accessor(attrs['JOINTS_0'])
                weights = ref.accessor(attrs['WEIGHTS_0'])
                if 'JOINTS_1' in attrs:
                    bones = np.hstack((bones, ref.accessor(attrs['JOINTS_1'])))
                    weights = np.hstack((weights, ref.accessor(attrs['WEIGHTS_1'])))
                tangents = ref.accessor(attrs['TANGENT'])
                if part == clothes:
                    on_hat = np.isin(bones, hat)
                    mask = (np.where(on_hat, weights, 0).sum(1) > .999)[faces].all(1)
                    if mask.any():
                        ids, local = np.unique(faces[mask].ravel(), return_inverse=True)
                        trim = ref.doc['materials'][index]['name'] == 'helper_hat_xmas'
                        mapped = np.array([foil_uv(pos[i], uv[i], trim) for i in ids], dtype='f2')
                        if not np.array_equal(winding(uv[ids], local), winding(mapped, local)):
                            raise ValueError(f'Half-float UVs changed triangle orientation in {clothes}')
                        # Keep bind-space offsets and the stock skin weights together.
                        folded = np.array([fold_vertex(tuple(pos[i]), tuple(norm[i]), tuple(tangents[i]), trim)
                                           for i in ids])
                        pos, norm, tangents = pos.copy(), norm.copy(), tangents.copy()
                        pos[ids], norm[ids], tangents[ids, :3] = np.hsplit(folded, 3)
                if joint_matrices is not None:
                    weights = weights / weights.sum(axis=1, keepdims=True).clip(min=1e-8)
                    matrices = np.einsum('ni,nijk->njk', weights, joint_matrices[bones])
                    rotation = matrices[:, :3, :3]
                    pos = np.einsum('nij,nj->ni', rotation, pos) + matrices[:, :3, 3]
                    norm = np.einsum('nij,nj->ni', rotation, norm)
                    tangent_xyz = np.einsum('nij,nj->ni', rotation, tangents[:, :3])
                    tangents = np.column_stack((tangent_xyz, tangents[:, 3]))
                if part == clothes and mask.any():
                    indices.append(local + sum(map(len, vertices)))
                    vertices.append(np.hstack((pos[ids], norm[ids], mapped, tangents[ids])))
                    faces = faces[~mask]
                if len(faces):
                    ref.body.append((index, np.hstack((pos, norm, uv)).astype('f4'), faces.astype('u4')))
        if sum(map(len, indices)) != expected * 3:
            raise ValueError(f'Expected {expected} nightcap triangles for {clothes}')
        return np.vstack(vertices).astype('f4'), np.concatenate(indices).astype('u2'), material, normal

    def pose(animation, fraction):
        nodes = [dict(node) for node in ref.doc['nodes']]
        duration = max(ref.accessor(entry['input'])[-1, 0] for entry in animation['samplers'])
        for channel in animation['channels']:
            target = channel['target']
            key = target['path']
            if key not in ('translation', 'rotation', 'scale'):
                continue
            sampler = animation['samplers'][channel['sampler']]
            if sampler.get('interpolation', 'LINEAR') != 'LINEAR':
                raise ValueError('Expected linear glTF channels')
            times = ref.accessor(sampler['input']).ravel()
            frames = ref.accessor(sampler['output'])
            time = np.clip(duration * fraction, times[0], times[-1])
            if len(times) == 1:
                output = frames[0]
            elif key == 'rotation':
                output = Slerp(times, Rotation.from_quat(frames))(time).as_quat()
            else:
                output = [np.interp(time, times, axis) for axis in frames.T]
            nodes[target['node']][key] = output

        world = {}

        def walk(index, parent):
            world[index] = parent @ fit.trs(nodes[index])
            for child in nodes[index].get('children', []):
                walk(child, world[index])

        for root in ref.doc['scenes'][ref.doc.get('scene', 0)]['nodes']:
            walk(root, np.eye(4))
        joints_world = np.array([world[node] for node in skin['joints']])
        bind = ref.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        return joints_world @ bind

    variants = (('8inf_clothes_nosim', 3412), ('clothes', 3718))
    OUT.mkdir(exist_ok=True, parents=True)
    if motion:
        cases = (
            ('Idle', 'weapon_stand_idle', .25),
            ('Run', 'weapon_run_n', .45),
            ('Jump', 'jump_ground', .55),
            ('Crouch cast', 'ability_crouch_cast', .65),
            ('Nap loop', 'ability_naptime_loop', .50),
            ('Nap exit', 'ability_naptime_exit', .70),
        )
        animations = {entry['name']: entry for entry in ref.doc['animations']}
        tile, title = 300, 28
        sheet = Image.new('RGB', (len(cases) * tile, title + 2 * tile), (20, 25, 31))
        labels = ImageDraw.Draw(sheet)
        for column, (label, name, fraction) in enumerate(cases):
            matrices = pose(animations[f'models/heroes_wip/familiar/clips/{name}'], fraction)
            focus = (matrices[joints.index('head')] @ [0, 1.335, 0, 1])[:3]
            labels.text((column * tile + tile // 2, title // 2), label, anchor='mm', fill='white')
            for row, data in enumerate(variants):
                foil = assemble(*data, joint_matrices=matrices)
                still = fit.render(ref, np.eye(4), [(26, 8)], focus, .95, (tile, tile), foil_data=foil)
                sheet.paste(still, (column * tile, title + row * tile))
        sheet.save(OUT / 'motion-preview.png')
        return

    views = [(0, 2), (48, 8), (158, 24)]
    tile = 560
    sheet = Image.new('RGB', (len(views) * tile, 2 * tile))
    assemble('8inf_clothes_no_shirt', 3412)
    for row, data in enumerate(variants):
        foil = assemble(*data)
        strip = fit.render(ref, np.eye(4), views, (0, 1.335, 0), .91, (tile, tile), foil_data=foil)
        sheet.paste(strip, (0, row * tile))
    sheet.save(OUT / 'fit-preview.png')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Stock familiar_wip GLB in bind pose')
    parser.add_argument('--motion', action='store_true', help='Render gameplay poses from an animation-enabled GLB')
    args = parser.parse_args()
    preview(args.reference, args.motion)
