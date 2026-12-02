import bpy, bmesh, math, json, os
from mathutils import Vector, Euler
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon
from mathutils.noise import noise

OUT = 'C:/repos/codex-playground/kirby-game/design/khlebushek/model'
os.makedirs(OUT, exist_ok=True)
scene = bpy.data.scenes.get('Myakish - model') or bpy.data.scenes.new('Myakish - model')
bpy.context.window.scene = scene
if bpy.context.object and bpy.context.object.mode != 'OBJECT': bpy.ops.object.mode_set(mode='OBJECT')
# Rebuilding only this asset preserves every pre-existing scene and object.
for col in list(scene.collection.children):
    if col.name.startswith('Myakish - '):
        for obj in list(col.all_objects): bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
model_col = bpy.data.collections.new('Myakish - Character'); scene.collection.children.link(model_col)
stage_col = bpy.data.collections.new('Myakish - Studio'); scene.collection.children.link(stage_col)
parts = []

def linear(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def rgb(h): return tuple(linear(int(h[i:i+2], 16) / 255) for i in (1, 3, 5))
def mix(a, b, t): return tuple(x * (1-t) + y * t for x, y in zip(a, b))
def smooth(a, b, x):
    t = max(0, min(1, (x-a)/(b-a))); return t*t*(3-2*t)

def material(name, color, rough=.8, grain=False, vertex=False):
    mat = bpy.data.materials.new('Myakish | ' + name); mat.use_nodes = True
    mat.diffuse_color = (*rgb(color), 1)
    node = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    node.inputs['Base Color'].default_value = (*rgb(color), 1)
    node.inputs['Roughness'].default_value = rough
    if 'Specular IOR Level' in node.inputs: node.inputs['Specular IOR Level'].default_value = .22
    if vertex:
        attr = mat.node_tree.nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'BreadColor'
        mat.node_tree.links.new(attr.outputs['Color'], node.inputs['Base Color'])
    if grain:
        tex = mat.node_tree.nodes.new('ShaderNodeTexNoise'); tex.inputs['Scale'].default_value = 115
        tex.inputs['Detail'].default_value = 2
        bump = mat.node_tree.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .12; bump.inputs['Distance'].default_value = .014
        mat.node_tree.links.new(tex.outputs['Fac'], bump.inputs['Height']); mat.node_tree.links.new(bump.outputs['Normal'], node.inputs['Normal'])
    return mat

bread = material('crumb and toasted crust', '#f9d99e', .82, True, True)
eyes = material('warm brown eyes and brows', '#543023', .55)
mouth_mat = material('open smile', '#913d28', .84)
tongue_mat = material('soft coral tongue', '#e98b6c', .82)
highlight = material('cream eye highlights', '#fff6dc', .4)
cloth = material('muted turquoise linen', '#779b89', .89, True)
cream = rgb('#ffe4af'); crust = rgb('#dc8b36'); crust_dark = rgb('#b96a2b')

def mesh_obj(name, vertices, faces, mat, bone='Body_motion', colors=None, weights=None):
    mesh = bpy.data.meshes.new(name); mesh.from_pydata(vertices, [], faces); mesh.update()
    bm = bmesh.new(); bm.from_mesh(mesh); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); bm.to_mesh(mesh); bm.free()
    obj = bpy.data.objects.new(name, mesh); model_col.objects.link(obj); mesh.materials.append(mat)
    for poly in mesh.polygons: poly.use_smooth = True
    if colors:
        attr = mesh.color_attributes.new(name='BreadColor', type='FLOAT_COLOR', domain='POINT')
        for i, c in enumerate(colors): attr.data[i].color = (*c, 1)
    if weights:
        for group_name, entries in weights.items():
            group = obj.vertex_groups.new(name=group_name)
            for index, weight in entries:
                if weight > .00001: group.add([index], weight, 'REPLACE')
    else: obj.vertex_groups.new(name=bone).add(list(range(len(mesh.vertices))), 1, 'REPLACE')
    obj.vertex_groups.new(name='Part | ' + name).add(list(range(len(mesh.vertices))), 1, 'REPLACE')
    parts.append(obj); return obj

def body_point(theta, alpha):
    z0 = 1.57 + 1.27 * math.cos(theta); r = math.sin(theta)
    width = 1.10 - .25 * math.exp(-((z0-1.85)/.37)**2) + .07 * math.exp(-((z0-2.45)/.28)**2)
    depth = .64 + .08 * math.exp(-((z0-1.15)/.6)**2)
    x = width * r * math.sin(alpha); y = -depth * r * math.cos(alpha)
    z = z0 - .23 * math.exp(-(x/.25)**2) * smooth(2.3, 2.65, z0)
    return (x, y, z)

segments, rings = 72, 48
vertices = [body_point(0, 0)]; metadata = [(0, 0)]
for i in range(1, rings):
    theta = math.pi * i / rings
    for j in range(segments):
        alpha = -math.pi + 2*math.pi*j/segments; vertices.append(body_point(theta, alpha)); metadata.append((theta, alpha))
bottom = len(vertices); vertices.append(body_point(math.pi, 0)); metadata.append((math.pi, 0))
faces = [(0, 1+j, 1+(j+1)%segments) for j in range(segments)]
for i in range(rings-2):
    for j in range(segments):
        a = 1+i*segments+j; b = 1+i*segments+(j+1)%segments; faces.append((a, a+segments, b+segments, b))
last = 1+(rings-2)*segments
faces.extend((last+j, bottom, last+(j+1)%segments) for j in range(segments))
colors = []; weights = {'Body_motion': [], 'Head': []}
for index, (point, meta) in enumerate(zip(vertices, metadata)):
    x, y, z = point; theta, alpha = meta
    front = (1-smooth(1.06, 1.34, abs(alpha))) * smooth(.09, .23, theta) * (1-smooth(2.92, 3.12, theta))
    grain = noise(Vector((x*13.1, y*13.1, z*13.1)))
    toast = mix(crust, crust_dark, .12 + .15*(1-math.cos(alpha))*.5 + .08*grain)
    c = mix(toast, cream, front); colors.append(tuple(max(0, v*(1+grain*.045)) for v in c))
    head = smooth(1.64, 2.19, z); weights['Body_motion'].append((index, 1-head)); weights['Head'].append((index, head))
body = mesh_obj('Body - continuous two-lobed bread spirit', vertices, faces, bread, colors=colors, weights=weights)
bvh = BVHTree.FromPolygons([v.co for v in body.data.vertices], [p.vertices[:] for p in body.data.polygons])

def face_point(x, z, lift=.012):
    hit, normal, _, _ = bvh.ray_cast(Vector((x, -5, z)), Vector((0, 1, 0)), 10)
    if hit is None: raise ValueError('Facial feature misses body: ' + str((x,z)))
    return (x, hit.y-lift, z)

def ellipsoid(name, center, scale, mat, color=None, bone='Body_motion', rotation=(0,0,0), seg=28, rows=16):
    rot = Euler(rotation).to_matrix(); verts = []; fs = []
    for i in range(rows+1):
        t = math.pi*(.00001 + (1-.00002)*i/rows)
        for j in range(seg):
            a = j*2*math.pi/seg; p = rot @ Vector((scale[0]*math.sin(t)*math.cos(a), scale[1]*math.sin(t)*math.sin(a), scale[2]*math.cos(t)))
            verts.append(tuple(p+Vector(center)))
    for i in range(rows):
        for j in range(seg):
            a=i*seg+j; b=i*seg+(j+1)%seg; fs.append((a,b,b+seg,a+seg))
    fs.extend([tuple(range(seg-1,-1,-1)),tuple(rows*seg+j for j in range(seg))])
    cs = [tuple(v*(1+.025*noise(Vector(p)*21)) for v in rgb(color)) for p in verts] if color else None
    return mesh_obj(name, verts, fs, mat, bone, cs)

for side, label in [(-1,'Right'),(1,'Left')]:
    ellipsoid(label+' soft mitten', (side*.98,-.29,1.44), (.245,.245,.34), bread, '#ffdfaa', label+'_shoulder', (0,-side*.45,0))
    ellipsoid(label+' toasted foot', (side*.37,-.20,.20), (.33,.445,.20), bread, '#df943f', label+'_foot_pivot', (0,0,-side*.13), seg=32)

def oval(name, cx, cz, rx, rz, mat, bone='Head', lift=.02, tilt=0, color_fn=None):
    verts=[face_point(cx,cz,lift+.007)]; cs=[color_fn(0) if color_fn else cream]; fs=[]; n=40; nr=4
    for k in range(1,nr+1):
        r=k/nr
        for j in range(n):
            a=j*2*math.pi/n; x=rx*r*math.cos(a); z=rz*r*math.sin(a)
            dx=x*math.cos(tilt)-z*math.sin(tilt); dz=x*math.sin(tilt)+z*math.cos(tilt)
            verts.append(face_point(cx+dx,cz+dz,lift+.007*(1-r*r))); cs.append(color_fn(r) if color_fn else cream)
    fs.extend((0,1+j,1+(j+1)%n) for j in range(n))
    for k in range(nr-1):
        for j in range(n):
            a=1+k*n+j;b=1+k*n+(j+1)%n;fs.append((a,b,b+n,a+n))
    return mesh_obj(name,verts,fs,mat,bone,cs if color_fn else None)

for side, label in [(-1,'Right'),(1,'Left')]:
    oval(label+' dark oval eye',side*.295,2.20,.105,.172,eyes,label+'_eyelid_pivot',.02,side*.10)
    oval(label+' eye highlight',side*.295-.028,2.27,.031,.044,highlight,label+'_eyelid_pivot',.036,side*.10)
    oval(label+' peach cheek',side*.515,1.955,.157,.105,bread,'Head',.006,color_fn=lambda r:mix(rgb('#efb380'),cream,smooth(0,1,r)))

def line(name, points, radius, mat, bone='Head'):
    curve=bpy.data.curves.new(name,'CURVE');curve.dimensions='3D';curve.resolution_u=16;curve.bevel_depth=radius;curve.bevel_resolution=3
    spline=curve.splines.new('POLY');spline.points.add(len(points)-1)
    for p, co in zip(spline.points,points):p.co=(*co,1)
    temp=bpy.data.objects.new(name,curve);model_col.objects.link(temp)
    mesh=bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    result=mesh_obj(name,[tuple(v.co) for v in mesh.vertices],[tuple(p.vertices) for p in mesh.polygons],mat,bone)
    bpy.data.objects.remove(temp,do_unlink=True);bpy.data.curves.remove(curve);bpy.data.meshes.remove(mesh)
    return result

for side,label in [(-1,'Right'),(1,'Left')]:
    points=[]
    for i in range(17):
        t=i/16;x=side*.315+(t-.5)*.17;z=2.48+.036*math.sin(t*math.pi)-side*.026*(t-.5);points.append(face_point(x,z,.023))
    line(label+' kind eyebrow',points,.018,eyes)

def bezier(a,b,c,d,n=18):
    return [tuple((1-t)**3*a[k]+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*d[k] for k in range(2)) for t in [i/n for i in range(n)]]
outline=bezier((-.245,2.015),(-.235,1.76),(-.12,1.69),(0,1.69))+bezier((0,1.69),(.13,1.69),(.235,1.76),(.245,2.015))+bezier((.245,2.015),(.10,1.93),(-.10,1.93),(-.245,2.015))
def polygon_patch(name, points, mat, lift):
    points=[(x*.70,1.82+(z-1.8525)*.68) for x,z in points]
    flat=[Vector((x,z,0)) for x,z in points]
    triangles=tessellate_polygon([flat]); index={tuple(v):i for i,v in enumerate(flat)}
    verts=[];faces=[];n=5
    # Subdivision keeps a facial patch outside the curved body between its boundary vertices.
    for tri in triangles:
        a,b,c=[flat[v if isinstance(v,int) else index[tuple(v)]] for v in tri];ids={}
        for i in range(n+1):
            for j in range(n+1-i):
                p=a+(b-a)*(i/n)+(c-a)*(j/n);ids[i,j]=len(verts);verts.append(face_point(p.x,p.y,lift))
        for i in range(n):
            for j in range(n-i):
                faces.append((ids[i,j],ids[i+1,j],ids[i,j+1]))
                if j<n-i-1:faces.append((ids[i+1,j],ids[i+1,j+1],ids[i,j+1]))
    return mesh_obj(name,verts,faces,mat,'Head')
polygon_patch('Wide gentle open smile',outline,mouth_mat,.019)
tongue=bezier((-.13,1.745),(-.11,1.84),(.11,1.84),(.13,1.745))+bezier((.13,1.745),(.065,1.68),(-.065,1.68),(-.13,1.745))
polygon_patch('Rounded coral tongue',tongue,tongue_mat,.029)

def body_radius(angle, z):
    direction = Vector((math.sin(angle), -math.cos(angle), 0))
    hit, _, _, _ = bvh.ray_cast(Vector((0, 0, z)) + direction * 3, -direction, 3)
    return math.hypot(hit.x, hit.y)

def fit_belt_wrap(point):
    x, y, z = point
    angle = math.atan2(x, -y)
    height = .97 + (z - 1.47) * .44
    gap = math.hypot(x, y) - body_radius(angle, z)
    # Seat the inner edge against the belly without moving the visible cloth surface.
    radius = body_radius(angle, height) + gap - .015 * (1 - smooth(.005, .025, gap))
    return (radius * math.sin(angle), -radius * math.cos(angle), height)

def fit_belt_tie(point):
    x, y, z = point
    height = .941 + (z - 1.38) * .73
    return (x, y + face_point(x, height)[1] - face_point(x, z)[1], height)

# The belt follows the continuous body surface below the mitten tips.
verts=[];fs=[];na=72;nb=10
for i in range(na):
    a=-math.pi+i*2*math.pi/na;zc=1.57-.20*((math.cos(a)+1)/2)**2
    for j in range(nb):
        b=j*2*math.pi/nb;z=zc+.053*math.sin(b);theta=math.acos((z-1.57)/1.27);x,y,_=body_point(theta,a)
        radial=.025+.022*math.cos(b);verts.append((x+radial*math.sin(a),y-radial*math.cos(a),z))
for i in range(na):
    for j in range(nb):fs.append((i*nb+j,((i+1)%na)*nb+j,((i+1)%na)*nb+(j+1)%nb,i*nb+(j+1)%nb))
mesh_obj('Linen neckerchief wrap',[fit_belt_wrap(point) for point in verts],fs,cloth,'Scarf')
knot_y=face_point(.16,1.38)[1]-.075
knot=ellipsoid('Soft scarf knot',(.16,knot_y,1.38),(.105,.073,.10),cloth,bone='Scarf',rotation=(0,-.35,0))
for vertex in knot.data.vertices: vertex.co=fit_belt_tie(vertex.co)
knot.data.update()
for side,name,length in [(-1,'left tail',.43),(1,'right tail',.32)]:
    vs=[];fs=[];nx=6;nt=16
    for back in [False,True]:
        for i in range(nt+1):
            t=i/nt;cx=.16+side*.27*t;cz=1.36-length*t;width=.105*math.sin(math.pi*t)**.7+.018*(1-t)+.003
            for j in range(nx+1):
                u=-1+2*j/nx;x=cx+u*width;z=cz+side*u*width*.33
                y=face_point(x,z)[1]-.060-.10*math.sin(math.pi*t)-.022*(1-u*u)+(.025 if back else 0)
                vs.append((x,y,z))
    layer=(nt+1)*(nx+1)
    for k in range(2):
        for i in range(nt):
            for j in range(nx):
                a=k*layer+i*(nx+1)+j;quad=(a,a+1,a+nx+2,a+nx+1);fs.append(quad if k==0 else tuple(reversed(quad)))
    boundary=list(range(nx+1))+[i*(nx+1)+nx for i in range(1,nt+1)]+[nt*(nx+1)+j for j in range(nx-1,-1,-1)]+[i*(nx+1) for i in range(nt-1,0,-1)]
    for a,b in zip(boundary,boundary[1:]+boundary[:1]):fs.append((a,b,b+layer,a+layer))
    mesh_obj('Neckerchief '+name,[fit_belt_tie(point) for point in vs],fs,cloth,'Scarf')

scene['myakish_asset']='Base model of selected Myakish, modeled from concept-sheet-v1.png'
scene['myakish_stage']='geometry built; rig and Idle next'
scene.frame_start=1;scene.frame_end=72;scene.render.fps=30
world=bpy.data.worlds.new('Myakish warm studio');scene.world=world;world.use_nodes=True
background=next(n for n in world.node_tree.nodes if n.type=='BACKGROUND');background.inputs['Color'].default_value=(*rgb('#fff5df'),1);background.inputs['Strength'].default_value=.65
def stage_object(name,data):
    o=bpy.data.objects.new(name,data);stage_col.objects.link(o);return o
ground_mesh=bpy.data.meshes.new('Studio ground');ground_mesh.from_pydata([(-200,-200,-.013),(200,-200,-.013),(200,200,-.013),(-200,200,-.013)],[],[(0,1,2,3)])
ground=stage_object('Myakish studio ground',ground_mesh);ground.data.materials.append(material('warm paper backdrop','#f5e9d3',.95))
for name,loc,power,size,color in [('Key',(-3,-4,6),650,4.5,'#fff1d8'),('Fill',(4,-3,4),420,5,'#eef6ff'),('Rim',(1,3,5),750,3.5,'#ffe2b8')]:
    data=bpy.data.lights.new('Myakish '+name,'AREA');data.energy=power;data.shape='DISK';data.size=size;data.color=tuple(int(color[i:i+2],16)/255 for i in (1,3,5))
    light=stage_object('Myakish '+name,data);light.location=loc;light.rotation_euler=(Vector((0,0,1.35))-light.location).to_track_quat('-Z','Y').to_euler()
camera_data=bpy.data.cameras.new('Myakish portrait camera');camera=stage_object('Myakish portrait camera',camera_data);camera.location=(4.5,-8,3.6);camera.rotation_euler=(Vector((0,-.03,1.38))-camera.location).to_track_quat('-Z','Y').to_euler();camera_data.type='ORTHO';camera_data.ortho_scale=3.75;scene.camera=camera
scene.render.resolution_x=1000;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.filepath=OUT+'/preview-three-quarter.png';scene.render.film_transparent=False
if hasattr(scene,'eevee') and hasattr(scene.eevee,'taa_render_samples'):scene.eevee.taa_render_samples=64
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_location=Vector((0,0,1.4));area.spaces.active.region_3d.view_distance=5.6;area.spaces.active.region_3d.view_rotation=Vector((4,-8,2.5)).to_track_quat('Z','Y');area.spaces.active.shading.type='MATERIAL'
for obj in bpy.context.selected_objects:obj.select_set(False)
root=bpy.data.objects.new('Myakish',None);model_col.objects.link(root)
for obj in parts:obj.parent=root
body.select_set(True);bpy.context.view_layer.objects.active=body
print(json.dumps({'scene':scene.name,'model_parts':len(parts),'vertices':sum(len(o.data.vertices) for o in parts),'materials':6,'stage':'geometry complete'},ensure_ascii=False))
