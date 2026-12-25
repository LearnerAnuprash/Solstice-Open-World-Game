import * as THREE from 'three';
import type { Vehicle } from '../entities/Vehicle.js';
import type { VehicleKind } from '../entities/VehicleTypes.js';

/** How long a flame is at its longest, and how wide at its middle (m). */
const LENGTH = 1.25,
  WIDTH = 0.1;

type Pipe = readonly [x: number, y: number, z: number];
/** Where the right-hand outlet is (m), on the cars that do not have it at the bumper's corner. */
const PIPES: Partial<Record<VehicleKind, Pipe>> = {
  sports: [0.74, 0.43, 2.27],
  f40: [0.09, 0.37, 2.16],
};
/** The bikes' one short can, low on the right. */
const SILENCER: Pipe = [0.202, 0.395, 0.69];

/**
 * Nitro burning at the tailpipes: a blue jet with a white heart and shock diamonds, ragged and
 * orange where it dies out. Soft at its edges from every side, as gas has no outline.
 */
export class NitroFlame {
  readonly group = new THREE.Group();
  private readonly pipes: THREE.Mesh[] = [];
  private readonly time = { value: 0 };
  private readonly push = { value: 0 };
  constructor(scene: THREE.Scene) {
    // Its nozzle at the origin, burning back along +z; `position.z` runs 0 to 1.
    const shape = new THREE.CylinderGeometry(1, 1, 1, 20, 18, true)
      .rotateX(Math.PI / 2)
      .translate(0, 0, 0.5);
    const material = new THREE.ShaderMaterial({
      uniforms: { time: this.time, push: this.push },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      vertexShader: /* glsl */ `
        uniform float time;
        varying float along;
        varying vec3 facing, eye;
        void main() {
          along = position.z;
          // Swells out of the pipe, then narrows to a tip that whips about.
          float wide = mix(0.62, 1.0, smoothstep(0.0, 0.22, along)) * pow(max(0.0, 1.0 - along), 0.6);
          vec3 at = vec3(position.xy * max(wide, 0.02), along);
          float seed = modelMatrix[3].x * 3.0;
          at.x += sin(time * 61.0 + along * 9.0 + seed) * 0.35 * along * along;
          at.y += sin(time * 47.0 + along * 7.0 + seed) * 0.35 * along * along;
          vec4 view = modelViewMatrix * vec4(at, 1.0);
          facing = normalMatrix * vec3(position.xy, 0.0);
          facing /= max(length(facing), 1e-4);
          eye = normalize(-view.xyz);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float time, push;
        varying float along;
        varying vec3 facing, eye;
        void main() {
          // As much gas as the line of sight passes through: none at the rim.
          // Kept clear of zero and one throughout: a single pixel that is not a number is
          // spread over the whole screen by the bloom.
          float left = clamp(1.0 - along, 0.0, 1.0);
          float depth = clamp(abs(dot(facing, eye)) / max(length(facing) * length(eye), 1e-4), 1e-3, 1.0);
          float flicker = 0.82 + 0.18 * sin(time * 83.0 - along * 21.0);
          float fade = left * sqrt(left) * smoothstep(0.0, 0.04, along);
          float diamonds = pow(clamp(0.5 + 0.5 * cos(along * 34.0 - 0.6), 1e-3, 1.0), 5.0) * (1.0 - smoothstep(0.25, 0.7, along));
          float heart = pow(depth, 5.0) * (1.0 - smoothstep(0.1, 0.6, along));
          vec3 gas = mix(vec3(0.12, 0.34, 1.0), vec3(1.0, 0.42, 0.12), smoothstep(0.45, 0.95, along));
          vec3 color = gas * pow(depth, 1.6) * 1.7
            + vec3(0.75, 0.88, 1.0) * (heart * 1.6 + diamonds * pow(depth, 3.0) * 1.3);
          gl_FragColor = vec4(max(color * fade * flicker * push, 0.0), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    for (let i = 0; i < 2; i++) {
      const pipe = new THREE.Mesh(shape, material);
      this.pipes.push(pipe);
      this.group.add(pipe);
    }
    // Left showing until the first frame, so its shader is made while loading.
    scene.add(this.group);
  }
  update(dt: number, vehicle: Vehicle | null) {
    const { push } = this;
    // Lights with a jump and dies away over a few frames, not between two.
    push.value = vehicle?.boosting
      ? Math.min(1, push.value + dt * 9)
      : vehicle
        ? Math.max(0, push.value - dt * 7)
        : 0;
    this.group.visible = push.value > 0;
    if (!vehicle || !this.group.visible) return;
    this.time.value = (this.time.value + dt) % 100;
    // With the body, so it stays at the pipes over crests and ramps.
    this.group.position.copy(vehicle.mesh.position);
    this.group.quaternion.copy(vehicle.mesh.quaternion);
    const { length, width } = vehicle.specs;
    const pipe = vehicle.bike ? SILENCER : PIPES[vehicle.kind];
    const [x, y, z] = pipe ?? [width * 0.31, 0.36, length / 2 - 0.06];
    this.pipes.forEach((flame, i) => {
      flame.visible = !(vehicle.bike && i);
      flame.position.set(i ? -x : x, y, z);
      const long = LENGTH * push.value * (0.8 + 0.2 * Math.sin(this.time.value * 71 + i * 2));
      const wide = vehicle.bike ? WIDTH * 0.6 : WIDTH;
      flame.scale.set(wide, wide, Math.max(0.01, long));
    });
  }
}
