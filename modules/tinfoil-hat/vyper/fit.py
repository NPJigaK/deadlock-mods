# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Fit the original single foil cap to the local reference GLB, in bind pose."""
import argparse
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation
from PIL import Image

MODULE = Path(__file__).resolve().parents[1]
OUT = MODULE / '.local' / 'vyper'
CAP = MODULE / '.local' / 'prototype' / 'foil_single.glb'
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE / 'prototype'))
import preview


def trs(node):
    if 'matrix' in node:
        return np.asarray(node['matrix']).reshape(4, 4).T
    mat = np.eye(4)
    mat[:3, :3] = Rotation.from_quat(node.get('rotation', [0, 0, 0, 1])).as_matrix()
    mat[:3, :3] *= np.array(node.get('scale', [1, 1, 1]))[None, :]
    mat[:3, 3] = node.get('translation', [0, 0, 0])
    return mat


class Reference:
    """Read only the local reference's bind transforms and visible geometry."""
    def __init__(self, path):
        self.folder = path.parent
        raw = path.read_bytes()
        magic, version, total, size, tag = struct.unpack_from('<4sIII4s', raw)
        assert (magic, version, total, tag) == (b'glTF', 2, len(raw), b'JSON')
        self.doc = doc = json.loads(raw[20:20 + size])
        self.blob = memoryview(raw)[28 + size:]
        self.world = {}

        def walk(i, parent):
            node = doc['nodes'][i]
            self.world[i] = parent @ trs(node)
            for c in node.get('children', []):
                walk(c, self.world[i])

        for root in doc['scenes'][doc.get('scene', 0)]['nodes']:
            walk(root, np.eye(4))

    def view(self, i):
        item = self.doc['bufferViews'][i]
        start = item.get('byteOffset', 0)
        return self.blob[start:start + item['byteLength']]

    def accessor(self, i):
        acc = self.doc['accessors'][i]
        dtype = np.dtype({5120:'i1', 5121:'u1', 5122:'<i2', 5123:'<u2', 5125:'<u4', 5126:'<f4'}[acc['componentType']])
        k = {'SCALAR':1, 'VEC2':2, 'VEC3':3, 'VEC4':4, 'MAT4':16}[acc['type']]
        v = acc['bufferView']
        stride = self.doc['bufferViews'][v].get('byteStride', k*dtype.itemsize)
        a = np.ndarray((acc['count'], k), dtype, self.view(v),
                       offset=acc.get('byteOffset', 0), strides=(stride, dtype.itemsize))
        if acc.get('normalized', False):
            a = np.maximum(-1., a.astype('f4') / np.iinfo(dtype).max)
        return a

    def image(self, texture):
        img = self.doc['images'][self.doc['textures'][texture]['source']]
        src = self.folder / Path(img['uri']).name if 'uri' in img else io.BytesIO(self.view(img['bufferView']))
        return Image.open(src).convert('RGBA')

    def geometry(self):
        for i, transform in self.world.items():
            node = self.doc['nodes'][i]
            if node.get('name') != 'viper.viper':
                continue
            mesh = self.doc['meshes'][node['mesh']]
            for prim in mesh['primitives']:
                attrib = prim['attributes']
                p = self.accessor(attrib['POSITION'])
                n = self.accessor(attrib['NORMAL'])
                uv = self.accessor(attrib['TEXCOORD_0']) if 'TEXCOORD_0' in attrib else np.zeros((len(p),2))
                if 'skin' in node:
                    skin = self.doc['skins'][node['skin']]
                    joints = np.stack([self.world[j] for j in skin['joints']])
                    ibm = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
                    weights = self.accessor(attrib['WEIGHTS_0'])
                    w = weights / np.maximum(1e-8, weights.sum(1,keepdims=True))
                    bones = self.accessor(attrib['JOINTS_0'])
                    m = np.einsum('ni,nijk->njk', w, (joints @ ibm)[bones])
                    p = np.einsum('nij,nj->ni', m[:,:3,:3], p) + m[:,:3,3]
                    n = np.einsum('nij,nj->ni', m[:,:3,:3], n)
                else:
                    p = p @ transform[:3,:3].T + transform[:3,3]
                    n = n @ np.linalg.inv(transform[:3,:3])
                n = n / np.maximum(1e-8, np.linalg.norm(n,axis=1,keepdims=True))
                yield prim.get('material'), np.hstack((p,n,uv)).astype('f4'), self.accessor(prim['indices']).astype('u4')

# Shared camera for the reference and foil in the local fit preview.
BODY_VERT = """#version 330
uniform mat4 camera;
uniform mat3 eye;
in vec3 pos, normal;
in vec2 tex;
out vec3 n;
out vec2 uv;
void main() {
    gl_Position = camera * vec4(pos, 1.);
    n = eye * normal;
    uv = tex;
}"""
BODY_FRAG = """#version 330
uniform sampler2D albedo;
in vec3 n;
in vec2 uv;
out vec4 color;
void main(){
    vec3 nn = normalize(n);
    vec3 base = texture(albedo,uv).rgb;
    float key = dot(nn,normalize(vec3(-.58,.75,.68)));
    float rim = max(0.,dot(nn,normalize(vec3(.6,.5,-.6))));
    float fill = max(0.,dot(nn,normalize(vec3(.65,.2,.8))));
    vec3 light = vec3(.57,.61,.67) + vec3(.64,.60,.54)*smoothstep(-.4,.95,key)
        + vec3(.16,.20,.24)*fill;
    color = vec4(base*light + vec3(.26,.30,.38)*rim*rim, 1.);
}"""


def render(ref, hat, views, focus, width, size=(850, 900), *, foil_data=None):
    import moderngl as gl
    ctx = gl.create_standalone_context()
    stage = ctx.program(vertex_shader=BODY_VERT, fragment_shader=BODY_FRAG)
    items = []
    for i, verts, indices in ref.geometry():
        pbr = ref.doc['materials'][i]['pbrMetallicRoughness']
        image = ref.image(pbr['baseColorTexture']['index'])
        tex = ctx.texture(image.size, 4, image.tobytes())
        tex.build_mipmaps()
        vao = ctx.vertex_array(stage, [(ctx.buffer(verts.tobytes()), '3f 3f 2f', 'pos', 'normal', 'tex')],
                               ctx.buffer(indices.tobytes()), index_element_size=4)
        items.append((vao, tex))
    stage['albedo'].value = 0
    if hat is not None:
        verts, indices, mat, image = preview.read(CAP) if foil_data is None else foil_data
        foil_vert = preview.VERT.replace('uniform mat3 view;', 'uniform mat3 view; uniform mat4 camera;')
        foil_vert = foil_vert[:foil_vert.index('gl_Position =')] + 'gl_Position = camera * vec4(pos, 1.); }'
        foil = ctx.program(vertex_shader=foil_vert, fragment_shader=preview.FRAG)
        cap = ctx.vertex_array(foil, [(ctx.buffer(verts.tobytes()),'3f 3f 2f 4f','pos','normal','tex','tangent')],
                               ctx.buffer(indices.tobytes()), index_element_size=2)
        pbr = mat['pbrMetallicRoughness']
        foil['tint'].value = tuple(pbr['baseColorFactor'][:3])
        foil['metallic'].value = pbr['metallicFactor']
        foil['roughness'].value = pbr['roughnessFactor']
        foil['reliefScale'].value = mat['normalTexture']['scale']
        foil['relief'].value = 0
        relief = ctx.texture(image.size, 3, image.tobytes())
        relief.build_mipmaps()
    full = tuple(x * 2 for x in size)
    surface, depth = ctx.texture(full, 4), ctx.depth_texture(full)
    depth.compare_func = ''
    fbo = ctx.framebuffer([surface], depth)
    post = ctx.program(vertex_shader="""#version 330
        void main(){gl_Position=vec4((gl_VertexID==1)?3.:-1.,(gl_VertexID==2)?3.:-1.,0.,1.);}""",
        fragment_shader=preview.POST.replace('*1.82;', '*4.0;').replace('1.35*occ','1.04*occ'))
    final = ctx.simple_framebuffer(full, components=4)
    quad = ctx.vertex_array(post, [])
    out = Image.new('RGB', (size[0]*len(views), size[1]))
    h,w = size[1],size[0]
    y,x = np.mgrid[:h,:w]
    glow = np.exp(-((x/w-.5)**2+(y/h-.4)**2)*3.)
    bg = Image.fromarray((np.array([19,24,29]) + glow[:,:,None] * [28,33,42]).astype('u1'))
    for j, (yaw, pitch) in enumerate(views):
        eye = Rotation.from_euler('yx', [-yaw, pitch], degrees=True).as_matrix()
        # The view points down the negative glTF Z axis. Keep +Y upward.
        cam = np.eye(4)
        cam[:3,:3] = np.diag([2/width, (2/width)*w/h, -1.25]) @ eye
        cam[:3,3] = -cam[:3,:3] @ np.asarray(focus)
        stage['camera'].write(cam.T.astype('f4').tobytes())
        stage['eye'].write(eye.T.astype('f4').tobytes())
        fbo.use()
        ctx.enable(gl.DEPTH_TEST)
        ctx.clear(0, 0, 0, 0)
        for vao, tex in items:
            tex.use(0)
            vao.render()
        if hat is not None:
            relief.use(0)
            foil['view'].write((eye @ hat[:3,:3]).T.astype('f4').tobytes())
            foil['camera'].write((cam @ hat).T.astype('f4').tobytes())
            cap.render()
        final.use()
        ctx.disable(gl.DEPTH_TEST)
        surface.use(0)
        depth.use(1)
        post['object'].value, post['depthmap'].value = 0, 1
        quad.render(vertices=3)
        frame = Image.frombytes('RGBA', full, final.read(components=4)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        frame = frame.resize(size, Image.Resampling.LANCZOS)
        page = bg.copy()
        page.paste(frame, (0,0), frame)
        out.paste(page,(j*w,0))
    ctx.release()
    return out


def placement(position, tilt, size):
    mat = np.eye(4)
    mat[:3,:3] = Rotation.from_euler('xyz', tilt, degrees=True).as_matrix() * size
    mat[:3,3] = position
    return mat


# The cap is slightly larger than the prototype and clears both eyebrows.
POSITION_M = [.003, 2.455, .276]
TILT_XYZ_DEG = [-6, 0, 2]
SCALE = 1.14


def describe(m):
    scale = float(np.linalg.norm(m[:3, 0]))
    rotation = Rotation.from_matrix(m[:3,:3] / scale)
    return dict(matrix_rows=m.tolist(), translation_m=m[:3,3].tolist(),
                rotation_xyzw=rotation.as_quat().tolist(), scale=scale)


def save_cap(matrix):
    # Preserve the approved vertex data, indices, and embedded normal map.
    # Only the cap node's placement and name change.
    raw = CAP.read_bytes()
    size, = struct.unpack_from('<I', raw, 12)
    doc = json.loads(raw[20:20+size])
    node, = doc['nodes']
    assert set(node) == {'mesh', 'name'} and len(doc['meshes']) == 1
    node['name'] = 'foil_single_vyper'
    node['matrix'] = matrix.T.ravel().tolist()
    meta = json.dumps(doc, separators=(',', ':')).encode('utf8')
    meta += b' ' * (-len(meta) % 4)
    tail = raw[20+size:]
    header = struct.pack('<4sIII4s', b'glTF', 2, 20+len(meta)+len(tail), len(meta), b'JSON')
    target = OUT / 'foil_single_vyper.glb'
    target.write_bytes(header + meta + tail)
    placed = Reference(target)
    assert np.allclose(placed.world[0], matrix, atol=1.e-7)
    return placed.world[0]


def main(source, render_preview=True):
    ref = Reference(source)
    skin = ref.doc['skins'][0]
    head, = [i for i in skin['joints'] if ref.doc['nodes'][i]['name'] == 'head']
    joint = skin['joints'].index(head)
    inverse = ref.accessor(skin['inverseBindMatrices'])[joint].reshape(4,4).T
    head_bind = ref.world[head]
    if not np.allclose(head_bind @ inverse, np.eye(4), atol=1.e-5):
        raise ValueError('Expected the reference in its original bind pose.')
    hat = placement(POSITION_M, TILT_XYZ_DEG, SCALE)
    local = np.linalg.solve(head_bind, hat)
    info = dict(
        reference=dict(build_id='27334807', model='models/heroes_staging/viper/viper.vmdl_c',
                       exporter=ref.doc['asset']['generator'], bone='head', node=head,
                       skin=0, joint_index=joint),
        cap='../prototype/foil_single.glb',
        coordinates='glTF, metres, right handed, +Y up, +Z forward. Hat origin at centre of nominal opening.',
        matrices='Row arrays multiplying column vectors. world(t) = head_world(t) @ hat_to_head.',
        world_rotation_degrees_extrinsic_xyz=TILT_XYZ_DEG,
        hat_to_world=describe(hat), hat_to_head=describe(local),
        head_to_world_bind=describe(head_bind))
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT/'fit.json').write_text(json.dumps(info, indent=2) + '\n', encoding='utf8')
    placed = save_cap(hat)
    if render_preview:
        render(ref, placed, [(25,7),(90,1),(161,25)], [0,2.385,.30],
               .768, (850,850)).save(OUT/'fit-preview.png')
    print('head', head, 'skin joint', joint, 'local origin (m)', local[:3,3])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Local stock Vyper GLB in bind pose')
    parser.add_argument('--no-preview', action='store_true', help='Only write JSON and the standalone hat')
    args = parser.parse_args()
    main(args.reference, not args.no_preview)
