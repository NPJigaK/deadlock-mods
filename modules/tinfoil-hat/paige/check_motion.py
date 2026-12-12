# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Check the fitted cap against Paige's tied hair in an animated stock GLB."""
import argparse
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from paige.fit import NAME, OUT, Paige, fit


def hair_poses(ref, bones, clip):
    tracks = {}
    for channel in clip['channels']:
        target = channel['target']
        if target['node'] not in bones:
            continue
        sampler = clip['samplers'][channel['sampler']]
        if sampler.get('interpolation', 'LINEAR') != 'LINEAR' or target['path'] == 'scale':
            raise ValueError('Expected linear rotation and translation tracks')
        tracks[target['node'], target['path']] = (ref.accessor(sampler['input']).ravel(),
                                                  ref.accessor(sampler['output']))
    # Delta clips with near-zero root offsets need a base animation.
    if np.linalg.norm(tracks[bones[0], 'translation'][1][0]) < .15:
        return None
    keys = np.unique(np.concatenate([t for t, _ in tracks.values()]))
    times = np.unique(np.r_[keys, np.linspace(keys[:-1], keys[1:], 5).ravel()])
    transforms = []
    for bone in bones:
        local = np.repeat(np.eye(4)[None], len(times), axis=0)
        t, xyz = tracks[bone, 'translation']
        local[:, :3, 3] = np.stack([np.interp(times, t, axis) for axis in xyz.T], axis=1)
        t, quats = tracks[bone, 'rotation']
        rotation = Rotation.from_quat(quats)
        if len(t) > 1:
            rotation = Slerp(t, rotation)(np.clip(times, t[0], t[-1]))
        local[:, :3, :3] = rotation.as_matrix()
        transforms.append(local)
    return transforms


def check(source):
    ref = Paige(source)
    skin, = ref.doc['skins']
    nodes = ref.doc['nodes']
    ids = {nodes[i]['name']: i for i in skin['joints']}
    head, root, tip = (ids[name] for name in ('head', 'hair_0', 'hair_1'))
    if root not in nodes[head]['children'] or tip not in nodes[root]['children']:
        raise ValueError('Expected both hair bones in a chain under head')
    hair = ref.parts[2]
    tri = ref.accessor(hair['indices']).reshape(-1, 3)
    attrs = hair['attributes']
    joints = ref.accessor(attrs['JOINTS_0'])
    weights = ref.accessor(attrs['WEIGHTS_0'])
    weights = weights / weights.sum(1, keepdims=True).clip(min=1e-8)
    blend = np.stack([(weights * (joints == skin['joints'].index(b))).sum(1)
                      for b in (head, root, tip)])
    moving = blend[0, tri] < .999
    if (moving.any(1) != moving.all(1)).any() or not np.allclose(blend[:, tri].sum(0), 1):
        raise ValueError('Expected a separate tied hair mesh driven only by head and hair bones')
    tied = np.unique(tri[moving])
    pos = ref.accessor(attrs['POSITION'])[tied].astype(float)
    cap = fit.Reference(OUT / f'{NAME}.glb').accessor(0).astype(float)
    # A positive projection gap separates entire triangles, including their
    # interiors. Also try tilted axes when the tie swings under the rim.
    angles = np.deg2rad(np.arange(0, 91, 2))
    axes = np.stack([np.sin(angles), np.cos(angles)])
    limit = (cap[:, 1:] @ axes).min(0)
    count = samples = 0
    minimum = np.inf
    for clip in ref.doc['animations']:
        transforms = hair_poses(ref, (root, tip), clip)
        if transforms is None:
            continue
        count += 1
        # Both surfaces follow head, so factor out its animation.
        parent = ref.world[head]
        points = pos * blend[0, tied, None]
        for k, bone in enumerate((root, tip)):
            parent = parent @ transforms[k]
            pose = parent @ np.linalg.inv(ref.world[bone])
            points = points + blend[k+1, tied, None] * (
                pos @ pose[:, :3, :3].transpose(0, 2, 1) + pose[:, None, :3, 3])
        for frame in points:
            samples += 1
            gap = limit[0] - frame[:, 2].max()
            if gap < .012:
                gap = (limit - (frame[:, 1:] @ axes).max(0)).max()
            if gap <= 0:
                raise ValueError(f"Could not separate tied hair from foil in {clip['name']}")
            minimum = min(minimum, gap)
    if not samples:
        raise ValueError('Expected animated stock hair tracks')
    print(f'{count} clips, {samples} samples, minimum projection gap {1000*minimum:.2f} mm')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Export bookworm with --gltf_export_animations')
    check(parser.parse_args().reference)
