import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Real buffers and skeletons; only browser image decoding is excluded from CPU tests. */
export async function readModel(path: string) {
  if (!globalThis.ProgressEvent)
    Object.defineProperty(globalThis, 'ProgressEvent', { configurable: true, value: class {} });
  const bytes = readFileSync(path);
  const isGLB = path.endsWith('.glb');
  const jsonLength = isGLB ? bytes.readUInt32LE(12) : 0;
  const json = JSON.parse(
    isGLB ? bytes.subarray(20, 20 + jsonLength).toString() : bytes.toString(),
  );
  for (const buffer of json.buffers ?? []) {
    const binary = buffer.uri
      ? readFileSync(resolve(dirname(path), buffer.uri))
      : bytes.subarray(28 + jsonLength);
    buffer.uri = `data:application/octet-stream;base64,${binary.toString('base64')}`;
  }
  for (const material of json.materials ?? []) {
    for (const object of [material, material.pbrMetallicRoughness ?? {}])
      for (const key of Object.keys(object)) if (key.endsWith('Texture')) delete object[key];
    delete material.extensions;
  }
  json.images = [];
  json.textures = [];
  return new GLTFLoader().parseAsync(JSON.stringify(json), '');
}
