import bpy
import bmesh
import math
from mathutils import Vector
from mathutils.bvhtree import BVHTree

model = bpy.data.objects['Myakish Mesh']
rig = bpy.data.objects['Myakish Rig']
mesh = model.data
assert model.mode == 'OBJECT'

body_name = 'Body - continuous two-lobed bread spirit'
hand_names = ('Right soft mitten', 'Left soft mitten')
scarf_names = ('Linen neckerchief wrap', 'Soft scarf knot',
               'Neckerchief left tail', 'Neckerchief right tail')
groups = {name: model.vertex_groups['Part | ' + name].index
          for name in (body_name, *hand_names, *scarf_names)}
body_group = model.vertex_groups['Body_motion'].index
head_group = model.vertex_groups['Head'].index
scarf_group = model.vertex_groups['Scarf'].index
cloth = next(i for i, material in enumerate(mesh.materials) if 'linen' in material.name)

def smooth(low, high, value):
    u = min(1, max(0, (value-low)/(high-low)))
    return u*u*(3-2*u)

def signed_power(value, exponent):
    return math.copysign(abs(value)**exponent, value)

def profile(x, y, z):
    # A shallow neck at the scarf and a fuller belly give the drape a place to sit.
    neck = math.exp(-((z-1.79)/.29)**2)
    belly = math.exp(-((z-1.02)/.43)**2)
    return (x*(1-.054*neck+.037*belly), y*(1-.024*neck+.032*belly), z)

def hand_position(co, sign):
    # Let the mittens hang from below the scarf without increasing the shoulder width.
    return (co.x-sign*.019, co.y-.008, 1.44+(co.z-1.44)*.94-.069)

bm = bmesh.new()
try:
    bm.from_mesh(mesh)
    deform = bm.verts.layers.deform.verify()
    body = [v for v in bm.verts if groups[body_name] in v[deform]]
    old_scarf = [v for v in bm.verts if any(groups[name] in v[deform] for name in scarf_names)]
    assert body and old_scarf
    if not model.get('neck_scarf_fit'):
        for v in body:
            v.co = profile(*v.co)
        for name, sign in zip(hand_names, (-1, 1)):
            for vertex in bm.verts:
                if groups[name] in vertex[deform]:
                    vertex.co = hand_position(vertex.co, sign)

    body_index = {v: i for i,v in enumerate(body)}
    body_faces = [tuple(body_index[v] for v in f.verts) for f in bm.faces
                  if all(v in body_index for v in f.verts)]
    hull = BVHTree.FromPolygons([v.co.copy() for v in body], body_faces)
    bmesh.ops.delete(bm, geom=old_scarf, context='VERTS')

    def at_radius(angle, z, offset):
        direction = Vector((math.sin(angle), -math.cos(angle), 0))
        hit, _, _, _ = hull.ray_cast(Vector((0,0,z)) + direction*3, -direction, 3)
        if hit is None:
            raise ValueError(f'Scarf wrap misses the neck at {angle:.3f}, {z:.3f}')
        return hit + direction*offset

    def on_front(x, z, depth):
        hit, _, _, _ = hull.ray_cast(Vector((x,-4,z)), Vector((0,1,0)), 4)
        if hit is None:
            raise ValueError(f'Scarf knot or tip misses the body at {x:.3f}, {z:.3f}')
        return (x, hit.y-depth, z)

    def cloth_vertex(part, position):
        vert = bm.verts.new(position)
        weights = vert[deform]
        weights[groups[part]] = 1
        neck_weight = smooth(1.64, 2.19, vert.co.z)
        # Match the skin's head weighting on the upper edge during the breathing pose.
        weights[scarf_group] = 1-neck_weight
        if neck_weight > 0:
            weights[head_group] = neck_weight
        return vert

    def add_face(verts):
        face = bm.faces.new(verts)
        face.material_index = cloth
        face.smooth = True
        return face

    def connect_rings(rings, closed):
        faces = []
        last_ring = len(rings) if closed else len(rings)-1
        count = len(rings[0])
        for i in range(last_ring):
            a, b = rings[i], rings[(i+1) % len(rings)]
            for j in range(count):
                k = (j+1) % count
                faces.append(add_face((a[j], a[k], b[k], b[j])))
        if not closed:
            faces.extend((add_face(list(reversed(rings[0]))), add_face(rings[-1])))
        return faces

    # A wide sweep across the front turns upward before the shoulder.
    wrap = []
    for i in range(96):
        angle = -math.pi + math.tau*i/96
        arc = abs(angle)
        front_amount = 1-smooth(.20, 1.43, arc)
        height = (1.545 + .267*smooth(.12, 1.38, arc)
                  - .030*smooth(1.5, math.pi, arc)
                  + .008*math.sin(2*angle)*front_amount)
        width = .052 + .025*front_amount
        ring = []
        for j in range(16):
            t = math.tau*j/16
            z = height + width*signed_power(math.sin(t), .73)
            outside = max(0, math.cos(t))
            crease = .006*math.cos(3*t+.75*math.sin(3*angle))*outside*front_amount
            depth = .007 + .027*signed_power(math.cos(t), .60) + crease
            ring.append(cloth_vertex(scarf_names[0], at_radius(angle, z, depth)))
        wrap.append(ring)
    new_faces = connect_rings(wrap, closed=True)

    # Flatten the knot towards the chest and tuck the beginning of both tips under it.
    knot = []
    for i in range(1, 18):
        t = math.pi*i/18
        ring = []
        for j in range(30):
            a = math.tau*j/30
            spread = math.sin(t)
            raw_x = .090*spread*math.cos(a)
            raw_z = .081*math.cos(t)
            x = .145 + raw_x - .38*raw_z
            z = 1.545 + raw_z + .18*raw_x
            depth = .051 + .050*spread*math.sin(a)
            ring.append(cloth_vertex(scarf_names[1], on_front(x,z,depth)))
        knot.append(ring)
    new_faces.extend(connect_rings(knot, closed=False))

    def tail(name, sign, length, reach):
        rings = []
        for i in range(21):
            t = i/20
            cx = .145 + sign*(.037 + reach*(.53*t+.47*t*t))
            cz = 1.527 - length*t + .024*math.sin(math.pi*t)
            width = (.093*math.sin(math.pi*t)**.76 +
                     .034*(1-t) + .006)
            center_depth = .041 + .082*math.sin(math.pi*t*.83)**1.4
            ring = []
            for j in range(16):
                a = math.tau*j/16
                u = math.cos(a)
                x = cx + width*u
                z = cz + sign*.33*width*u
                thickness = (.010+.014*math.sin(math.pi*t))*math.sin(a)
                ridge = .026*(1-u*u)*math.sin(math.pi*t)
                ring.append(cloth_vertex(name, on_front(x,z,center_depth+thickness+ridge)))
            rings.append(ring)
        return connect_rings(rings, closed=False)

    new_faces.extend(tail(scarf_names[2], -1, .458, .205))
    new_faces.extend(tail(scarf_names[3], 1, .339, .226))
    bmesh.ops.recalc_face_normals(bm, faces=new_faces)
    bm.to_mesh(mesh)
finally:
    bm.free()

mesh.update()
if 'belt_fit' in model:
    del model['belt_fit']
model['neck_scarf_fit'] = 'Wrap draped over the shoulders, with a knot and two folded tails.'
if 'The neck scarf follows the inhale.' not in rig['animation_notes']:
    rig['animation_notes'] += ' The neck scarf follows the inhale.'
action = rig.animation_data.action
bag = action.layers[0].strips[0].channelbag(rig.animation_data.action_slot)
for curve in bag.fcurves:
    if curve.group and curve.group.name == 'Belt | secondary motion':
        curve.group.name = 'Scarf | secondary motion'
bpy.context.view_layer.update()
print(f'Fitted neck scarf, adjusted both mittens and reshaped the body. {len(mesh.vertices)} vertices.')
