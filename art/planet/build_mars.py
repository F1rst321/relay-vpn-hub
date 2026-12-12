"""Build the editable Relay Mars asset and self-contained glTF with Blender 4.5."""
import bpy, math, json, os, sys
import numpy as np
from mathutils import Vector

ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','..'))
OUT=os.path.join(ROOT,'assets','planet')
SOURCE=os.path.join(ROOT,'.cache','planet','mars-source.jpg')
WORK=os.path.join(ROOT,'art','planet')
os.makedirs(OUT,exist_ok=True)
os.makedirs(WORK,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
project=bpy.data.collections.new('COL_RelayMars');scene.collection.children.link(project)
geo=bpy.data.collections.new('COL_Geo');project.children.link(geo)
lighting=bpy.data.collections.new('COL_Lighting');project.children.link(lighting)
reference=bpy.data.collections.new('COL_Reference');project.children.link(reference)
target=bpy.data.objects.new('EMPTY_CamTarget_Mars',None);reference.objects.link(target)
def move(obj,col):
    for existing in list(obj.users_collection):existing.objects.unlink(obj)
    col.objects.link(obj)

# The image is a geographic albedo map, not a photograph pasted over a sphere.
source=bpy.data.images.load(SOURCE,check_existing=True)
source.scale(4096,2048)
pixels=np.empty(4096*2048*4,dtype=np.float32);source.pixels.foreach_get(pixels)
pixels=pixels.reshape((2048,4096,4))
rgb=pixels[:,:,:3]
lum=rgb[:,:,0]*.2126+rgb[:,:,1]*.7152+rgb[:,:,2]*.0722
gold=np.empty_like(pixels);gold[:,:,3]=1
gold[:,:,:3]=np.clip(lum[:,:,None]*np.array([1.13,1.01,.76],dtype=np.float32)*.92+rgb*.08,0,1)
albedo=bpy.data.images.new('TEX_Mars_Sand_4K',width=4096,height=2048)
albedo.colorspace_settings.name='sRGB';albedo.pixels.foreach_set(gold.reshape(-1));albedo.update()
albedo.filepath_raw=os.path.join(WORK,'mars-sand-4k.jpg');albedo.file_format='JPEG';albedo.save();albedo.pack()

# An art-directed normal reconstruction. Longitude wraps, and polar gradients
# are softened to avoid a visible seam/pinching. It is not a measured heightmap.
height=(lum[::2,::2]+lum[1::2,::2]+lum[::2,1::2]+lum[1::2,1::2])*.25
dx=(np.roll(height,-1,axis=1)-np.roll(height,1,axis=1))*3.5
dy=(np.roll(height,-1,axis=0)-np.roll(height,1,axis=0))*3.5
latitude=np.sin(np.linspace(0,math.pi,height.shape[0]))[:,None]
dx*=latitude;dy*=latitude
normal=np.stack((-dx,-dy,np.ones_like(dx)),axis=-1)
normal/=np.linalg.norm(normal,axis=-1,keepdims=True)
normal_rgba=np.ones((1024,2048,4),dtype=np.float32);normal_rgba[:,:,:3]=normal*.5+.5
normal_image=bpy.data.images.new('TEX_Mars_SurfaceNormal_2K',width=2048,height=1024)
normal_image.colorspace_settings.name='Non-Color';normal_image.pixels.foreach_set(normal_rgba.reshape(-1));normal_image.update()
normal_image.filepath_raw=os.path.join(WORK,'mars-normal-2k.png');normal_image.file_format='PNG';normal_image.save();normal_image.pack()

material=bpy.data.materials.new('MAT_Mars_Dust');material.use_nodes=True
nodes=material.node_tree.nodes;links=material.node_tree.links;bsdf=nodes.get('Principled BSDF')
bsdf.inputs['Roughness'].default_value=.94;bsdf.inputs['Metallic'].default_value=0
bsdf.inputs['Specular IOR Level'].default_value=.18
tex=nodes.new('ShaderNodeTexImage');tex.image=albedo;tex.name='TEX_GeographicAlbedo';links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
ntex=nodes.new('ShaderNodeTexImage');ntex.image=normal_image;ntex.name='TEX_SurfaceNormal'
nmap=nodes.new('ShaderNodeNormalMap');nmap.inputs['Strength'].default_value=.55;links.new(ntex.outputs['Color'],nmap.inputs['Color']);links.new(nmap.outputs['Normal'],bsdf.inputs['Normal'])

meshes=[]
for index,(segments,rings) in enumerate([(128,64),(80,48),(48,24)]):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=rings,radius=1,location=(0,0,0))
    obj=bpy.context.object;obj.name=f'SM_Mars_LOD{index}';move(obj,geo)
    obj.data.name=f'MESH_Mars_LOD{index}';obj.data.materials.append(material)
    for poly in obj.data.polygons:poly.use_smooth=True
    obj['display_radius_unit_km']=3389.5;obj['relief']='Artist-derived normal, not scientific DEM'
    obj.hide_render=index>0;obj.hide_set(index>0);meshes.append(obj)
mesh=meshes[0]
scene['REFERENCE']='Sand/gold disconnected; red upper-right light connected, user supplied images.'
scene['SOURCE_LICENSE']='Solar System Scope / INOVE, CC BY 4.0. See assets/planet/ATTRIBUTION.txt.'

# A camera and two reference lighting poses make the source scene reviewable.
camera_data=bpy.data.cameras.new('CAM_Mars_Ortho');camera=bpy.data.objects.new('CAM_Mars_Ortho',camera_data);reference.objects.link(camera)
camera.location=(0,-6,.65);camera.rotation_euler=(Vector((0,0,0))-camera.location).to_track_quat('-Z','Y').to_euler();camera_data.type='ORTHO';camera_data.ortho_scale=2.45;scene.camera=camera
def area(name,location,power,color,size):
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.color=color;data.shape='DISK';data.size=size
    obj=bpy.data.objects.new(name,data);lighting.objects.link(obj);obj.location=location;obj.rotation_euler=(-obj.location).to_track_quat('-Z','Y').to_euler()
    track=obj.constraints.new('TRACK_TO');track.target=target;track.track_axis='TRACK_NEGATIVE_Z';track.up_axis='UP_Y';return obj
key=area('LGT_Key_Directional',(-3,-4,4),450,(1,.91,.72),2.1)
fill=area('LGT_Fill_Soft',(3,-2,-1),35,(.58,.65,.82),4)
rim=area('LGT_Rim_Subtle',(2,1,2),90,(1,.69,.4),2)
world=bpy.data.worlds.new('WORLD_Space');world.use_nodes=True;world.node_tree.nodes['Background'].inputs[0].default_value=(.014,.016,.02,1);world.node_tree.nodes['Background'].inputs[1].default_value=.14;scene.world=world
scene.render.engine='CYCLES';scene.cycles.samples=32
scene.render.resolution_x=512;scene.render.resolution_y=512;scene.render.resolution_percentage=100
scene.render.film_transparent=True;scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA'
scene.view_settings.view_transform='AgX';scene.view_settings.exposure=.25
scene.render.fps=30;scene.frame_start=1;scene.frame_end=61
mesh.rotation_euler.z=math.radians(-18);mesh.keyframe_insert('rotation_euler',frame=1)
mesh.rotation_euler.z=math.radians(78);mesh.keyframe_insert('rotation_euler',frame=61)
mesh.animation_data.action.name='AN_Mars_ConnectTurn_2s'
scene.frame_set(1)

report={'source':'Blender 4.5.0','displayScale':'one radius unit = 3389.5 km','materials':1,'albedo':[4096,2048],'normal':[2048,1024],'models':[]}
for obj in meshes:
    triangles=sum(len(p.vertices)-2 for p in obj.data.polygons)
    report['models'].append({'name':obj.name,'triangles':triangles,'vertices':len(obj.data.vertices),'uvLayers':len(obj.data.uv_layers),'scale':list(obj.scale),'center':list(obj.location)})
assert report['models'][0]['triangles']<=17000
assert report['models'][1]['triangles']<=8000
assert report['models'][2]['triangles']<=3000
assert all(item['uvLayers']==1 for item in report['models'])

# Neutral mesh transform in the runtime; animation and lighting interpolate live.
mesh.animation_data_clear();mesh.rotation_euler=(0,0,0)
bpy.ops.object.select_all(action='DESELECT');mesh.hide_set(False);mesh.select_set(True);bpy.context.view_layer.objects.active=mesh
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT,'mars.glb'),export_format='GLB',use_selection=True,export_yup=True,export_animations=False,export_materials='EXPORT',export_image_format='AUTO',export_extras=True)
report['glbBytes']=os.path.getsize(os.path.join(OUT,'mars.glb'))
with open(os.path.join(WORK,'validation.json'),'w',encoding='utf-8') as file:json.dump(report,file,indent=2)

# Keep both look-development poses in the editable Blender file.
mesh.rotation_euler.z=math.radians(-18);mesh.keyframe_insert('rotation_euler',frame=1)
mesh.rotation_euler.z=math.radians(78);mesh.keyframe_insert('rotation_euler',frame=61)
mesh.animation_data.action.name='AN_Mars_ConnectTurn_2s'
key.location=(-3,-4,4);key.keyframe_insert('location',frame=1);key.location=(3,-4,3);key.keyframe_insert('location',frame=61)
key.data.color=(1,.91,.72);key.data.keyframe_insert('color',frame=1);key.data.color=(1,.22,.07);key.data.keyframe_insert('color',frame=61)
key.data.energy=450;key.data.keyframe_insert('energy',frame=1);key.data.energy=650;key.data.keyframe_insert('energy',frame=61)
scene.frame_set(1);bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK,'Relay-Mars.blend'))
scene.render.filepath=os.path.join(OUT,'mars-off.png');bpy.ops.render.render(write_still=True)
scene.frame_set(61);key.rotation_euler=(-key.location).to_track_quat('-Z','Y').to_euler();scene.render.filepath=os.path.join(OUT,'mars-on.png');bpy.ops.render.render(write_still=True)
print('RELAY_MARS_VALIDATION '+json.dumps(report))
