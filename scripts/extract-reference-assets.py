"""Extract only runtime assets; originals stay untouched in Assets_Reference."""
import json
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/assets/characters'
OUT.mkdir(parents=True, exist_ok=True)
with ZipFile(ROOT / 'Assets_Reference/Universal Base Characters[Standard].zip') as archive:
    prefix = 'Universal Base Characters[Standard]/'
    base = prefix + 'Base Characters/Godot - UE/'
    hairs = prefix + 'Hairstyles/Origin at 0/glTF (Godot)/'
    for folder, models in [(base, ['Superhero_Male_FullBody', 'Superhero_Female_FullBody']), (hairs, ['Hair_Buzzed', 'Hair_BuzzedFemale', 'Hair_Buns', 'Hair_Long', 'Hair_SimpleParted', 'Hair_Beard'])]:
        for name in models:
            model = json.loads(archive.read(folder + name + '.gltf'))
            # The source references two absent *_png.png aliases. Use the supplied files.
            for image in model.get('images', []):
                image['uri'] = image['uri'].replace('_png.png', '.png')
                (OUT / image['uri']).write_bytes(archive.read(base + image['uri']))
            # Unused Blender UV/color layers waste vertex bandwidth and affect material tint.
            for mesh in model['meshes']:
                for primitive in mesh['primitives']:
                    primitive['attributes'] = {k: v for k, v in primitive['attributes'].items() if k in ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']}
            for material in model.get('materials', []):
                material['pbrMetallicRoughness']['roughnessFactor'] = 0.78
                material['pbrMetallicRoughness'].pop('metallicRoughnessTexture', None)
            (OUT / (name + '.gltf')).write_text(json.dumps(model, separators=(',', ':')) + '\n')
            (OUT / (name + '.bin')).write_bytes(archive.read(folder + name + '.bin'))
    for name in ['T_Superhero_Male_Ligh.png', 'T_Superhero_Female_Light_BaseColor.png']:
        (OUT / name).write_bytes(archive.read(prefix + 'Base Characters/Textures/' + name))
    (OUT / 'LICENSE.txt').write_bytes(archive.read(prefix + 'License_Standard.txt'))
    # Roughness maps are not used by the web materials (the sources are grayscale, not glTF packed).
    for name in ['T_Superhero_Male_Roughness.png', 'T_Superhero_Female_Roughness.png']:
        (OUT / name).unlink(missing_ok=True)
    for path in OUT.glob('*.gltf'):
        model = json.loads(path.read_text())
        # Remove unused texture references, preserving referenced indices through a remap.
        used = set()
        for mat in model.get('materials', []):
            for record in [mat, mat.get('pbrMetallicRoughness', {})]:
                for k, v in record.items():
                    if k.endswith('Texture') and isinstance(v, dict): used.add(v['index'])
        texture_ids = sorted(used)
        image_ids = sorted({model['textures'][i]['source'] for i in texture_ids})
        for mat in model.get('materials', []):
            for record in [mat, mat.get('pbrMetallicRoughness', {})]:
                for k, v in record.items():
                    if k.endswith('Texture') and isinstance(v, dict): v['index'] = texture_ids.index(v['index'])
        model['textures'] = [model['textures'][i] for i in texture_ids]
        for texture in model['textures']: texture['source'] = image_ids.index(texture['source'])
        model['images'] = [model['images'][i] for i in image_ids]
        path.write_text(json.dumps(model, separators=(',', ':')) + '\n')
with ZipFile(ROOT / 'Assets_Reference/PP SuperCar01 AUDI R8.zip') as archive:
    out = ROOT / 'public/assets/vehicles'
    out.mkdir(parents=True, exist_ok=True)
    for name in archive.namelist():
        if name.endswith('.png'): (out / Path(name).name).write_bytes(archive.read(name))
        if name.endswith('.fbx'):
            (ROOT / 'scripts/.reference-car.fbx').write_bytes(archive.read(name))
print('Extracted the character kit, hairstyles and Audi source.')
