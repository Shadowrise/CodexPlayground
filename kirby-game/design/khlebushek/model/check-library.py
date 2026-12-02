"""Measure skin contact, scarf clearance and loop closure on the authored rig."""
import bpy
import json
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform

scene=bpy.data.scenes['Myakish - model']
rig=bpy.data.objects['Myakish Rig']
mesh=bpy.data.objects['Myakish Mesh']
data=mesh.data
out=Path(__file__).resolve().parent
catalogue=json.loads((out/'clip-library.json').read_text(encoding='utf-8'))

part_codes={g.index:g.name.removeprefix('Part | ') for g in mesh.vertex_groups if g.name.startswith('Part | ')}
part_vertices={p:set() for p in part_codes.values()}
for v in data.vertices:
    for membership in v.groups:
        part=part_codes.get(membership.group)
        if part is not None and membership.weight>.99:
            part_vertices[part].add(v.index)

def faces(*names):
    vertices=set().union(*(part_vertices[n] for n in names))
    return [tuple(p.vertices) for p in data.polygons if all(i in vertices for i in p.vertices)]

body='Body - continuous two-lobed bread spirit'
groups={'body':faces(body),'collar':faces('Linen neckerchief wrap'),
        'scarf':faces('Linen neckerchief wrap','Soft scarf knot','Neckerchief left tail','Neckerchief right tail')}
for side in ('Left','Right'):
    groups[f'{side} foot']=faces(f'{side} toasted foot')
    groups[f'{side} arm']=faces(f'{side} soft mitten')
assert all(groups.values())
rest=[v.co.copy() for v in data.vertices]
data.calc_loop_triangles()
skin_triangles=[tuple(t.vertices) for t in data.loop_triangles if all(i in part_vertices[body] for i in t.vertices)]
skin_tree=BVHTree.FromPolygons(rest,skin_triangles,all_triangles=True)
mouth=[]
for z,width in [(1.692,.016),(1.735,.081),(1.787,.14),(1.836,.158),(1.891,.165),(1.945,.170)]:
    for x in (-width,0,width):
        hit,_,p,_=skin_tree.ray_cast(Vector((x,-4,z)),Vector((0,1,0)),4)
        assert hit is not None
        mouth.append((hit,skin_triangles[p]))

def face_direction(points, ids):
    a,b,c=(points[i] for i in ids)
    normal=(b-a).cross(c-a).normalized()
    x=(b-a).normalized()
    return tuple((normal+factor*x).normalized() for factor in (-.43,0,.43))

def sampler(name,info):
    rig.animation_data.action=bpy.data.actions[name]
    result={'samples':0,'loopVertexError':0,'armScarfFrames':[],'feetTouched':[],
            'unattachedLimbs':[],'mouthOcclusionFrames':[],'belowFloor':0}
    start=None
    stop=round(30*info['duration'])
    for sample in range(2*stop+1):
        f=1+sample/2
        scene.frame_set(int(f),subframe=f-int(f))
        obj=mesh.evaluated_get(bpy.context.evaluated_depsgraph_get());geometry=obj.to_mesh()
        try:
            points=[v.co.copy() for v in geometry.vertices]
            trees={name:BVHTree.FromPolygons(points,polygons) for name,polygons in groups.items()}
            is_intersection=[side for side in ('Left','Right') if trees['scarf'].overlap(trees[side+' arm'])]
            if is_intersection:result['armScarfFrames'].append((f,is_intersection))
            if trees['Left foot'].overlap(trees['Right foot']):result['feetTouched'].append(f)
            separated=[name for name in ('Left arm','Right arm','Left foot','Right foot')
                        if not trees['body'].overlap(trees[name])]
            if separated:result['unattachedLimbs'].append((f,separated))
            blocked=False
            for hit,ids in mouth:
                point=barycentric_transform(hit,*(rest[i] for i in ids),*(points[i] for i in ids))
                if any(trees['scarf'].ray_cast(point+direction*.002,direction,3)[0] is not None
                       for direction in face_direction(points,ids)):
                    blocked=True;break
            if blocked:result['mouthOcclusionFrames'].append(f)
            result['belowFloor']=min(result['belowFloor'],min(v.z for v in points))
            if sample==0:start=points
            if sample==2*stop and info['loop']:
                result['loopVertexError']=max((a-b).length for a,b in zip(start,points))
            result['samples']+=1
        finally:obj.to_mesh_clear()
    return result

report={}
try:
    for name,info in catalogue['clips'].items():
        result=sampler(name,info)
        report[name]=result
        print(name,{k:len(v) if isinstance(v,list) else round(v,5) for k,v in result.items()},flush=True)
finally:
    rig.animation_data.action=bpy.data.actions['Idle']
    scene.frame_set(1)
target=Path(globals().get('CHECK_OUTPUT',out/'clip-validation.json'))
with target.open('w',encoding='utf-8',newline='\r\n') as f:
    json.dump(report,f,indent=2);f.write('\n')
