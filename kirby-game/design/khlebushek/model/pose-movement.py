import bpy
import math
from mathutils import Euler, Vector

scene = bpy.data.scenes['Myakish - model']
rig = bpy.data.objects['Myakish Rig']
mesh = bpy.data.objects['Myakish Mesh']
anim = rig.animation_data
idle = bpy.data.actions['Idle']
assert scene.render.fps == 30 and mesh.get('neck_scarf_fit')

# Distances describe two steps. The engine or a preview adds this travel to the in-place clip.
GAITS = {
    'Walk': dict(frames=36, duty=.62, reach=.265, lift=.26, direction=1,
                 body_sway=.122, arm_swing=12, poses=(1,12,19),
                 labels=('Heel contact', 'Passing step', 'Opposite contact')),
    'Run': dict(frames=24, duty=.40, reach=.375, lift=.47, direction=1,
                body_sway=.073, arm_swing=22, poses=(4,12,15),
                labels=('Compression', 'Flight', 'Opposite landing')),
    'WalkBackward': dict(frames=42, duty=.67, reach=.207, lift=.25, direction=-1,
                         body_sway=.099, arm_swing=8, poses=(1,15,22),
                         labels=('Reach back', 'Weight transfer', 'Opposite step')),
}

ZERO = (0,0,0)
UNIT = (1,1,1)
SIDES = (('Left',1),('Right',-1))

def ease(x):
    x = min(1,max(0,x))
    return x*x*(3-2*x)

def profile(value, keys):
    for (a,y), (b,z) in zip(keys, keys[1:]):
        if value <= b:
            return y + (z-y)*ease((value-a)/(b-a))
    return keys[-1][1]

def rotation(angles):
    return Euler(tuple(math.radians(a) for a in angles)).to_quaternion()

def pose(name, offset, angles, scale, frame, group):
    bone = rig.pose.bones[name]
    basis = bone.bone.matrix_local.to_3x3()
    orientation = basis.to_quaternion()
    bone.rotation_mode = 'QUATERNION'
    bone.location = basis.inverted() @ Vector(offset)
    bone.rotation_quaternion = orientation.inverted() @ rotation(angles) @ orientation
    stretch = Vector(scale)
    bone.scale = tuple(sum(basis[row][col]**2*stretch[row] for row in range(3)) for col in range(3))
    for channel in ('location','rotation_quaternion','scale'):
        bone.keyframe_insert(channel,frame=frame,group=group)

def prepare_scarf_tips():
    tips = (('Left', 'Neckerchief left tail', (.106,-.735,1.52),(-.10,-.78,1.12)),
            ('Right','Neckerchief right tail',(.184,-.730,1.52),(.39,-.77,1.20)))
    if all(rig.data.bones.get('Scarf_tip_'+side) for side, *_ in tips):
        return
    view = bpy.context.view_layer
    old_active = view.objects.active
    selected = list(bpy.context.selected_objects)
    for obj in selected:
        obj.select_set(False)
    rig.select_set(True)
    view.objects.active = rig
    try:
        bpy.ops.object.mode_set(mode='EDIT')
        for side, part, head, tail in tips:
            bone = rig.data.edit_bones.new('Scarf_tip_'+side)
            bone.head, bone.tail = head, tail
            bone.parent = rig.data.edit_bones['Scarf']
        bpy.ops.object.mode_set(mode='OBJECT')
        base = mesh.vertex_groups['Scarf']
        for side, part, head, tail in tips:
            label = mesh.vertex_groups['Part | '+part].index
            tip = mesh.vertex_groups.new(name='Scarf_tip_'+side)
            for vertex in mesh.data.vertices:
                if not any(group.group == label for group in vertex.groups):
                    continue
                weight = ease((head[2]-vertex.co.z-.055)/(head[2]-tail[2]-.035))
                if weight > 0:
                    tip.add([vertex.index],weight,'REPLACE')
                    base.add([vertex.index],1-weight,'REPLACE')
    finally:
        if rig.mode == 'EDIT':
            bpy.ops.object.mode_set(mode='OBJECT')
        rig.select_set(False)
        for obj in selected:
            obj.select_set(True)
        view.objects.active = old_active

prepare_scarf_tips()

def prepare_insteps():
    if all(rig.data.bones.get(side+'_instep') for side, _ in SIDES):
        return
    view = bpy.context.view_layer
    old_active = view.objects.active
    selected = list(bpy.context.selected_objects)
    for obj in selected:
        obj.select_set(False)
    rig.select_set(True)
    view.objects.active = rig
    try:
        bpy.ops.object.mode_set(mode='EDIT')
        for side, _ in SIDES:
            parent = rig.data.edit_bones[side+'_foot_pivot']
            bone = rig.data.edit_bones.new(side+'_instep')
            bone.head = parent.head + Vector((0,0,.12))
            bone.tail = bone.head + Vector((0,0,.16))
            bone.parent = parent
        bpy.ops.object.mode_set(mode='OBJECT')
        for side, _ in SIDES:
            base = mesh.vertex_groups[side+'_foot_pivot']
            label = mesh.vertex_groups['Part | '+side+' toasted foot'].index
            instep = mesh.vertex_groups.new(name=side+'_instep')
            for vertex in mesh.data.vertices:
                if not any(group.group == label for group in vertex.groups):
                    continue
                weight = ease((vertex.co.z-.235)/.155)
                if weight > 0:
                    instep.add([vertex.index],weight,'REPLACE')
                    base.add([vertex.index],1-weight,'REPLACE')
    finally:
        if rig.mode == 'EDIT':
            bpy.ops.object.mode_set(mode='OBJECT')
        rig.select_set(False)
        for obj in selected:
            obj.select_set(True)
        view.objects.active = old_active

prepare_insteps()

# Switching from a gait back to Idle must reset the new controls to their rest transforms.
anim.action = idle
for frame in (1,73):
    for side, _ in SIDES:
        pose(side+'_instep',ZERO,ZERO,UNIT,frame,'Feet | instep rest')
        pose('Scarf_tip_'+side,ZERO,ZERO,UNIT,frame,'Scarf | cotton tips rest')
if not idle.asset_data:
    idle.asset_mark()

feet = {}
for side, sign in SIDES:
    bone_name = side+'_foot_pivot'
    center = rig.pose.bones[bone_name].bone.head_local.copy()
    group = mesh.vertex_groups[bone_name].index
    shell = [tuple(v.co-center) for v in mesh.data.vertices
             if v.co.z<.20 and any(g.group==group and g.weight>.999 for g in v.groups)]
    assert shell
    feet[side] = center, shell

def foot_sample(phase, gait, side, sign):
    duty, reach, travel = gait['duty'], gait['reach'], gait['direction']
    speed = 2*reach/duty
    contact = phase <= duty
    if contact:
        u = phase/duty
        forward = reach - speed*phase
        lift = 0
        pitch = profile(u, ((0,-9),(.25,0),(.57,0),(1,15)))*travel
        compression = math.sin(math.pi*u)**2
        inward = 0
    else:
        u = (phase-duty)/(1-duty)
        # Match the slope of the planted stride as the foot leaves and approaches the ground.
        forward = (-reach + 2*reach*ease(u)
                   - speed*(1-duty)*(2*u**3-3*u*u+u))
        lift = gait['lift']*math.sin(math.pi*u)**1.65
        pitch = profile(u, ((0,15),(.29,24 if gait['frames']==24 else 19),(.73,-16),(1,-9)))*travel
        compression = 0
        inward = -.023*sign*math.sin(math.pi*u)**2
    angles = (pitch, 0, 0)
    basis = rotation(angles).to_matrix()
    stretch = (1+.023*compression,1+.014*compression,1-.045*compression)
    center, shell = feet[side]
    rotated = [basis @ Vector(tuple(a*b for a,b in zip(point,stretch))) for point in shell]
    lo = min(point.z for point in rotated)
    # Use the bottom patch centroid, so rolling from heel to toe does not translate the ground contact.
    weighted = [(p,max(0,1-(p.z-lo)/.011)**2) for p in rotated if p.z-lo<.011]
    total = sum(weight for p,weight in weighted)
    pad_x = sum(p.x*weight for p,weight in weighted)/total
    pad_y = sum(p.y*weight for p,weight in weighted)/total
    offset = (inward-pad_x, -travel*forward-pad_y, lift-center.z-lo)
    return offset, angles, stretch

def body_sample(name, gait, t):
    turn = math.tau*t
    side = math.sin(turn+.24)
    half_step = (2*t)%1
    stride = math.cos(turn-.13)
    if name == 'Run':
        bob = -.035 + .052*math.cos(math.tau*(half_step-.83))
        stretch = 1 + .026*math.cos(math.tau*(half_step-.76))
        lean = 6.7 + 1.0*math.cos(2*turn-.9)
        travel_lean = -.096
    else:
        bob = -.039 + .054*math.sin(math.pi*half_step)**2
        stretch = .999+.026*math.sin(math.pi*half_step)**2
        lean = (2.1 if name=='Walk' else -2.0) + .62*math.cos(2*turn-1.0)
        travel_lean = -.036 if name=='Walk' else .021
    offset = (gait['body_sway']*side, travel_lean+.021*math.sin(2*turn-.4), bob)
    body_angles = (lean, side*(2.5 if name=='Run' else 3.4), -2.9*stride*gait['direction'])
    body_scale = (1+.52*(1-stretch),1+.45*(1-stretch),stretch)
    head_yaw = (10.6+3.1*stride) if name=='WalkBackward' else 1.8*stride
    head = (-.53*lean+.8*math.sin(2*turn-.8), -1.6*side, head_yaw)
    return offset, body_angles, body_scale, head, stride

def instep_offset(side, sign, foot_pos, foot_angles, foot_scale, body_pos, body_angles, body_scale):
    center, _ = feet[side]
    pivot = rig.pose.bones['Body_motion'].bone.head_local
    anchor = Vector((.225*sign,-.066,.412)) - pivot
    body_target = pivot + Vector(body_pos) + rotation(body_angles) @ Vector(tuple(a*b for a,b in zip(anchor,body_scale)))
    basis = rotation(foot_angles)
    high_point = Vector((0,0,.198*foot_scale[2]))
    foot_top = center + Vector(foot_pos) + basis @ high_point
    shift = body_target - foot_top
    # Keep the sole solid. The upper cushion follows the belly as the foot reaches.
    shift.z = max(-.038, min(.22, shift.z))
    shift.x *= .82
    shift.y *= .96
    if shift.length > .53:
        shift.length = .53
    return tuple(a/b for a,b in zip(basis.inverted() @ shift,foot_scale))

def smooth_cycles(curves):
    for curve in curves:
        keys = curve.keyframe_points
        for key in keys:
            key.interpolation = 'BEZIER'
            key.handle_left_type = key.handle_right_type = 'AUTO_CLAMPED'
        # Use the same one-sided velocity on either side of the loop seam.
        a,b = keys[0],keys[-1]
        left = (b.co.y-keys[-2].co.y)/(b.co.x-keys[-2].co.x)
        right = (keys[1].co.y-a.co.y)/(keys[1].co.x-a.co.x)
        slope = (left+right)*.5
        if left*right <= 0:
            slope = 0
        width = (keys[1].co.x-a.co.x)/3
        for key in (a,b):
            key.handle_left_type = key.handle_right_type = 'FREE'
            key.handle_left = (key.co.x-width,key.co.y-slope*width)
            key.handle_right = (key.co.x+width,key.co.y+slope*width)
        curve.update()

def build_action(name, gait):
    old = bpy.data.actions.get(name)
    if old:
        assert old.get('myakish_movement') and anim.action != old
        bpy.data.actions.remove(old)
    action = bpy.data.actions.new(name)
    anim.action = action
    frames = gait['frames']
    for tick in range(2*frames+1):
        frame = 1+tick/2
        t = (tick%(2*frames))/(2*frames)
        body_pos, body_angles, body_scale, head, stride = body_sample(name,gait,t)
        pose('Body_motion',body_pos,body_angles,body_scale,frame,'Body | weight transfer')
        pose('Head',ZERO,head,UNIT,frame,'Head | follow through')
        for side,sign in SIDES:
            phase = (t + (0 if sign==1 else .5)) % 1
            offset, angles, stretch = foot_sample(phase,gait,side,sign)
            pose(side+'_foot_pivot',offset,angles,stretch,frame,'Feet | contact and swing')
            instep = instep_offset(side,sign,offset,angles,stretch,body_pos,body_angles,body_scale)
            pose(side+'_instep',instep,ZERO,UNIT,frame,'Feet | instep and belly contact')
            arm_pitch = -sign*stride*gait['arm_swing']*gait['direction']
            arm_spread = -sign*(4.2 if name=='WalkBackward' else 1.5)
            pose(side+'_shoulder',ZERO,(arm_pitch,arm_spread,0),UNIT,frame,'Arms | counter swing')
            flutter = math.sin(2*math.tau*t - .8*sign)
            tip = ((12 if name=='Run' else 4)+3.6*flutter, 4*sign*flutter, sign*(5 if name=='Run' else 2))
            pose('Scarf_tip_'+side,ZERO,tip,UNIT,frame,'Scarf | cotton tips')
            eye = rig.pose.bones[side+'_eyelid_pivot']
            openness = .89 if name=='Run' else 1
            eye.scale = (1,openness,1)
            eye.keyframe_insert('scale',frame=frame,group='Face | expression')
        pose('Scarf',ZERO,(.35*math.sin(math.tau*t-.4), .3*math.sin(math.tau*t),0),UNIT,frame,'Scarf | collar')
        rig['Idle smile size'] = .81 if name=='WalkBackward' else (1.13 if name=='Run' else 1.02)
        rig.keyframe_insert(data_path='["Idle smile size"]',frame=frame,group='Face | expression')
    action.use_fake_user = True
    action.asset_mark()
    action.asset_data.description = f'Myakish {name}, two-step in-place loop. Forward axis -Y.'
    action['myakish_movement'] = True
    action['stride_distance'] = gait['direction']*2*gait['reach']/gait['duty']
    action['forward_axis'] = '-Y'
    action['pose_frames'] = gait['poses']
    action['playback_end'] = frames
    for frame, label in zip(gait['poses'], gait['labels']):
        action.pose_markers.new(label).frame = frame
    smooth_cycles(action.layers[0].strips[0].channelbag(anim.action_slot).fcurves)
    return action

anim.action = idle
for name, gait in GAITS.items():
    build_action(name,gait)
    anim.action = idle
anim.action = idle
idle['playback_end'] = int(idle.frame_range[1])-1
# The timeline is scene-wide. Open on the full Idle cycle without repeating its closing key.
scene.use_preview_range = False
scene.frame_start = 1
scene.frame_end = idle['playback_end']
scene.frame_preview_start = scene.frame_start
scene.frame_preview_end = scene.frame_end
for marker in list(scene.timeline_markers):
    if marker.name.startswith(('Idle |','Movement |')):
        scene.timeline_markers.remove(marker)
for f, label in ((1,'01 - Left support'),(37,'02 - Right support and blink'),
                 (60,'03 - Both feet, exhale'),(73,'Loop seam')):
    scene.timeline_markers.new('Idle | '+label, frame=f)
scene.frame_set(1)
rig['movement_notes'] = 'Walk, Run and WalkBackward have two alternating steps per cycle, in place. stride_distance is signed along -Y.'
print('Added Walk, Run and WalkBackward. The Idle action is retained.')
