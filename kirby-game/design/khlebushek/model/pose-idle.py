import bpy
import math
from mathutils import Euler, Vector

scene = bpy.data.scenes['Myakish - model']
rig = bpy.data.objects['Myakish Rig']
mesh = bpy.data.objects['Myakish Mesh']
anim = rig.animation_data
action = anim.action
assert action and action.name == 'Idle'

# These transforms are expressed along the model's XYZ axes, not the bones' local axes.
def pose(bone_name, offset, angles, scale, frame, group):
    bone = rig.pose.bones[bone_name]
    axes = bone.bone.matrix_local.to_3x3()
    orientation = axes.to_quaternion()
    bone.location = axes.inverted() @ Vector(offset)
    turn = Euler(tuple(math.radians(a) for a in angles)).to_quaternion()
    bone.rotation_mode = 'QUATERNION'
    bone.rotation_quaternion = orientation.inverted() @ turn @ orientation
    stretch = Vector(scale)
    bone.scale = tuple(sum(axes[row][col] ** 2 * stretch[row] for row in range(3))
                       for col in range(3))
    for channel in ('location', 'rotation_quaternion', 'scale'):
        bone.keyframe_insert(channel, frame=frame, group=group)

ZERO = (0, 0, 0)
UNIT = (1, 1, 1)
# 01: weight on the left foot. 02: weight on the right, with the inhale and blink.
# 03: exhale to the center, eyes open and a smaller smile.
poses = [
    dict(frame=1, shift=(.142, .003, -.019), body_turn=(.3,2.7,.3),
         stretch=(1.012,1.012,.994), head=(.7,.5,-1.7), arms=(1,3),
         scarf=(.15,.12,0), smile=1.0),
    dict(frame=37, shift=(-.146,-.017,.009), body_turn=(-.7,-2.8,-.4),
         stretch=(1.040,1.055,1.022), head=(-3.5,-.4,-1.5), arms=(7.5,6.6),
         scarf=(-.25,-.25,0), smile=1.08),
    dict(frame=60, shift=(.008,.002,-.012), body_turn=(.5,.1,.25),
         stretch=(1.013,1.009,.993), head=(.85,.30,-.3), arms=(1.5,1.8),
         scarf=(.1,.07,0), smile=.87),
]
poses.append({**poses[0], 'frame':73})

strip = action.layers[0].strips[0]
channels = strip.channelbag(anim.action_slot)
for curve in list(channels.fcurves):
    channels.fcurves.remove(curve)

for key in poses:
    frame = key['frame']
    pose('Body_motion', key['shift'], key['body_turn'], key['stretch'], frame, 'Body | breath and weight')
    pose('Head', ZERO, key['head'], UNIT, frame, 'Head | follow through')
    for side, sign, lift in zip(('Right','Left'), (1,-1), key['arms']):
        pitch = -.6 if frame == 37 else 0
        pose(side+'_shoulder', ZERO, (pitch, sign*lift, 0), UNIT, frame, 'Arms | follow the inhale')
    pose('Scarf', ZERO, key['scarf'], UNIT, frame, 'Scarf | secondary motion')
    rig['Idle smile size'] = key['smile']
    rig.keyframe_insert(data_path='["Idle smile size"]', frame=frame, group='Face | smile')

for frame, openness in ((1,1.0),(32,1.0),(35,.69),(37,.06),(38,.06),(40,.45),(43,1.0),(60,1.0),(73,1.0)):
    for side in ('Right','Left'):
        eye = rig.pose.bones[side+'_eyelid_pivot']
        eye.scale = (1, openness, 1)
        eye.keyframe_insert('scale', frame=frame, group='Face | blink')

def smooth_curves(curves):
    # Flat tangents at the seam join both ends at the same pose and velocity.
    for curve in curves:
        points = curve.keyframe_points
        for point in points:
            point.interpolation = 'BEZIER'
            point.handle_left_type = point.handle_right_type = 'AUTO_CLAMPED'
        for i, neighbor in ((0,1), (-1,-2)):
            point = points[i]
            length = abs(points[neighbor].co.x - point.co.x)/3
            point.handle_left_type = point.handle_right_type = 'FREE'
            point.handle_left = (point.co.x-length, point.co.y)
            point.handle_right = (point.co.x+length, point.co.y)
        curve.update()

smooth_curves(channels.fcurves)

def eased_load(value):
    u = min(1, max(0, (value-.075)/.90))
    return u*u*(3-2*u)

body = rig.pose.bones['Body_motion']
body_axes = body.bone.matrix_local.to_3x3()
body_curve_path = body.path_from_id('location')
shift_curves = [channels.fcurves.find(body_curve_path, index=i) for i in range(3)]
for side, sign in (('Right',-1),('Left',1)):
    name = side+'_foot_pivot'
    center = rig.pose.bones[name].bone.head_local.copy()
    group = mesh.vertex_groups[name].index
    sole = [v.co-center for v in mesh.data.vertices if any(g.group==group and g.weight>.999 for g in v.groups)]
    assert sole
    toe_pad = Vector((-.04*sign,-.22,-center.z))
    for frame in range(1,74):
        lateral_shift = (body_axes @ Vector(tuple(c.evaluate(frame) for c in shift_curves))).x
        bias = sign*lateral_shift / (.142 if lateral_shift>=0 else .146)
        load, release = eased_load(bias), eased_load(-bias)
        # A loaded foot widens slightly; the opposite heel comes up over the toe pad.
        pitch, inward = 15*release, -2.6*sign*release
        axes = Euler((math.radians(pitch),math.radians(inward),0)).to_matrix()
        stretch = Vector((1+.025*load, 1+.017*load, 1-.042*load))
        def transformed(point):
            return axes @ Vector(tuple(a*b for a,b in zip(point,stretch)))
        offset = toe_pad-transformed(toe_pad)
        offset.z = -center.z-min(transformed(v).z for v in sole)
        pose(name, offset, (pitch,inward,0), stretch, frame, 'Feet | weight and toe roll')

smooth_curves(c for c in channels.fcurves if '_foot_pivot' in c.data_path)

# Scale only the painted smile, inside a UV region clear of the eyes and cheeks.
surface = next(material for material in mesh.data.materials if 'painted face' in material.name)
tree = surface.node_tree
nodes = tree.nodes
if not nodes.get('Idle smile size'):
    link = tree.links.new
    face = next(node for node in nodes if node.type == 'TEX_IMAGE' and 'smile brows' in node.image.name)
    source_uv = face.inputs['Vector'].links[0].from_socket

    def node(kind, label, xy):
        result = nodes.new(kind)
        result.name = result.label = label
        result.location = xy
        return result

    center = (.5, (1.82-1.55)/1.09, 0)
    value = node('ShaderNodeValue', 'Idle smile size', (-1330,1240))
    driver = value.outputs[0].driver_add('default_value').driver
    driver.type = 'AVERAGE'
    variable = driver.variables.new()
    variable.name = 'smile_size'
    variable.type = 'SINGLE_PROP'
    variable.targets[0].id = rig
    variable.targets[0].data_path = '["Idle smile size"]'

    inverse = node('ShaderNodeMath', 'Inverse smile size', (-1150,1240))
    inverse.operation = 'DIVIDE'
    inverse.inputs[0].default_value = 1
    link(value.outputs[0], inverse.inputs[1])

    offset = node('ShaderNodeVectorMath', 'Center smile UV', (-1150,1020))
    offset.operation = 'SUBTRACT'
    link(source_uv, offset.inputs[0])
    offset.inputs[1].default_value = center

    scale = node('ShaderNodeVectorMath', 'Scale smile UV', (-950,1140))
    scale.operation = 'SCALE'
    link(offset.outputs['Vector'], scale.inputs[0])
    link(inverse.outputs[0], scale.inputs['Scale'])

    recenter = node('ShaderNodeVectorMath', 'Restore smile center UV', (-760,1130))
    recenter.operation = 'ADD'
    link(scale.outputs['Vector'], recenter.inputs[0])
    recenter.inputs[1].default_value = center

    distance = node('ShaderNodeVectorMath', 'Distance from smile center', (-950,900))
    distance.operation = 'LENGTH'
    link(offset.outputs['Vector'], distance.inputs[0])

    falloff = node('ShaderNodeMapRange', 'Restrict UV change to the smile', (-750,900))
    falloff.interpolation_type = 'SMOOTHSTEP'
    falloff.inputs['From Min'].default_value = .148
    falloff.inputs['From Max'].default_value = .20
    falloff.inputs['To Min'].default_value = 1
    falloff.inputs['To Max'].default_value = 0
    link(distance.outputs['Value'], falloff.inputs['Value'])

    mix = node('ShaderNodeMixRGB', 'Apply smile size inside its UV region', (-530,1030))
    link(falloff.outputs[0], mix.inputs[0])
    link(source_uv, mix.inputs[1])
    link(recenter.outputs['Vector'], mix.inputs[2])
    link(mix.outputs[0], face.inputs['Vector'])

scene.frame_start = 1
scene.frame_end = 72
scene.render.fps = 30
for marker in list(scene.timeline_markers):
    if marker.name in ('Exhale','Inhale','Blink','Loop seam') or marker.name.startswith('Idle |'):
        scene.timeline_markers.remove(marker)
for frame, label in ((1,'01 - Left support'),(37,'02 - Right support and blink'),
                     (60,'03 - Both feet, exhale'),(73,'Loop seam')):
    scene.timeline_markers.new('Idle | '+label, frame=frame)
rig['animation_notes'] = 'Idle from the storyboard: left support, right support with blink, exhale on both feet. The unloaded heel rolls over the toe pad.'
rig['idle_reference'] = '../animations/01-ground-movement.png, row Idle, poses 01-03'
scene['myakish_stage'] = 'One Idle action from the three storyboard poses; 2.4 seconds'
scene.frame_set(1)
print('Idle: storyboard keys at 1, 37, 60 and matching loop seam at 73.')
