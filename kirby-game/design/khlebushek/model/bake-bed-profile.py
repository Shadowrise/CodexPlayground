"""Bake the quilt's rest heights from the actual skinned Sleep loop."""
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pathlib import Path

scene=bpy.data.scenes['Myakish - model']
rig=bpy.data.objects['Myakish Rig']
model=bpy.data.objects['Myakish Mesh']
animation=rig.animation_data
original=animation.action
frame=scene.frame_current
origin=(.675,-.40)
spacing=(3.9/24,2.65/64)
samples=[1.16]*(25*65)
wake_support=[]
try:
    animation.action=bpy.data.actions['Sleep']
    for f in range(1,124,3):
        scene.frame_set(f)
        obj=model.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh=obj.to_mesh()
        try:
            world=[obj.matrix_world @ v.co for v in mesh.vertices]
            trees=BVHTree.FromPolygons([(v.x,v.z+origin[0],-v.y+origin[1]) for v in world],
                                      [tuple(p.vertices) for p in mesh.polygons])
            down=Vector((0,-1,0))
            for row in range(65):
                z=-1.15+row*spacing[1]
                for col in range(25):
                    x=(col-12)*spacing[0]
                    index=row*25+col
                    # The quilt samples this table on different rows as its front edge folds.
                    for dx in (-.48,0,.48):
                        for dz in (-.9,0,.9):
                            hit=trees.ray_cast(Vector((x+dx*spacing[0],4,z+dz*spacing[1])),down,4)[0]
                            if hit:
                                samples[index]=max(samples[index],hit.y+.055)
        finally:
            obj.to_mesh_clear()
    animation.action=bpy.data.actions['Wake']
    for f in range(1,62):
        scene.frame_set(f)
        obj=model.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh=obj.to_mesh()
        try:
            wake_support.append(min((obj.matrix_world @ v.co).z for v in mesh.vertices))
        finally:
            obj.to_mesh_clear()
finally:
    animation.action=original
    scene.frame_set(frame)

root=Path(__file__).resolve().parents[3]
target=root/'src'/'khlebushek-bed-profile.ts'
with target.open('w',encoding='utf-8',newline='\r\n') as out:
    out.write('// Generated from Sleep by design/khlebushek/model/bake-bed-profile.py.\n')
    out.write(f'export const KHLEBUSHEK_BED_ORIGIN={{y:{origin[0]},z:{origin[1]}}};\n')
    out.write('export const KHLEBUSHEK_QUILT_HEIGHT = [\n')
    for row in range(65):
        out.write(' '+','.join(f'{v:.3f}' for v in samples[row*25:(row+1)*25])+',\n')
    out.write('];\n')
    out.write('export const KHLEBUSHEK_WAKE_SUPPORT=['+','.join(f'{v:.4f}' for v in wake_support)+'];\n')
print(f'Baked the quilt height grid into {target}')
