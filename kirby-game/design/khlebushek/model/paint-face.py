import bpy
import bmesh
import math
import numpy as np
from pathlib import Path
import struct
import tempfile
import zlib

SIZE = 1024
X_MIN, X_MAX = -.84, .84
Z_MIN, Z_MAX = 1.55, 2.64
BODY_GROUP = 'Body - continuous two-lobed bread spirit'
PAINT_UV = 'Face paint UV'

model = bpy.data.objects['Myakish Mesh']
rig = bpy.data.objects['Myakish Rig']
mesh = model.data
assert model.mode == 'OBJECT' and not mesh.uv_layers.get(PAINT_UV)
parts = {group.name.removeprefix('Part | '): group.index
         for group in model.vertex_groups if group.name.startswith('Part | ')}
sides = ('Right', 'Left')
mouth_name = 'Wide gentle open smile'
tongue_name = 'Rounded coral tongue'
features = [
    *(f'{side} {feature}' for side in sides
      for feature in ('dark oval eye', 'eye highlight', 'peach cheek', 'kind eyebrow')),
    mouth_name, tongue_name,
]
part_ids = {parts[name]: name for name in [BODY_GROUP, *features]}
indices = {name: set() for name in [BODY_GROUP, *features]}
for vertex in mesh.vertices:
    for membership in vertex.groups:
        part = part_ids.get(membership.group)
        if part is not None and membership.weight > .99:
            indices[part].add(vertex.index)
assert all(indices.values())
face_vertices = set().union(*(indices[name] for name in features))
assert indices[BODY_GROUP].isdisjoint(face_vertices)

def uv_for(co):
    return ((co.x - X_MIN) / (X_MAX - X_MIN), (co.z - Z_MIN) / (Z_MAX - Z_MIN))

screen = np.array([uv_for(v.co) for v in mesh.vertices]) * SIZE
mesh.calc_loop_triangles()
triangles = [tuple(tri.vertices) for tri in mesh.loop_triangles]

def rasterize(name):
    vertex_ids = indices[name]
    mask = np.zeros((SIZE, SIZE), dtype=np.float32)
    for tri in triangles:
        if not all(i in vertex_ids for i in tri):
            continue
        a, b, c = screen[list(tri)]
        low = np.maximum(0, np.floor(np.minimum(np.minimum(a,b),c)).astype(int))
        high = np.minimum(SIZE, np.ceil(np.maximum(np.maximum(a,b),c)).astype(int))
        x0, y0 = low
        x1, y1 = high
        if x1 <= x0 or y1 <= y0:
            continue
        y, x = np.ogrid[y0:y1, x0:x1]
        x = x + .5
        y = y + .5
        edges = [(q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0])
                 for p, q in ((a,b), (b,c), (c,a))]
        fill = ((edges[0] >= 0) & (edges[1] >= 0) & (edges[2] >= 0) |
                (edges[0] <= 0) & (edges[1] <= 0) & (edges[2] <= 0))
        mask[y0:y1, x0:x1] = np.maximum(mask[y0:y1, x0:x1], fill)
    return mask

lookup = {i: name for name in features for i in indices[name]}
colors = {}
for polygon in mesh.polygons:
    name = lookup.get(polygon.vertices[0])
    if name and name not in colors:
        mat = mesh.materials[polygon.material_index]
        bsdf = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
        colors[name] = tuple(bsdf.inputs['Base Color'].default_value[:3])

y, x = np.ogrid[:SIZE, :SIZE]
x = X_MIN + (X_MAX-X_MIN)*(x+.5)/SIZE
z = Z_MIN + (Z_MAX-Z_MIN)*(y+.5)/SIZE

def empty_layer():
    return np.zeros((SIZE, SIZE, 4), dtype=np.float32)

def paint(layer, color, mask):
    # Work in premultiplied linear color while blending the artwork.
    layer[:, :, :3] *= (1 - mask[:, :, None])
    layer[:, :, :3] += np.array(color) * mask[:, :, None]
    layer[:, :, 3] = mask + layer[:, :, 3] * (1-mask)

def soft_threshold(value):
    blend = np.clip(value, 0, 1)
    return blend*blend*(3-2*blend)

decoration = empty_layer()
open_eyes = empty_layer()
closed_eyes = empty_layer()
for side, sign in zip(sides, (-1, 1)):
    radius = np.sqrt(((x-sign*.515)/.157)**2 + ((z-1.955)/.105)**2)
    paint(decoration, (.86,.34,.19), .62*np.maximum(0, 1-radius*radius)**2)
    for suffix in ('kind eyebrow', 'dark oval eye', 'eye highlight'):
        name = f'{side} {suffix}'
        paint(decoration if suffix == 'kind eyebrow' else open_eyes,
              colors[name], rasterize(name))
    # Paint a curved closed eyelid, then blend to it near the end of the rig's blink.
    u = (x-sign*.295)/.108
    arch = 2.174 + .033*(1-u*u) + sign*.005*u
    lid_distance = np.sqrt((z-arch)**2 + (np.maximum(np.abs(u)-.91, 0)*.108)**2)
    paint(closed_eyes, colors[f'{side} dark oval eye'], soft_threshold((.014-lid_distance)/.003))

smile = rasterize(mouth_name)
paint(decoration, colors[mouth_name], smile)
paint(decoration, colors[tongue_name], smile*rasterize(tongue_name))

def png_chunk(kind, data):
    return (struct.pack('>I', len(data)) + kind + data +
            struct.pack('>I', zlib.crc32(kind + data)))

def packed_image(name, layer, folder):
    alpha = layer[:, :, 3]
    rgb = np.divide(layer[:, :, :3], alpha[:, :, None],
                    out=np.zeros_like(layer[:, :, :3]), where=alpha[:, :, None] > 0)
    # Copy the nearest painted color into transparent neighbors for texture filtering.
    filled = alpha > 0
    for _ in range(3):
        padded_rgb = np.pad(rgb, ((1,1),(1,1),(0,0)))
        padded_fill = np.pad(filled, 1)
        for dy, dx in ((1,0), (-1,0), (0,1), (0,-1)):
            rows = slice(1+dy, 1+dy+SIZE)
            cols = slice(1+dx, 1+dx+SIZE)
            new = ~filled & padded_fill[rows, cols]
            rgb[new] = padded_rgb[rows, cols][new]
            filled[new] = True
    srgb = np.where(rgb <= .0031308, rgb*12.92, 1.055*np.maximum(rgb,0)**(1/2.4)-.055)
    rgba = (np.clip(np.dstack((srgb, alpha)), 0, 1)*255+.5).astype(np.uint8)
    rows = b''.join(b'\x00' + row.tobytes() for row in rgba[::-1])
    path = folder / (name + '.png')
    path.write_bytes(b'\x89PNG\r\n\x1a\n' +
                     png_chunk(b'IHDR', struct.pack('>2I5B', SIZE, SIZE, 8, 6, 0, 0, 0)) +
                     png_chunk(b'IDAT', zlib.compress(rows)) + png_chunk(b'IEND', b''))
    image = bpy.data.images.load(str(path), check_existing=False)
    image.name = name
    image.pack()
    image.filepath = '//' + path.name
    return image

cache = Path(__file__).resolve().parents[3] / '.cache'
cache.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(prefix='myakish-paint-', dir=cache) as temporary:
    directory = Path(temporary)
    face_image = packed_image('Myakish face - smile brows and blush', decoration, directory)
    open_image = packed_image('Myakish face - eyes open', open_eyes, directory)
    closed_image = packed_image('Myakish face - eyelids closed', closed_eyes, directory)

body_polygon = next(p for p in mesh.polygons if all(i in indices[BODY_GROUP] for i in p.vertices))
surface = mesh.materials[body_polygon.material_index].copy()
surface.name = 'Myakish | bread with painted face'
mesh.materials.append(surface)
paint_material = len(mesh.materials)-1
uv_layer = mesh.uv_layers.new(name=PAINT_UV)
for polygon in mesh.polygons:
    is_body = all(i in indices[BODY_GROUP] for i in polygon.vertices)
    if is_body:
        polygon.material_index = paint_material
    is_front = is_body and sum(mesh.vertices[i].co.y for i in polygon.vertices) < 0
    # Blender initializes new UVs with a full square on some faces. Keep the rear outside the paint.
    for i in polygon.loop_indices:
        co = mesh.vertices[mesh.loops[i].vertex_index].co
        uv_layer.uv[i].vector = uv_for(co) if is_front else (-2, -2)

tree = surface.node_tree
nodes = tree.nodes
link = tree.links.new
shader = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
base_color = shader.inputs['Base Color'].links[0].from_socket

def node(kind, label, xy):
    result = nodes.new(kind)
    result.label = label
    result.location = xy
    return result

uv = node('ShaderNodeUVMap', 'Front of the bread', (-1350,400))
uv.uv_map = PAINT_UV
split = node('ShaderNodeSeparateXYZ', 'Face projection', (-1120,120))
link(uv.outputs['UV'], split.inputs[0])

driver = node('ShaderNodeValue', 'Idle eyelid scale', (-1360,-210))
driver.outputs[0].default_value = 1
driving = driver.outputs[0].driver_add('default_value').driver
variable = driving.variables.new()
variable.name = 'openness'
variable.type = 'SINGLE_PROP'
variable.targets[0].id = rig
variable.targets[0].data_path = 'pose.bones["Right_eyelid_pivot"].scale[1]'
driving.type = 'AVERAGE'

def math_node(operation, a, b, label, xy):
    result = node('ShaderNodeMath', label, xy)
    result.operation = operation
    for value, socket in zip((a,b), result.inputs):
        if isinstance(value, bpy.types.NodeSocket): link(value,socket)
        else: socket.default_value = value
    return result.outputs[0]

eye_center = (2.20-Z_MIN)/(Z_MAX-Z_MIN)
centered = math_node('SUBTRACT', split.outputs['Y'], eye_center, 'Center on eyes', (-920,100))
openness = math_node('MAXIMUM', driver.outputs[0], .13, 'Limit squash', (-1120,-120))
scaled = math_node('DIVIDE', centered, openness, 'Squash eyes with eyelids', (-720,120))
offset = math_node('ADD', scaled, eye_center, 'Restore eye center', (-540,120))
combined = node('ShaderNodeCombineXYZ', 'Animated eye UV', (-360,110))
link(split.outputs['X'], combined.inputs['X'])
link(offset, combined.inputs['Y'])
eye_blend = node('ShaderNodeMapRange', 'Fade from closed eyelids to eyes', (-720,-210))
eye_blend.interpolation_type = 'SMOOTHSTEP'
eye_blend.inputs['From Min'].default_value = .12
eye_blend.inputs['From Max'].default_value = .44
link(driver.outputs[0], eye_blend.inputs['Value'])
closed_blend = math_node('SUBTRACT', 1, eye_blend.outputs['Result'], 'Closed eyelid visibility', (-500,-250))

def image_node(image, uv_output, xy):
    tex = node('ShaderNodeTexImage', image.name, xy)
    tex.image = image
    tex.extension = 'CLIP'
    link(uv_output, tex.inputs['Vector'])
    return tex

faces = image_node(face_image, uv.outputs['UV'], (-390,690))
open_tex = image_node(open_image, combined.outputs[0], (-130,120))
closed_tex = image_node(closed_image, uv.outputs['UV'], (-130,-290))
open_alpha = math_node('MULTIPLY', open_tex.outputs['Alpha'], eye_blend.outputs[0], 'Open eyes opacity', (160,105))
closed_alpha = math_node('MULTIPLY', closed_tex.outputs['Alpha'], closed_blend, 'Closed eyelid opacity', (160,-280))

def layer_mix(before, texture, alpha, xy):
    mix = node('ShaderNodeMixRGB', texture.image.name, xy)
    link(alpha, mix.inputs[0])
    link(before, mix.inputs[1])
    link(texture.outputs['Color'], mix.inputs[2])
    return mix.outputs[0]

paint_color = layer_mix(base_color, faces, faces.outputs['Alpha'], (430,650))
paint_color = layer_mix(paint_color, open_tex, open_alpha, (645,650))
paint_color = layer_mix(paint_color, closed_tex, closed_alpha, (860,650))
shader.location = (1080,650)
next(n for n in nodes if n.type == 'OUTPUT_MATERIAL').location = (1410,650)
link(paint_color, shader.inputs['Base Color'])

bm = bmesh.new()
try:
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index in face_vertices], context='VERTS')
    bm.to_mesh(mesh)
finally:
    bm.free()
mesh.update()
for name in features:
    model.vertex_groups.remove(model.vertex_groups['Part | ' + name])
used_materials = {polygon.material_index for polygon in mesh.polygons}
for i in reversed(range(len(mesh.materials))):
    if i not in used_materials:
        mesh.materials.pop(index=i)
model['face_finish'] = 'Packed paint on the bread surface. The Idle eyelid scale drives the painted blink.'
model['material_budget'] = len(mesh.materials)
bpy.context.view_layer.update()
print(f'Painted {len(features)} facial features on the body. Removed {len(face_vertices)} floating vertices and packed 3 image layers.')
