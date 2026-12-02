import bpy, bmesh, math, json, os
from mathutils import Vector, Euler

OUT='C:/repos/codex-playground/kirby-game/design/khlebushek/model'
scene=bpy.data.scenes['Myakish - model'];bpy.context.window.scene=scene
col=bpy.data.collections['Myakish - Character'];root=bpy.data.objects['Myakish']
if bpy.context.object and bpy.context.object.mode!='OBJECT':bpy.ops.object.mode_set(mode='OBJECT')
meshes=[o for o in col.objects if o.type=='MESH']
for obj in bpy.context.selected_objects:obj.select_set(False)
for obj in meshes:obj.select_set(True)
bpy.context.view_layer.objects.active=next(o for o in meshes if o.name.startswith('Body - '))
bpy.ops.object.join();model=bpy.context.object;model.name='Myakish Mesh';model.data.name='Myakish - editable weighted mesh'
# One mesh and six shared materials keep a future game export inexpensive to draw.
bm=bmesh.new();bm.from_mesh(model.data);bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.000001);bm.to_mesh(model.data);bm.free();model.data.update()
for material in model.data.materials:material.use_backface_culling=True
arm=bpy.data.armatures.new('Myakish Rig');rig=bpy.data.objects.new('Myakish Rig',arm);col.objects.link(rig);rig.parent=root
for obj in bpy.context.selected_objects:obj.select_set(False)
rig.select_set(True);bpy.context.view_layer.objects.active=rig;bpy.ops.object.mode_set(mode='EDIT')
definitions=[
 ('Root',(0,0,0),(0,0,.35),None),
 ('Body_motion',(0,0,.35),(0,0,1.65),'Root'),
 ('Head',(0,0,1.65),(0,0,2.55),'Body_motion'),
 ('Right_shoulder',(-.82,-.15,1.61),(-1.02,-.29,1.27),'Body_motion'),
 ('Left_shoulder',(.82,-.15,1.61),(1.02,-.29,1.27),'Body_motion'),
 ('Right_foot_pivot',(-.37,-.20,.20),(-.37,-.20,.47),'Root'),
 ('Left_foot_pivot',(.37,-.20,.20),(.37,-.20,.47),'Root'),
 ('Scarf',(.16,-.73,1.38),(.16,-.73,1.66),'Body_motion'),
 ('Right_eyelid_pivot',(-.295,-.51,2.20),(-.295,-.51,2.42),'Head'),
 ('Left_eyelid_pivot',(.295,-.51,2.20),(.295,-.51,2.42),'Head')]
for name,head,tail,parent in definitions:
    bone=arm.edit_bones.new(name);bone.head=head;bone.tail=tail
    if parent:bone.parent=arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
model.parent=rig
modifier_kind=next(item.identifier for item in bpy.types.Modifier.bl_rna.properties['type'].enum_items if item.identifier=='ARMATURE')
modifier=model.modifiers.new('Myakish skin',modifier_kind);modifier.object=rig
arm.display_type=next(item.identifier for item in arm.bl_rna.properties['display_type'].enum_items if item.identifier=='STICK')
rig.show_in_front=False

for f in range(1,74):
    phase=(f-1)/72*math.tau;breath=.5-.5*math.cos(phase)
    body=rig.pose.bones['Body_motion'];body.scale=(1+.012*breath,1+.022*breath,1+.016*breath)
    body.rotation_quaternion=Euler((0,0,.004*math.sin(phase))).to_quaternion()
    body.keyframe_insert('scale',frame=f,group='Breathing');body.keyframe_insert('rotation_quaternion',frame=f,group='Breathing')
    head=rig.pose.bones['Head'];head.rotation_quaternion=Euler((.003*math.sin(phase),0,.004*math.sin(phase))).to_quaternion();head.keyframe_insert('rotation_quaternion',frame=f,group='Breathing')
    for side,label in [(-1,'Right'),(1,'Left')]:
        hand=rig.pose.bones[label+'_shoulder'];hand.rotation_quaternion=Euler((.008*breath,side*.022*breath,side*.012*math.sin(phase))).to_quaternion();hand.keyframe_insert('rotation_quaternion',frame=f,group='Soft arm motion')
        eye=rig.pose.bones[label+'_eyelid_pivot'];blink=1-.94*math.exp(-((f-52)/1.35)**4);eye.scale=(1,blink,1);eye.keyframe_insert('scale',frame=f,group='Blink')
    scarf=rig.pose.bones['Scarf'];scarf.rotation_quaternion=Euler((.008*math.sin(phase-.2)*math.sin(phase/2)**2,0,.008*breath)).to_quaternion();scarf.keyframe_insert('rotation_quaternion',frame=f,group='Scarf settle')
action=rig.animation_data.action;action.name='Idle';action.use_fake_user=True
scene.frame_start=1;scene.frame_end=72;scene.render.fps=30
for marker in list(scene.timeline_markers):scene.timeline_markers.remove(marker)
for name,frame in [('Exhale',1),('Inhale',37),('Blink',52),('Loop seam',73)]:scene.timeline_markers.new(name,frame=frame)
scene['myakish_stage']='Base model finished; one Idle action, 2.4 seconds'
rig['animation_notes']='Idle: breathing, tiny arm and scarf motion, one blink. Feet remain planted.'
rig['reference']='../concept-sheet-v1.png, selected Myakish; smaller mouth requested by user'
model['material_budget']=6;model['front_axis']='-Y';model['up_axis']='Z'
scene.frame_set(1)
scene.view_settings.view_transform='Standard';scene.view_settings.exposure=-.75
for node in scene.world.node_tree.nodes:
    if node.type=='BACKGROUND':node.inputs['Strength'].default_value=.35
for name,power in [('Myakish Key',400),('Myakish Fill',220),('Myakish Rim',450)]:
    obj=bpy.data.objects.get(name)
    if obj:obj.data.energy=power
for obj in bpy.context.selected_objects:obj.select_set(False)
model.select_set(True);bpy.context.view_layer.objects.active=model
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space=area.spaces.active;space.region_3d.view_location=Vector((0,-.03,1.38));space.region_3d.view_distance=5.2
        space.region_3d.view_rotation=Vector((4,-8,2)).to_track_quat('Z','Y');space.shading.type='MATERIAL'
        space.overlay.show_floor=False;space.overlay.show_extras=False;space.overlay.show_relationship_lines=False
scene.render.resolution_percentage=100;scene.render.filepath=OUT+'/preview-three-quarter.png'
model.data.calc_loop_triangles()
print(json.dumps({'mesh':model.name,'vertices':len(model.data.vertices),'triangles':len(model.data.loop_triangles),'materials':len(model.data.materials),'bones':len(arm.bones),'actions':[a.name for a in bpy.data.actions if a.users],'action_range':list(action.frame_range),'seconds':(action.frame_range[1]-action.frame_range[0])/30},ensure_ascii=False))
