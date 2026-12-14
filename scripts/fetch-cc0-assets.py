#!/usr/bin/env python3
"""Download the CC0 Poly Haven textures and models used by the game.

Run with `python3 -I scripts/fetch-cc0-assets.py`. Files are written to
public/assets/cc0/. Textures are reduced to game-friendly sizes and re-encoded
as JPEG so the browser download stays small. Every asset is CC0 (public domain);
see https://polyhaven.com/license. Existing files are kept, so re-running only
fetches what is missing.
"""
import io
import json
import os
import sys
import urllib.request

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'cc0')
API = 'https://api.polyhaven.com'
AGENT = {'User-Agent': 'solstice-asset-fetch/1.0'}

# Surface textures: id -> (maps, output size)
TEXTURES = {
    # City facades
    'large_red_bricks': ('diff nor_gl', 512),
    'painted_brick': ('diff nor_gl', 512),
    'beige_wall_001': ('diff nor_gl', 512),
    'concrete_tile_facade': ('diff nor_gl', 512),
    'rectangular_facade_tiles': ('diff nor_gl', 512),
    # Streets and roofs
    'asphalt_02': ('diff nor_gl', 1024),
    'concrete_pavement': ('diff nor_gl', 512),
    'bitumen': ('diff', 512),
    'clay_roof_tiles': ('diff nor_gl', 512),
    # Terrain
    'leafy_grass': ('diff', 1024),
    'forest_leaves_02': ('diff', 1024),
    'coast_sand_01': ('diff', 1024),
    'aerial_rocks_02': ('diff', 1024),
    'brown_mud_dry': ('diff', 512),
    # Interiors
    'marble_01': ('diff nor_gl', 1024),
    'herringbone_parquet': ('diff nor_gl', 512),
    'terrazzo_tiles': ('diff', 512),
    'plastered_wall': ('diff', 512),
    'dark_wood': ('diff', 512),
    'metal_plate': ('diff nor_gl', 512),
    'dirty_carpet': ('diff', 512),
    # Trees and rocks
    'bark_brown_02': ('diff nor_gl', 512),
    'pine_bark': ('diff nor_gl', 512),
    'palm_bark': ('diff', 512),
    'rock_06': ('diff nor_gl', 512),
    'brown_planks_05': ('diff', 512),
    'corrugated_iron': ('diff', 512),
}

# Furniture and street detail, loaded as glTF with downsized textures.
MODELS = [
    'metal_office_desk',
    'modern_arm_chair_01',
    'Sofa_01',
    'potted_plant_04',
    'security_camera_01',
    'Drill_01',
    'CashRegister_01',
    'steel_frame_shelves_01',
    'WetFloorSign_01',
    'wall_clock',
    'exterior_aircon_unit',
    'rollershutter_door',
    'sofa_03',
    'coffee_table_round_01',
    'Television_01',
    'vintage_day_bed',
    'side_table_01',
    'wooden_crate_01',
    'Barrel_01',
    'utility_box_01',
    'classic_laptop',
    'hanging_picture_frame_01',
    'wooden_bookshelf_worn',
]
MODEL_TEXTURE_SIZE = 512


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as res:
        return res.read()


def save_image(data, path, size):
    image = Image.open(io.BytesIO(data))
    image = image.convert('RGB')
    if max(image.size) > size:
        image = image.resize((size, size * image.size[1] // image.size[0]), Image.LANCZOS)
    image.save(path, 'JPEG', quality=86, optimize=True)


def fetch_texture(name, maps, size):
    folder = os.path.join(ROOT, 'textures')
    os.makedirs(folder, exist_ok=True)
    files = json.loads(get(f'{API}/files/{name}'))
    keys = {'diff': 'Diffuse', 'nor_gl': 'nor_gl', 'arm': 'arm'}
    for short in maps.split():
        target = os.path.join(folder, f'{name}_{short}.jpg')
        if os.path.exists(target):
            continue
        entry = files[keys[short]]
        resolution = '1k' if size <= 1024 else '2k'
        url = entry[resolution]['jpg']['url']
        save_image(get(url), target, size)
        print('texture', os.path.relpath(target, ROOT))


def fetch_model(name):
    folder = os.path.join(ROOT, 'models', name)
    target = os.path.join(folder, f'{name}.gltf')
    if os.path.exists(target):
        return
    os.makedirs(folder, exist_ok=True)
    entry = json.loads(get(f'{API}/files/{name}'))['gltf']['1k']['gltf']
    gltf = json.loads(get(entry['url']))
    for relative, include in entry.get('include', {}).items():
        path = os.path.join(folder, relative)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        data = get(include['url'])
        if relative.lower().endswith(('.jpg', '.jpeg', '.png')):
            jpg = os.path.splitext(relative)[0] + '.jpg'
            save_image(data, os.path.join(folder, jpg), MODEL_TEXTURE_SIZE)
            for image in gltf.get('images', []):
                if image.get('uri') == relative:
                    image['uri'] = jpg
                    image['mimeType'] = 'image/jpeg'
        else:
            with open(path, 'wb') as handle:
                handle.write(data)
    with open(target, 'w') as handle:
        json.dump(gltf, handle)
    print('model', name)


def main():
    os.makedirs(ROOT, exist_ok=True)
    failures = []
    for name, (maps, size) in TEXTURES.items():
        try:
            fetch_texture(name, maps, size)
        except Exception as error:  # Keep going; report at the end.
            failures.append(f'{name}: {error}')
    for name in MODELS:
        try:
            fetch_model(name)
        except Exception as error:
            failures.append(f'{name}: {error}')
    with open(os.path.join(ROOT, 'LICENSE.txt'), 'w') as handle:
        handle.write(
            'Textures and models in this folder are from Poly Haven (https://polyhaven.com)\n'
            'and are released under CC0 1.0 Universal (public domain):\n'
            'https://polyhaven.com/license\n\n'
            'Textures: ' + ', '.join(TEXTURES) + '\n\nModels: ' + ', '.join(MODELS) + '\n'
        )
    if failures:
        print('Failed:\n  ' + '\n  '.join(failures), file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
