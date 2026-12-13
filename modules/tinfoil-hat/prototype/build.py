# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow", "moderngl"]
# ///
"""Build two original, open-bottom foil caps. Run: uv run --python 3.12 build.py
Coordinates during sculpt: X right, Y back, Z up; exported glTF: X right, Y up, +Z front.
One sculpt unit = 110 mm. The local origin sits in the nominal opening plane.
"""
import argparse
import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import Delaunay

OUT = Path(__file__).resolve().parents[1] / '.local' / 'prototype'
SCALE = .110
N = 72
TAU = math.tau


def unit(a):
    return a / np.maximum(1.e-10, np.linalg.norm(a, axis=-1, keepdims=True))


def crinkles(size=1024):
    """A tileable height field of folded facets with patches of compressed detail."""
    rng = np.random.default_rng(493)
    y, x = np.mgrid[0:size, 0:size] / size
    grid = np.column_stack((x.ravel(), y.ravel()))
    offsets = np.array([(i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    def plates(count, smooth):
        pts = rng.random((count, 2))
        h = rng.normal(0., 1., count)
        mesh = Delaunay((pts + offsets[:,None,:]).reshape(-1, 2))
        tri = mesh.find_simplex(grid)
        m = mesh.transform[tri]
        w = np.einsum('ijk,ik->ij', m[:,:2,:], grid - m[:,2,:])
        w = np.column_stack((w, 1 - w.sum(axis=1)))
        v = np.sum(w * h[mesh.simplices[tri] % count], axis=1).reshape(x.shape)
        return gaussian_filter(v, smooth * size/768, mode='wrap')
    mask = np.clip(.55 + .88 * plates(26, 23), 0, 1)
    height = (1.68 * plates(205, 2.1) + (.37 + mask * .79) * abs(plates(510, 1.4))
              + (.23 + mask*.55)*plates(1400, .95)
              + (.105 + mask*.285)*plates(7200, .72))
    height *= size/768
    d = [(np.roll(height, 1, axis) - np.roll(height, -1, axis)) / 2 for axis in (1,0)]
    normals = unit(np.stack((d[0], d[1], np.ones_like(x)), axis=-1))
    data = io.BytesIO()
    Image.fromarray(np.rint((normals + 1) * 127.5).astype('u1')).save(data, 'PNG')
    return data.getvalue()


def polar(t):
    return np.column_stack((np.cos(t), np.sin(t)))


def sculpt(twin):
    rng = np.random.default_rng(321 if twin else 123)
    points, faces, corners = [], [], []
    def ring(xy, z):
        start = len(points)
        points.extend(np.column_stack((xy, np.broadcast_to(z, len(xy)))))
        return np.arange(start, len(points))
    def stitch(a, b, v0, v1, turns=3):
        count = len(a)
        for i in range(count):
            j = (i + 1) % count
            quad = [a[i], a[j], b[j], b[i]]
            u, s = i * turns / count, (i+1) * turns / count
            uv = [(u,v0), (s,v0), (s,v1), (u,v1)]
            choices = ((0,1,2), (0,2,3)) if rng.random() < .5 else ((0,1,3), (1,2,3))
            for f in choices:
                if len(set(quad[k] for k in f)) == 3:
                    faces.append([quad[k] for k in f])
                    corners.append([uv[k] for k in f])
    # A single continuous sheet. Start at the free upper edge of the cuff,
    # descend over its outside, turn under and rise up the inside into the crown.
    a = np.arange(N) * TAU / N
    lip = .025*np.sin(a*4+.2) + .019*np.cos(a*7) + .011*np.sin(a*13) + rng.normal(0,.010,N)
    crease = .020*np.cos(5*a+1.8) + .009*np.sin(9*a+.4) + rng.normal(0,.007,N)
    profile = [(1.036,.180),(1.044,.158),(1.037,.120),(1.046,.079),
               (1.043,.036),(1.03,.003),(1.004,-.004),(.990,.021),
               (.991,.080),(.989,.141),(.983,.206),(.973,.275),(.953,.346),
               (.928,.414),(.900,.477),(.866,.541),(.829,.599),(.782,.665),(.720,.731)]
    v = 0
    for k, (radius,z) in enumerate(profile):
        tilt = .023*np.sin(2*a-.6) + .018*np.cos(a-.78)
        f = min(1, max(0, 1 - z/.41))
        t = a + rng.uniform(-.019,.019,N) * (1 if k > 9 else .3)
        if k <= 9:
            zz = z + tilt + lip * (.50 + .62*max(0., 1.-k/3))
            rr = radius + crease + rng.normal(0,.006,N)
        else:
            zz = z + tilt*f + lip*.38*f + rng.uniform(-.020,.020,N)
            rr = radius + crease*f + rng.normal(0,.012,N)
        row = ring(polar(t) * rr[:, None], zz)
        if k:
            nv = v - math.dist(profile[k-1], profile[k]) / 1.86
            stitch(prev, row, v, nv)
            v = nv
        prev = row
    # Bisect the dome at the shared meridian, then loft both tips from the
    # resulting D-shaped loops. No loose horns or intersecting cone bases.
    if twin:
        yy = np.linspace(.720,-.720,23)[1:-1]
        spine = ring(np.column_stack((np.zeros_like(yy),yy)), .09+.93*np.sqrt(1-yy**2))
        loops = [(1, np.r_[prev[np.arange(-N//4, N//4+1)], spine]),
                 (-1, np.r_[prev[np.arange(N//4, 3*N//4+1)], spine[::-1]])]
    else:
        loops = [(0,prev)]
    for side, rim in loops:
        base = np.array(points)[rim,:2]
        center = np.array([side*.407, -.013])
        vec = base - center
        theta = np.unwrap(np.arctan2(vec[:,1],vec[:,0]))
        uniform = theta[0] + np.arange(len(rim))*TAU/len(rim)
        # Distribute the inner ring evenly while respecting the D boundary.
        uniform += np.mean(theta - uniform)
        r0 = .224 if twin else .269
        last = rim
        tex_v = v
        steps = 6 if twin else 7
        for j in range(1,steps+1):
            q = j/steps
            angle = theta + (uniform-theta)*q*.68 + rng.normal(0,.011,len(rim))
            r = (1-q)*np.linalg.norm(vec, axis=1) + q*r0 + rng.normal(0,.007,len(rim))
            xy = center + polar(angle) * r[:,None]
            z = .09 + .93 * np.sqrt(np.maximum(.01,1 - np.sum(xy**2,axis=1)))
            z += q**5*.061 + rng.normal(0,.010,len(rim))
            row = ring(xy,z)
            new_v = tex_v - .31/steps
            stitch(last,row,tex_v,new_v,2)
            last,tex_v = row,new_v
        neck = np.array(points)[last,2]
        if twin:
            taper = [(.191,.044,.004),(.155,.109,.019),(.133,.177,.045),
                     (.122,.244,.081),(.105,.312,.110),(.081,.381,.130),
                     (.064,.439,.136),(.047,.488,.125),(.031,.516,.112)]
        else:
            taper = [(.219,.045,.000),(.188,.099,.000),(.167,.163,-.012),
                     (.160,.225,-.022),(.154,.292,-.043),(.139,.352,-.066),
                     (.119,.405,-.086),(.101,.464,-.094),(.086,.519,-.099),
                     (.067,.561,-.092),(.048,.606,-.077),(.035,.632,-.062)]
        prev_h = 0
        for j,(radius,h,lean) in enumerate(taper):
            q=(j+1)/len(taper)
            angle = uniform + (theta-uniform)*.32*(1-q) + .71*q
            pleats = .067*np.sin(5*angle-2*q) + .057*np.cos(3*angle+q)
            r = radius * (1 + pleats + rng.normal(0,.044,len(rim)))
            xy = polar(angle)*r[:,None]*[1,1-.32*q]
            xy += center + [lean*(side or 1), .047*q + .029*math.sin(4*q+side)]
            z = neck.mean()+h + (neck-neck.mean())*(1-q)**4
            z += rng.normal(0,.006-.0045*q,len(rim)) + (side*.042 if twin else .0)*q
            row = ring(xy,z)
            new_v = tex_v - (h-prev_h)*1.42
            stitch(last,row,tex_v,new_v,1)
            last,tex_v,prev_h = row,new_v,h
        tip = np.mean(np.array(points)[last],axis=0) + [(-.008*side if twin else .009), .0, .018]
        stitch(last,np.full(len(last),len(points)),tex_v,tex_v-.035,1)
        points.append(tip)
    p = np.asarray(points)
    # Long creases in the sheet, independent of triangulation. The effect
    # fades into the pinched metal and moves both layers of the cuff together.
    x,y,z = p.T
    t = np.arctan2(y,x)
    fade = np.clip((1.18-z)*2.65,0,1)
    d = .011*np.sin(7*t-5*z) + .015*np.cos(4*t+3*z)
    for j in range(13):
        axis = TAU*j/13 + rng.uniform(-.11,.11) + rng.uniform(-.51,.51)*z
        width = rng.uniform(.037,.091)
        distance = np.abs(np.sin(.5*(t-axis)))*2/width
        d += rng.choice([-1.,1.])*rng.uniform(.033,.065)*np.exp(-distance)
    p[:,:2] *= (1 + fade*d)[:,None]
    p[:,1] *= 1.112
    p[:,2] += .011*np.sin(11*x + 3*y) + .010*np.cos(8*y-3*x)
    # Rotate into glTF axes without changing handedness.
    p = np.column_stack((p[:,0], p[:,2], -p[:,1])) * SCALE
    # Relieve the occasional folded-over sliver where the loft converges.
    f = np.array(faces)
    edges = np.vstack([f[:,[0,1]], f[:,[1,2]], f[:,[2,0]]])
    n = np.bincount(edges[:,0], minlength=len(p))
    for _ in range(8):
        a,b,c = p[f].transpose(1,0,2)
        normals = np.cross(b-a,c-a)
        vertex = np.zeros_like(p)
        for i in range(3):
            np.add.at(vertex,f[:,i],normals)
        bad = np.sum(unit(vertex)[f].mean(1)*unit(normals), axis=1) < .13
        if not np.any(bad):
            break
        ids = np.unique(f[bad])
        avg = np.zeros_like(p)
        np.add.at(avg,edges[:,0],p[edges[:,1]])
        p[ids] += .40 * (avg[ids] / n[ids,None] - p[ids])
    return p, f, np.array(corners)


def buffers(p, faces, uv):
    # Weld geometry for shading, then split at UV discontinuities.
    tris = p[faces]
    e1, e2 = tris[:,1] - tris[:,0], tris[:,2] - tris[:,0]
    fn = np.cross(e1,e2)
    assert np.min(np.linalg.norm(fn,axis=1)) > 1.e-12
    vn = np.zeros_like(p)
    for i in range(3):
        np.add.at(vn, faces[:,i], fn)
    vn = unit(vn)
    keys, idx = np.unique(np.column_stack((faces.ravel(),uv.reshape(-1,2))),axis=0,return_inverse=True)
    vid = keys[:,0].astype(int)
    pos, norm, tex = p[vid], vn[vid], keys[:,1:]
    idx = idx.reshape(-1,3)
    t1, t2 = uv[:,1] - uv[:,0], uv[:,2] - uv[:,0]
    det = t1[:,0]*t2[:,1] - t1[:,1]*t2[:,0]
    assert np.min(abs(det)) > 1.e-10
    tan = (e1*t2[:,1,None] - e2*t1[:,1,None])/det[:,None]
    vt = np.zeros_like(pos)
    for i in range(3):
        np.add.at(vt,idx[:,i],unit(tan))
    vt = unit(vt - np.sum(vt*norm,axis=1,keepdims=True)*norm)
    assert np.max(abs(np.linalg.norm(vt,axis=1)-1)) < .0001
    return pos, norm, tex, np.column_stack((vt, -np.ones(len(vt)))), idx


def write_glb(name, data, normal, *, output=OUT):
    views, accessors, blob = [], [], bytearray()
    def view(payload):
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(payload)))
        blob.extend(payload)
        blob.extend(b'\0' * (-len(blob)%4))
        return len(views)-1
    for a, typ in zip(data, ['VEC3','VEC3','VEC2','VEC4','SCALAR']):
        indices = typ == 'SCALAR'
        a = a.astype('<u2' if indices else '<f4')
        acc = dict(bufferView=view(a.tobytes()), componentType=5123 if indices else 5126,
                   count=a.size if indices else len(a),type=typ)
        views[-1]['target'] = 34963 if indices else 34962
        if not accessors:
            acc.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        accessors.append(acc)
    material = dict(name='Crumpled aluminium',doubleSided=True,
                    pbrMetallicRoughness=dict(baseColorFactor=[.90,.91,.93,1.],metallicFactor=.97,roughnessFactor=.205),
                    normalTexture=dict(index=0,scale=2.19))
    doc = dict(asset=dict(version='2.0',generator='Foil cap / original procedural mesh'),
               scene=0, scenes=[dict(nodes=[0])],nodes=[dict(mesh=0,name=name)],
               meshes=[dict(name=name, primitives=[dict(attributes=dict(POSITION=0,NORMAL=1,TEXCOORD_0=2,TANGENT=3),indices=4,material=0)])],
               materials=[material], textures=[dict(source=0)], images=[dict(bufferView=view(normal), mimeType='image/png')],
               accessors=accessors,bufferViews=views,buffers=[dict(byteLength=len(blob))])
    meta = json.dumps(doc,separators=(',',':')).encode('utf8')
    meta += b' '*(-len(meta)%4)
    out = struct.pack('<4sIII4s',b'glTF',2,28+len(meta)+len(blob),len(meta),b'JSON') + meta
    out += struct.pack('<I4s',len(blob),b'BIN\0') + blob
    (output/(name+'.glb')).write_bytes(out)
    print(name, len(data[-1]), 'triangles', np.round(np.ptp(data[0],axis=0)*1000,1), 'mm')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--single', action='store_true', help='Build just the shared cap without comparison renders')
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    normal_map = crinkles()
    write_glb('foil_single', buffers(*sculpt(0)), normal_map)
    if not args.single:
        write_glb('foil_twin', buffers(*sculpt(1)), normal_map)
        sys.dont_write_bytecode = True
        from preview import compare
        compare(OUT)
