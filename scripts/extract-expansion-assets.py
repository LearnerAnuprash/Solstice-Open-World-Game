"""Prepare the user-supplied animation, medieval, monster and firearm packs."""
import json
import struct
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/assets'

def glb_json(data):
    length = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + length]), data[28 + length:]

# Keep the in-place clips and bind hierarchy; exclude the library's demonstration mesh.
with ZipFile(ROOT / 'Assets_Reference/Universal Animation Library[Standard].zip') as archive:
    prefix = 'Universal Animation Library[Standard]/'
    model, binary = glb_json(archive.read(prefix + 'Unreal-Godot/UAL1_Standard.glb'))
    target = OUT / 'animations'
    target.mkdir(parents=True, exist_ok=True)
    for node in model['nodes']:
        node.pop('mesh', None)
        node.pop('skin', None)
    for key in ['meshes', 'skins', 'materials', 'images', 'textures', 'samplers']:
        model.pop(key, None)
    for animation in model['animations']:
        animation['channels'] = [channel for channel in animation['channels'] if model['nodes'][channel['target']['node']].get('name') != 'root' and (channel['target']['path'] == 'rotation' or (channel['target']['path'] == 'translation' and model['nodes'][channel['target']['node']].get('name') == 'pelvis'))]
        used = sorted({channel['sampler'] for channel in animation['channels']})
        animation['samplers'] = [animation['samplers'][i] for i in used]
        for channel in animation['channels']: channel['sampler'] = used.index(channel['sampler'])
    accessors = sorted({sampler[key] for animation in model['animations'] for sampler in animation['samplers'] for key in ['input', 'output']})
    views = sorted({model['accessors'][i]['bufferView'] for i in accessors})
    packed = bytearray()
    for i in views:
        view = model['bufferViews'][i]
        start = view.get('byteOffset', 0)
        while len(packed) % 4: packed.append(0)
        view['byteOffset'] = len(packed)
        packed.extend(binary[start:start + view['byteLength']])
    model['bufferViews'] = [model['bufferViews'][i] for i in views]
    model['accessors'] = [model['accessors'][i] for i in accessors]
    for accessor in model['accessors']: accessor['bufferView'] = views.index(accessor['bufferView'])
    for animation in model['animations']:
        for sampler in animation['samplers']:
            for key in ['input', 'output']: sampler[key] = accessors.index(sampler[key])
    model['buffers'] = [{'uri': 'universal.bin', 'byteLength': len(packed)}]
    (target / 'universal.gltf').write_text(json.dumps(model, separators=(',', ':')))
    (target / 'universal.bin').write_bytes(packed)
    (target / 'LICENSE.txt').write_bytes(archive.read(prefix + 'License.txt'))

VILLAGE_MODELS = ['Wall_Plaster_Straight', 'Wall_Plaster_Window_Wide_Flat', 'Wall_Plaster_Door_Flat', 'Wall_UnevenBrick_Straight', 'Wall_UnevenBrick_Window_Wide_Flat', 'Roof_RoundTiles_6x8', 'Roof_RoundTiles_4x8', 'Roof_Front_Brick6', 'Roof_Front_Brick4', 'Door_1_Flat', 'Window_Wide_Flat1', 'WindowShutters_Wide_Flat_Open', 'Prop_Chimney', 'Prop_Crate', 'Prop_Wagon', 'Prop_WoodenFence_Single']
with ZipFile(ROOT / 'Assets_Reference/Medieval Village MegaKit[Standard].zip') as archive:
    prefix = 'Medieval Village MegaKit[Standard]/'
    folder = prefix + 'glTF/'
    target = OUT / 'village'
    target.mkdir(parents=True, exist_ok=True)
    for name in VILLAGE_MODELS:
        model = json.loads(archive.read(folder + name + '.gltf'))

        for buffer in model['buffers']:
            (target / buffer['uri']).write_bytes(archive.read(folder + buffer['uri']))
        for material in model['materials']:
            material['pbrMetallicRoughness'].pop('metallicRoughnessTexture', None)
            material['pbrMetallicRoughness']['roughnessFactor'] = 0.86
        used = sorted({record[key]['index'] for material in model['materials'] for record in [material, material.get('pbrMetallicRoughness', {})] for key in record if key.endswith('Texture') and isinstance(record[key], dict)})
        images = sorted({model['textures'][i]['source'] for i in used})
        for material in model['materials']:
            for record in [material, material.get('pbrMetallicRoughness', {})]:
                for key in record:
                    if key.endswith('Texture') and isinstance(record[key], dict): record[key]['index'] = used.index(record[key]['index'])
        model['textures'] = [model['textures'][i] for i in used]
        for texture in model['textures']: texture['source'] = images.index(texture['source'])
        model['images'] = [model['images'][i] for i in images]
        for image in model['images']: (target / image['uri']).write_bytes(archive.read(folder + image['uri']))
        (target / (name + '.gltf')).write_text(json.dumps(model, separators=(',', ':')))
    (target / 'LICENSE.txt').write_bytes(archive.read(prefix + 'License_Standard.txt'))
    referenced = {image['uri'] for path in target.glob('*.gltf') for image in json.loads(path.read_text()).get('images', [])}
    for path in target.glob('*.png'):
        if path.name not in referenced: path.unlink()

with ZipFile(ROOT / 'Assets_Reference/Bestiary - Dungeon Monsters Kit[Standard].zip') as archive:
    prefix = 'Bestiary - Dungeon Monsters Kit[Standard]/'
    target = OUT / 'monsters'
    target.mkdir(parents=True, exist_ok=True)
    for name in ['Imp', 'Puglin']:
        (target / (name + '.glb')).write_bytes(archive.read(prefix + 'Exports/GLB (Godot-Unreal)/' + name + '.glb'))
    (target / 'LICENSE.txt').write_bytes(archive.read(prefix + 'License_Standard.txt'))

with ZipFile(ROOT / 'Assets_Reference/OBJ-20261214T163008Z-1-001.zip') as archive:
    target = ROOT / 'scripts/.reference-weapons'
    target.mkdir(exist_ok=True)
    for name in ['Pistol_1', 'AssaultRifle_1', 'Shotgun_1', 'SubmachineGun_1', 'SniperRifle_1']:
        for extension in ['obj', 'mtl']:
            (target / (name + '.' + extension)).write_bytes(archive.read('OBJ/' + name + '.' + extension))
print('Extracted 43 animation clips, village modules, two monsters and five firearms.')

# Modular outfits: the separate parts go to the fitting step (scripts/fit-outfits.mjs), which
# re-binds them to the game's own bodies. Textures are reduced for the web: the color sheets
# carry the detail, so the normal and occlusion/roughness/metal sheets can be smaller.
from io import BytesIO
from PIL import Image

def save_jpeg(data, path, size, quality=86):
    image = Image.open(BytesIO(data))
    image = image.convert('RGB').resize((size, size), Image.LANCZOS)
    image.save(path, 'JPEG', quality=quality, optimize=True, progressive=True)

with ZipFile(ROOT / 'Assets_Reference/Modular Character Outfits - Fantasy[Standard].zip') as archive:
    prefix = 'Modular Character Outfits - Fantasy[Standard]/'
    parts = prefix + 'Exports/glTF (Godot-Unreal)/Modular Parts/'
    source = ROOT / 'scripts/.reference-outfits'
    source.mkdir(exist_ok=True)
    for name in archive.namelist():
        if name.startswith(parts) and name.endswith(('.gltf', '.bin')):
            (source / Path(name).name).write_bytes(archive.read(name))
    target = OUT / 'outfits'
    target.mkdir(parents=True, exist_ok=True)
    for sheet in ['Peasant', 'Ranger']:
        folder = prefix + f'Textures/{sheet}/'
        for variant, file in enumerate([f'T_{sheet}_BaseColor.png', f'T_{sheet}_2_BaseColor.png', f'T_{sheet}_3_BaseColor.png'], 1):
            save_jpeg(archive.read(folder + file), target / f'T_{sheet}_{variant}.jpg', 1024)
        # The sheets beside Normals-UnrealEngine/ are the OpenGL-convention normals three.js wants.
        save_jpeg(archive.read(folder + f'T_{sheet}_Normal.png'), target / f'T_{sheet}_Normal.jpg', 512, 90)
        save_jpeg(archive.read(folder + f'T_{sheet}_ORM.png'), target / f'T_{sheet}_ORM.jpg', 512)
    (target / 'LICENSE.txt').write_bytes(archive.read(prefix + 'License_Standard.txt'))

# Sci-Fi Essentials: furniture and equipment for Dr. Krosto's laboratory.
SCIFI_MODELS = ['Prop_Desk_L', 'Prop_Desk_Medium', 'Prop_Desk_Small', 'Prop_Shelves_WideTall', 'Prop_Shelves_ThinTall', 'Prop_Shelves_WideShort', 'Prop_Locker', 'Prop_Chair', 'Prop_Barrel1', 'Prop_Barrel2_Closed', 'Prop_Crate', 'Prop_Crate_Tarp', 'Prop_Chest', 'Prop_HealthPack', 'Prop_HealthPack_Tube', 'Prop_Syringe', 'Prop_Mug', 'Prop_KeyCard', 'Prop_SatelliteDish']
with ZipFile(ROOT / 'Assets_Reference/Sci-Fi Essentials Kit[Standard].zip') as archive:
    folder = 'glTF/'
    target = OUT / 'scifi'
    target.mkdir(parents=True, exist_ok=True)
    images = set()
    for name in SCIFI_MODELS:
        model = json.loads(archive.read(folder + name + '.gltf'))
        for buffer in model['buffers']:
            (target / buffer['uri']).write_bytes(archive.read(folder + buffer['uri']))
        for image in model.get('images', []):
            images.add(image['uri'])
            image['uri'] = image['uri'].replace('.png', '.jpg')
            image['mimeType'] = 'image/jpeg'
        (target / (name + '.gltf')).write_text(json.dumps(model, separators=(',', ':')))
    for uri in sorted(images):
        large = 'Normal' not in uri and 'ORM' not in uri and 'Crates' not in uri
        save_jpeg(archive.read(folder + uri), target / uri.replace('.png', '.jpg'), 1024 if large else 512)
    (target / 'LICENSE.txt').write_bytes(archive.read('License_Standard.txt'))
print('Extracted the modular outfit parts and textures, and the laboratory props.')
