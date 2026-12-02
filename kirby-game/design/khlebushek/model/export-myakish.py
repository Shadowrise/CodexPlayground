"""Export an in-place GLB with a single painted face atlas and portable animation channels."""
import bpy
import json
import runpy
import struct
import tempfile
from pathlib import Path

import numpy as np

OUT=Path(__file__).resolve().parent
cache=OUT.parents[2]/'.cache'
cache.mkdir(exist_ok=True)
paint=runpy.run_path(str(OUT/'face-palette.py'))
model=bpy.data.objects['Myakish Mesh']
rig=bpy.data.objects['Myakish Rig']
mesh=model.data
scene=bpy.data.scenes['Myakish - model']
bpy.context.window.scene=scene
tile=paint['FACE_TILE']
margin=6
area=tile-2*margin
columns,rows=4,2
catalogue=json.loads((OUT/'clip-library.json').read_text(encoding='utf-8'))
assert set(catalogue['clips'])=={a.name for a in bpy.data.actions if a.users}

def raster_skin():
    uv_layer=mesh.uv_layers['Face paint UV']
    skin=next(i for i,m in enumerate(mesh.materials) if 'painted face' in m.name)
    front_faces=[p for p in mesh.polygons if p.material_index==skin and
                 all(all(0 <= c <= 1 for c in uv_layer.uv[i].vector) for i in p.loop_indices)]
    front_ids={p.index for p in front_faces}
    paint_attr=mesh.color_attributes['BreadColor']
    assert paint_attr.domain=='POINT'
    rgb=np.zeros((tile,tile,3),dtype=np.float32)
    assigned=np.zeros((tile,tile),dtype=bool)
    mesh.calc_loop_triangles()
    for triangle in mesh.loop_triangles:
        if triangle.polygon_index not in front_ids:
            continue
        coords=np.array([tuple(uv_layer.uv[i].vector) for i in triangle.loops])*area+margin
        lower=np.clip(np.floor(coords.min(axis=0)).astype(int),0,tile)
        upper=np.clip(np.ceil(coords.max(axis=0)).astype(int),0,tile)
        x0,y0=lower; x1,y1=upper
        ax,ay=coords[0]
        bx,by=coords[1]-coords[0]
        cx,cy=coords[2]-coords[0]
        det=bx*cy-cx*by
        if abs(det)<.00001 or x0==x1 or y0==y1:continue
        y,x=np.ogrid[y0:y1,x0:x1]
        x=x+.5-ax;y=y+.5-ay
        u=(cy*x-cx*y)/det;v=(bx*y-by*x)/det
        w=1-u-v
        valid=(u>=0)&(v>=0)&(w>=0)
        a,b,c=[np.array(paint_attr.data[i].color[:3]) for i in triangle.vertices]
        rgb[y0:y1,x0:x1][valid]=(a*w[...,None]+b*u[...,None]+c*v[...,None])[valid]
        assigned[y0:y1,x0:x1][valid]=True
    assert len(front_faces)>100 and np.sum(assigned)>tile*tile*.35
    for _ in range(10):
        padded=np.pad(rgb,((1,1),(1,1),(0,0)))
        seen=np.pad(assigned,1)
        for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)):
            rr=slice(1+dy,1+dy+tile);cc=slice(1+dx,1+dx+tile)
            set_pixel=seen[rr,cc]&~assigned
            rgb[set_pixel]=padded[rr,cc][set_pixel];assigned[set_pixel]=True
    rgb[~assigned]=(.93,.73,.45)
    return rgb,front_ids,uv_layer,skin

def node_bsdf(name,roughness):
    material=bpy.data.materials.new(name)
    material.use_nodes=True
    shader=next(x for x in material.node_tree.nodes if x.type=='BSDF_PRINCIPLED')
    shader.inputs['Roughness'].default_value=roughness
    return material,shader

def export_materials(folder):
    base,face_ids,uvs,skin_slot=raster_skin()
    y,x=np.mgrid[:tile,:tile]
    x=-.84+1.68*(x-margin+.5)/area
    z=1.55+1.09*(y-margin+.5)/area
    layers=paint['paint_layers'](x,z)
    def opaque(surface):
        rgb=surface[:,:,:3]+base*(1-surface[:,:,3:])
        return np.concatenate((rgb,np.ones_like(surface[:,:,3:])),axis=2)
    pages=[opaque(paint['default_face'](layers,x,z)),opaque(layers[0]),*layers[1:]]
    atlas_pixels=np.zeros((tile*rows,tile*columns,4),dtype=np.uint8)
    for i,surface in enumerate(pages):
        row,col=divmod(i,columns)
        atlas_pixels[row*tile:(row+1)*tile,col*tile:(col+1)*tile]=paint['rgba8'](surface)
    atlas=folder/'myakish-face-atlas.png'
    paint['png'](atlas,atlas_pixels)
    picture=paint['packed'](atlas)
    picture.name='MyakishFaceAtlas'
    body,body_shader=node_bsdf('MyakishBread',.83)
    body_color=body.node_tree.nodes.new('ShaderNodeVertexColor')
    body_color.layer_name='GameColor'
    body.node_tree.links.new(body_color.outputs['Color'],body_shader.inputs['Base Color'])
    scarf,scarf_shader=node_bsdf('MyakishLinen',.88)
    old_linen=next(m for m in mesh.materials if 'linen' in m.name)
    old_shader=next(n for n in old_linen.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    scarf_shader.inputs['Base Color'].default_value=old_shader.inputs['Base Color'].default_value
    face,face_shader=node_bsdf('MyakishFaceAtlas',.84)
    sampler=face.node_tree.nodes.new('ShaderNodeTexImage');sampler.image=picture
    face.node_tree.links.new(sampler.outputs['Color'],face_shader.inputs['Base Color'])
    layers=mesh.color_attributes
    baked=layers.new(name='GameColor',type='BYTE_COLOR',domain='CORNER')
    old_colors=layers['BreadColor']
    garment_slot=next(i for i,m in enumerate(mesh.materials) if 'linen' in m.name)
    assignments=[]
    for p in mesh.polygons:
        assignments.append(2 if p.index in face_ids else (1 if p.material_index==garment_slot else 0))
        for loop_index in p.loop_indices:
            corner=mesh.loops[loop_index]
            if p.index not in face_ids and p.material_index!=garment_slot:
                baked.data[loop_index].color=old_colors.data[corner.vertex_index].color
            else:
                baked.data[loop_index].color=(1,1,1,1)
            u,v=uvs.uv[loop_index].vector if p.index in face_ids else (0,0)
            uvs.uv[loop_index].vector=((u*area+margin)/(tile*columns),(v*area+margin)/(tile*rows))
    mesh.materials.clear()
    for material in (body,scarf,face):mesh.materials.append(material)
    for p,assignment in zip(mesh.polygons,assignments):p.material_index=assignment
    layers.active_color=baked
    mesh.update()
    catalogue['faceAtlas']={'material':'MyakishFaceAtlas','columns':columns,'rows':rows,
                            'tileSize':tile,'padding':margin,
                            'tiles':['default','cheeks','eyes','eyelids','brows','spirals'],
                            'mouthBone':'Myakish_face','browBone':'Myakish_brows','eyelidBone':'Right_eyelid_pivot'}
    catalogue['attachments']={'bread':'Right_hand_attachment','leftHand':'Left_hand_attachment',
                              'fruit':'Myakish_mouth','seat':'Myakish_seat'}
    catalogue['asset']='khlebushek-animated.glb'

def finish_glb(target):
    data=target.read_bytes()
    magic,version,length=struct.unpack_from('<4sII',data)
    json_length,kind=struct.unpack_from('<I4s',data,12)
    assert (magic,version,length,kind)==(b'glTF',2,len(data),b'JSON')
    doc=json.loads(data[20:20+json_length]); binary=data[20+json_length:]
    character=next(scene for scene in doc['scenes'] if scene.get('nodes'))
    doc['scenes']=[character];doc['scene']=0
    for action in doc['animations']:
        entry=catalogue['clips'][action['name']]
        action['extras']=dict(action.get('extras',{}),myakish=entry)
    character['extras']=dict(character.get('extras',{}),faceAtlas=catalogue['faceAtlas'],attachments=catalogue['attachments'])
    blob=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode('utf-8')
    blob+=b' ' *((-len(blob))%4)
    target.write_bytes(struct.pack('<4sIII4s',b'glTF',2,20+len(blob)+len(binary),len(blob),b'JSON')+blob+binary)

with tempfile.TemporaryDirectory(prefix='myakish-gltf-',dir=cache) as current:
    export_materials(Path(current))
    # Export an unparented armature and the character only. The studio never enters the GLB.
    world=rig.matrix_world.copy()
    rig.parent=None
    rig.matrix_world=world
    bpy.context.view_layer.update()
    for obj in bpy.context.selected_objects:obj.select_set(False)
    rig.select_set(True);model.select_set(True);bpy.context.view_layer.objects.active=rig
    props=bpy.ops.export_scene.gltf.get_rna_type().properties
    candidates={
        'export_format':'GLB','use_selection':True,'export_yup':True,
        'export_materials':'EXPORT','export_vertex_color':'NAME','export_vertex_color_name':'GameColor',
        'export_def_bones':False,'export_animations':True,'export_frame_range':False,
        'export_animation_mode':'ACTIONS','export_force_sampling':True,'export_frame_step':1,
        'export_anim_slide_to_zero':True,'export_extras':True,'export_cameras':False,'export_lights':False,
        'export_optimize_animation_size':True,'export_optimize_animation_keep_anim_armature':True,
    }
    opts={name:value for name,value in candidates.items() if name in props}
    target=OUT.parents[2]/'public'/'models'/catalogue['asset']
    assert 'FINISHED' in bpy.ops.export_scene.gltf(filepath=str(target),**opts)
    finish_glb(target)
with open(OUT/'clip-library.json','w',encoding='utf-8',newline='\r\n') as handle:
    json.dump(catalogue,handle,ensure_ascii=False,indent=2)
    handle.write('\n')
print(f'Exported {target} with the painted atlas and the motion library.')
