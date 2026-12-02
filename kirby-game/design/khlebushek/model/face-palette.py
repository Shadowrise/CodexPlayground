"""Shared paint for Blender previews and the on-surface glTF face atlas."""
import math
import struct
import zlib
from pathlib import Path

import bpy
import numpy as np

FACE_TILE = 256
X_MIN, X_MAX = -.84, .84
Z_MIN, Z_MAX = 1.55, 2.64

def linear(raw):
    return np.where(raw <= .04045,raw/12.92,((raw+.055)/1.055)**2.4)

def srgb(raw):
    return np.where(raw <= .0031308,12.92*raw,1.055*np.maximum(0,raw)**(1/2.4)-.055)

def chunk(kind, raw):
    return struct.pack('>I',len(raw))+kind+raw+struct.pack('>I',zlib.crc32(kind+raw))

def png(path, pixels):
    h,w,c=pixels.shape
    header=struct.pack('>2I5B',w,h,8,6 if c==4 else 2,0,0,0)
    scanlines=b''.join(b'\x00'+row.tobytes() for row in pixels[::-1])
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',header)+
                     chunk(b'IDAT',zlib.compress(scanlines,8))+chunk(b'IEND',b''))

def packed(path):
    image=bpy.data.images.load(str(path),check_existing=False)
    image.pack()
    image.filepath='//'+path.name
    return image

def read_packed(image):
    src=image.packed_file.data
    offset=8; filters=[]
    while offset<len(src):
        size=struct.unpack_from('>I',src,offset)[0]
        kind=src[offset+4:offset+8]; data=src[offset+8:offset+8+size]
        if kind==b'IHDR':
            w,h,depth,color,*_=struct.unpack('>2I5B',data)
            assert depth==8 and color==6
        if kind==b'IDAT':filters.append(data)
        offset+=size+12
    raw=np.frombuffer(zlib.decompress(b''.join(filters)),dtype=np.uint8).reshape((h,w*4+1))
    assert np.all(raw[:,0]==0)
    pixels=raw[:,1:].reshape((h,w,4))[::-1].astype(np.float32)/255
    pixels[:,:,:3]=linear(pixels[:,:,:3])*pixels[:,:,3:]
    return pixels

def image_layers():
    names=('Myakish face - smile brows and blush','Myakish face - eyes open','Myakish face - eyelids closed')
    images=[bpy.data.images[name] for name in names]
    for image in images:image.use_fake_user=True
    return tuple(read_packed(image) for image in images)

def over(bottom,top):
    return top+bottom*(1-top[:,:,3:])

def rgba8(premult):
    a=premult[:,:,3:]
    rgb=np.divide(premult[:,:,:3],a,out=np.zeros_like(premult[:,:,:3]),where=a>0)
    return (np.clip(np.concatenate((srgb(rgb),a),axis=2),0,1)*255+.5).astype(np.uint8)

def sampled(image,x,z):
    h,w,_=image.shape
    u=(x-X_MIN)/(X_MAX-X_MIN)*w-.5
    v=(z-Z_MIN)/(Z_MAX-Z_MIN)*h-.5
    valid=(u>=0)&(u<=w-1)&(v>=0)&(v<=h-1)
    u=np.clip(u,0,w-1.00001)
    v=np.clip(v,0,h-1.00001)
    i=u.astype(int);j=v.astype(int)
    a=(u-i)[...,None];b=(v-j)[...,None]
    return (image[j,i]*(1-a)*(1-b)+image[j,i+1]*a*(1-b)+
            image[j+1,i]*(1-a)*b+image[j+1,i+1]*a*b)*valid[...,None]

def smooth(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)

def face_grids(size):
    y,x=np.mgrid[:size,:size]
    return X_MIN+(X_MAX-X_MIN)*(x+.5)/size,Z_MIN+(Z_MAX-Z_MIN)*(y+.5)/size

BROWN=(.0887,.0296,.0168)
MOUTH=(.283,.047,.021)
TONGUE=(.815,.258,.15)

def fill(canvas,color,signed,feather=.008):
    a=smooth(signed/feather+.5)
    layer=np.empty_like(canvas)
    layer[:,:,3]=a
    layer[:,:,:3]=a[...,None]*np.asarray(color)
    canvas[:]=over(canvas,layer)

def stroke(dst,x,z,points,r):
    best=np.ones_like(x)*1e3
    for (a,b),(c,d) in zip(points,points[1:]):
        p=np.clip(((x-a)*(c-a)+(z-b)*(d-b))/((c-a)**2+(d-b)**2),0,1)
        best=np.minimum(best,np.hypot(x-a-p*(c-a),z-b-p*(d-b)))
    fill(dst,BROWN,r-best)

def paint_layers(x,z):
    decor,opened,closed=image_layers()
    paint=sampled(decor,x,z)
    cheeks=paint*((z<2.34)&((np.abs(x)>.31)|(z>2.00)))[...,None]
    brows=paint*(z>2.34)[...,None]
    dark=np.zeros_like(paint)
    for sign in (-1,1):
        theta=np.linspace(0,math.tau*1.72,37)
        radius=np.linspace(.010,.102,len(theta))
        stroke(dark,x,z,list(zip(sign*.295+radius*np.cos(theta),2.20+1.23*radius*np.sin(theta))),.014)
    return cheeks,sampled(opened,x,z),sampled(closed,x,z),brows,dark

def default_face(layers,x,z):
    cheeks,opened,_,brows,_=layers
    face=over(over(cheeks,opened),brows)
    u=x/.124
    v=(z-1.812-.046*np.minimum(u*u,1))/.026
    fill(face,MOUTH,(1-np.hypot(u,v))*.026)
    return face

def install_blender_face(folder):
    owner=bpy.data.objects['Myakish Rig']
    surface=next(m for m in bpy.data.objects['Myakish Mesh'].data.materials if 'painted face' in m.name)
    tree=surface.node_tree
    nodes=tree.nodes
    if nodes.get('Continuous face paint'):
        return
    x,z=face_grids(FACE_TILE)
    cheeks,_,_,brows,spirals=paint_layers(x,z)
    def layer(name,pixels):
        path=folder/(name+'.png')
        png(path,rgba8(pixels))
        image=packed(path);image.name=name
        return image
    cheek_img=layer('Myakish painted cheeks',cheeks)
    brow_img=layer('Myakish painted brows',brows)
    dazed_img=layer('Myakish painted spirals',spirals)
    open_img=bpy.data.images['Myakish face - eyes open']
    shut_img=bpy.data.images['Myakish face - eyelids closed']
    link=tree.links.new
    shader=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
    uv=next(n for n in nodes if n.type=='UVMAP' and n.uv_map=='Face paint UV')
    base=next(n for n in nodes if n.type=='VERTEX_COLOR')
    column=0
    def node(kind,name):
        nonlocal column
        n=nodes.new(kind);n.name=n.label=name
        n.location=(-1400+190*(column//7),350-200*(column%7))
        column+=1
        return n
    def set_input(socket,value):
        if isinstance(value,bpy.types.NodeSocket):link(value,socket)
        else:socket.default_value=value
    def op(operator,a,b=0,name=None):
        n=node('ShaderNodeMath',name or operator.title());n.operation=operator
        for s,q in zip(n.inputs,(a,b)):set_input(s,q)
        return n.outputs[0]
    def add(a,b):return op('ADD',a,b)
    def sub(a,b):return op('SUBTRACT',a,b)
    def mul(a,b):return op('MULTIPLY',a,b)
    def div(a,b):return op('DIVIDE',a,b)
    def smoothstep(value,lo,hi,name):
        n=node('ShaderNodeMapRange',name);n.interpolation_type='SMOOTHSTEP';n.clamp=True
        for socket,v in (('Value',value),('From Min',lo),('From Max',hi)):
            set_input(n.inputs[socket],v)
        return n.outputs['Result']
    def drive(name,bone,index):
        n=node('ShaderNodeValue',name)
        n.outputs[0].default_value=1
        driver=n.outputs[0].driver_add('default_value').driver
        var=driver.variables.new();var.name='control';var.type='SINGLE_PROP'
        var.targets[0].id=owner;var.targets[0].data_path=f'pose.bones["{bone}"].scale[{index}]'
        driver.type='AVERAGE'
        return n.outputs[0]
    def mapped_z(u,z):
        n=node('ShaderNodeCombineXYZ','Face paint coordinates')
        link(u,n.inputs['X']);link(div(sub(z,Z_MIN),Z_MAX-Z_MIN),n.inputs['Y'])
        return n.outputs[0]
    def tex(image,coords):
        n=node('ShaderNodeTexImage',image.name);n.image=image;n.extension='CLIP'
        link(coords,n.inputs['Vector']);return n
    def mix(factor,bottom,top,name):
        n=node('ShaderNodeMixRGB',name)
        for socket,value in zip(n.inputs,(factor,bottom,top)):set_input(socket,value)
        return n.outputs[0]
    def apply(bottom,layer,weight=1):
        return mix(mul(layer.outputs['Alpha'],weight),bottom,layer.outputs['Color'],layer.label+' paint')

    src=uv.outputs['UV']
    split=node('ShaderNodeSeparateXYZ','Bread coordinates');link(src,split.inputs[0])
    u,v=split.outputs['X'],split.outputs['Y']
    x=add(mul(u,X_MAX-X_MIN),X_MIN)
    z=add(mul(v,Z_MAX-Z_MIN),Z_MIN)
    eye=drive('Eye opening','Right_eyelid_pivot',1)
    lift=mul(sub(drive('Brow lift','Myakish_brows',0),1),.1)
    tilt=mul(sub(drive('Brow tilt','Myakish_brows',1),1),.5)
    dazed=sub(drive('Spiral eyes','Myakish_brows',2),1)
    width=mul(drive('Mouth width','Myakish_face',0),.124)
    height=mul(drive('Mouth opening','Myakish_face',1),.026)
    curve=add(mul(sub(drive('Mouth corner lift','Myakish_face',2),1),.125),.046)

    skin=apply(base.outputs['Color'],tex(cheek_img,src))
    eye_fraction=smoothstep(eye,.12,.44,'Blink')
    eye_z=add(2.2,div(sub(z,2.2),op('MAXIMUM',eye,.13)))
    skin=apply(skin,tex(open_img,mapped_z(u,eye_z)),mul(eye_fraction,sub(1,dazed)))
    skin=apply(skin,tex(shut_img,src),mul(sub(1,eye_fraction),sub(1,dazed)))
    skin=apply(skin,tex(dazed_img,src),dazed)
    brow_z=sub(sub(z,lift),mul(tilt,sub(op('ABSOLUTE',x),.315)))
    skin=apply(skin,tex(brow_img,mapped_z(u,brow_z)))

    mx=div(x,width)
    mx2=mul(mx,mx)
    center=add(1.812,mul(curve,op('MINIMUM',mx2,1)))
    mz=div(sub(z,center),height)
    sd=mul(sub(1,op('SQRT',add(mx2,mul(mz,mz)))),op('MINIMUM',width,height))
    mouth=smoothstep(sd,-.004,.004,'Mouth edge')
    tx=div(mx,.59);tz=div(add(mz,.55),.26)
    tongue=smoothstep(sub(1,op('SQRT',add(mul(tx,tx),mul(tz,tz)))),-.12,.12,'Tongue edge')
    tongue=mul(tongue,smoothstep(height,.094,.116,'Tongue on wide opening'))
    ink=mix(tongue,(*MOUTH,1),(*TONGUE,1),'Mouth colour')
    skin=mix(mouth,skin,ink,'Mouth paint')
    front=mul(mul(op('GREATER_THAN',u,0),op('LESS_THAN',u,1)),
              mul(op('GREATER_THAN',v,0),op('LESS_THAN',v,1)))
    link(mix(front,base.outputs['Color'],skin,'Continuous face paint'),shader.inputs['Base Color'])

    # Drop the superseded discrete palette and its drivers from this material.
    used=set()
    def mark(n):
        if n in used:return
        used.add(n)
        for socket in n.inputs:
            for edge in socket.links:mark(edge.from_node)
    for n in nodes:
        if n.type=='OUTPUT_MATERIAL':mark(n)
    for n in list(nodes):
        if n in used:continue
        if n.type=='VALUE':n.outputs[0].driver_remove('default_value')
        nodes.remove(n)
    print('Installed continuous painted mouth, eyelids and brows.')


if globals().get('BLENDER_FACE_FOLDER'):
    install_blender_face(Path(BLENDER_FACE_FOLDER))
