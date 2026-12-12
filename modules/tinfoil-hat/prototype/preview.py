# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "moderngl"]
# ///
"""Offscreen preview of the saved GLBs, with a procedural photo studio."""
import io
import json
import struct
from pathlib import Path

import moderngl as gl
import numpy as np
from PIL import Image, ImageDraw, ImageFont

VERT = """#version 330
in vec3 pos, normal;
in vec2 tex;
in vec4 tangent;
uniform mat3 view;
out vec3 p, n, t, b;
out vec2 uv;
void main() {
    p = view * (pos - vec3(0,.085,0));
    n = view * normal;
    t = view * tangent.xyz;
    b = cross(n, t) * tangent.w;
    uv = tex;
    gl_Position = vec4(p.xy / vec2(.142,.132), -p.z * 4.0, 1.);
}"""

FRAG = """#version 330
in vec3 p, n, t, b;
in vec2 uv;
uniform sampler2D relief;
uniform vec3 tint;
uniform float reliefScale, roughness, metallic;
out vec4 color;
float card(vec3 r, vec3 d, float w, float h, float blur) {
    vec3 right = normalize(cross(vec3(0,1,0),d));
    vec3 up = cross(d,right);
    vec2 q = vec2(dot(r,right),dot(r,up)) / max(.001,dot(r,d));
    vec2 edges = smoothstep(vec2(w,h)-blur,vec2(w,h)+blur,abs(q));
    return (1.-edges.x)*(1.-edges.y)*smoothstep(0.,.22,dot(r,d));
}
vec3 studio(vec3 r) {
    float blur = roughness*.64;
    vec3 white = vec3(1.,.985,.96), blue=vec3(.69,.84,1.);
    vec3 a = mix(vec3(.052,.065,.087),vec3(.46,.54,.62),smoothstep(.03,.84,r.y));
    a += vec3(.24,.23,.22)*smoothstep(.30,.82,-r.y);
    a += white*card(r,normalize(vec3(-.78,.86,.4)),1.12,.50,blur)*3.4;
    a += white*card(r,normalize(vec3(-.44,.18,.95)),.27,.88,blur)*.97;
    a += blue*card(r,normalize(vec3(.85,.46,.50)),.56,.75,blur)*1.35;
    a += vec3(1.,.825,.63)*card(r,normalize(vec3(.72,.48,-.86)),.31,1.22,blur)*3.2;
    a += blue*card(r,normalize(vec3(-.95,.13,-.79)),.20,1.26,blur)*3.6;
    a += white*card(r,normalize(vec3(-.52,-.39,.79)),1.14,.09,blur)*.62;
    a += blue*card(r,normalize(vec3(.33,-.82,-.39)),1.03,.28,blur)*.32;
    float flags = card(r,normalize(vec3(-.11,.79,.64)),.095,1.13,.057)
                + card(r,normalize(vec3(.60,.97,.10)),.75,.17,.081)
                + card(r,normalize(vec3(-.74,.59,-.29)),.13,.97,.084);
    return a * .71 * (1.- .91 * min(flags,1.));
}
void main() {
    vec3 nn=normalize(n);
    vec3 map = texture(relief,uv).rgb * 2. - 1.;
    map.xy *= reliefScale;
    vec3 norm = normalize(mat3(normalize(t),normalize(b),nn)*map);
    vec3 face = normalize(cross(dFdx(p),dFdy(p)));
    if(!gl_FrontFacing) norm=-norm;
    norm = normalize(mix(norm,face,.18));
    vec3 r = reflect(vec3(0,0,-1), norm);
    vec3 col = studio(r) * mix(vec3(.04),tint,metallic) + tint*(1.-metallic)*.54;
    col *= gl_FrontFacing ? 1. : .28;
    col *= .72+.28*smoothstep(-.75,.6,norm.y);
    col = clamp((col*(2.51*col+.03))/(col*(2.43*col+.59)+.14),0.,1.);
    color=vec4(pow(col,vec3(1./2.2)),1.);
}"""

POST = """#version 330
uniform sampler2D object, depthmap;
out vec4 color;
const float turn=2.39996323;
void main(){
    vec2 d=vec2(textureSize(object,0));
    vec2 uv=gl_FragCoord.xy/d;
    vec4 pixel=texture(object,uv);
    if (pixel.a==0.) {color=vec4(0); return;}
    float z=texture(depthmap,uv).r;
    float occ=0.;
    for(int k=1;k<=36;k++){
        float a=turn*float(k);
        float radius=.001+.050*pow(float(k)/36.,2.);
        vec2 q=uv+radius*vec2(cos(a),sin(a));
        float dz=(z-texture(depthmap,q).r)*1.82;
        occ+=smoothstep(.5*radius,radius*2.7,dz)*(1.-smoothstep(.036,.102,dz));
    }
    color=vec4(pixel.rgb*max(.40,1.-1.35*occ/36.),1.);
}"""

def read(path):
    raw=path.read_bytes()
    tag, version, total, size, chunk=struct.unpack_from('<4sIII4s',raw)
    assert (tag,version,total,chunk)==(b'glTF',2,len(raw),b'JSON')
    doc=json.loads(raw[20:20+size])
    blob=raw[28+size:]
    assert len(blob)==doc['buffers'][0]['byteLength']
    assert len(doc['nodes'])==len(doc['meshes'])==len(doc['materials'])==1
    def view(i):
        item=doc['bufferViews'][i]
        start=item['byteOffset']
        return blob[start:start+item['byteLength']]
    arrays=[]
    for acc in doc['accessors']:
        dtype={5123:'<u2',5126:'<f4'}[acc['componentType']]
        arrays.append(np.frombuffer(view(acc['bufferView']),dtype=dtype).reshape(acc['count'],-1))
    pos,norm,uv,tan,idx=arrays
    assert idx.max()<len(pos) and len(idx)%3==0
    assert np.allclose(np.linalg.norm(norm,axis=1),1.) and np.allclose(np.linalg.norm(tan[:,:3],axis=1),1.)
    assert np.allclose((norm*tan[:,:3]).sum(1),0,atol=.00001)
    assert np.isfinite(np.hstack(arrays[:-1])).all()
    mat=doc['materials'][0]
    tex=Image.open(io.BytesIO(view(doc['images'][0]['bufferView'])))
    return np.hstack(arrays[:-1]),idx,mat,tex


def render(ctx,path,yaw,pitch):
    vertices,idx,mat,tex=read(path)
    sh=ctx.program(vertex_shader=VERT, fragment_shader=FRAG)
    vao=ctx.vertex_array(sh,[(ctx.buffer(vertices.tobytes()),'3f 3f 2f 4f','pos','normal','tex','tangent')],
                         ctx.buffer(idx.tobytes()),index_element_size=2)
    y,x=np.radians([yaw,pitch])
    rot=np.array([[np.cos(y),0,-np.sin(y)],[0,1,0],[np.sin(y),0,np.cos(y)]])
    rot=np.array([[1,0,0],[0,np.cos(x),-np.sin(x)],[0,np.sin(x),np.cos(x)]])@rot
    sh['view'].write(rot.T.astype('f4').tobytes())
    pbr=mat['pbrMetallicRoughness']
    sh['tint'].value=tuple(pbr['baseColorFactor'][:3])
    sh['metallic'].value=pbr['metallicFactor']
    sh['roughness'].value=pbr['roughnessFactor']
    sh['reliefScale'].value=mat['normalTexture']['scale']
    relief=ctx.texture(tex.size,3,tex.tobytes())
    relief.build_mipmaps()
    relief.use(0)
    sh['relief'].value=0
    size=(2272,2112)
    surface=ctx.texture(size,4)
    depth=ctx.depth_texture(size)
    depth.compare_func=''
    fbo=ctx.framebuffer([surface],depth)
    fbo.use()
    ctx.enable(gl.DEPTH_TEST)
    ctx.clear(0,0,0,0)
    vao.render()
    post=ctx.program(vertex_shader="""#version 330
        void main(){gl_Position=vec4((gl_VertexID==1)?3.:-1.,(gl_VertexID==2)?3.:-1.,0.,1.);}""",
        fragment_shader=POST)
    out=ctx.simple_framebuffer(size,components=4)
    out.use()
    ctx.disable(gl.DEPTH_TEST)
    surface.use(0)
    depth.use(1)
    post['object'].value=0
    post['depthmap'].value=1
    ctx.vertex_array(post,[]).render(vertices=3)
    frame=Image.frombytes('RGBA',size,out.read(components=4)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    return frame.resize((994,924),Image.Resampling.LANCZOS)


def compare(folder,yaw=13,pitch=9,filename='comparison.png'):
    ctx=gl.create_standalone_context()
    w,h=2048,1060
    y,x=np.mgrid[:h,:w].astype('f4')
    base=np.array([19,24,30])+np.exp(-((y-410)/685)**2)[:,:,None]*[20,25,29]
    base-=np.square((x-w/2)/1150)[:,:,None]*[8,10,11]
    for x0 in (529,1519):
        base-=(np.exp(-((x-x0)/300)**2-((y-834)/43)**2)*.64+
               np.exp(-((x-x0)/408)**2-((y-826)/92)**2)*.36)[:,:,None]*[25,30,34]
    canvas=Image.fromarray(np.clip(base+np.random.default_rng(10).normal(0,.72,(h,w,1)),0,255).astype('u1'))
    draw=ImageDraw.Draw(canvas)
    try:
        font=ImageFont.truetype('YuGothB.ttc',31)
    except OSError:
        font=None
    for i,(x0,item,label) in enumerate(((529,'foil_single','一本尖り　／　共通型'),(1519,'foil_twin','二本尖り　／　角あり用'))):
        model=render(ctx,folder/(item+'.glb'),yaw,pitch)
        canvas.paste(model,(x0-497,5),model)
        if font:
            draw.text((x0,957),label,font=font,anchor='mm',fill=(219,225,231))
    canvas.save(folder/filename)
    ctx.release()


if __name__=='__main__':
    compare(Path(__file__).resolve().parents[1] / '.local' / 'prototype')
