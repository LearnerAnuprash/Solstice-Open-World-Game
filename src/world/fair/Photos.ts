import * as THREE from 'three';
import {
  FAIR,
  PHOTO_WALL,
  fairAt,
  type Photo,
  type PhotoPerson,
  type PhotoPose,
} from '../../../shared/fair.js';
import type { ReferenceAssets } from '../../assets/ReferenceAssets.js';
import { crowdAppearance, normalizeAppearance } from '../../core/Appearance.js';
import { Avatar } from '../../entities/Avatar.js';
import { carryIt, handTo, level } from './FairCrowd.js';
import { PHOTO_FRAME } from './Grounds.js';
import { Kit } from './Kit.js';
import { handheld } from './Treats.js';

/** Pixels in one print. */
const W = 384,
  H = 288;
const { columns, rows, cell } = PHOTO_FRAME;

/** How a body is held for the camera. Call after placing it. */
export function strike(avatar: Avatar, pose: PhotoPose, time: number, dt: number) {
  const clip =
    pose === 'dance' ? 'Dance_Loop' : pose === 'talk' ? 'Idle_Talking_Loop' : 'Idle_Loop';
  avatar.pose(0, 0, false, 0, false, dt, { clip });
  avatar.root.updateWorldMatrix(true, false);
  const wave = Math.sin(time * 7) * 0.07;
  if (pose === 'wave') handTo(avatar, 'r', 0.42 + wave, 1.74, -0.14);
  else if (pose === 'peace') {
    handTo(avatar, 'r', 0.22, 1.56, -0.3);
    avatar.straighten('r', 1, 'peace');
  } else if (pose === 'cheer')
    for (const side of ['l', 'r'] as const) handTo(avatar, side, 0.4 + wave, 1.86, -0.12);
}

/** Pictures that were up before anyone came: the fair's own regulars. */
function regulars(): Photo[] {
  const shots: [
    name: string,
    clock: number,
    hour: number,
    eye: [number, number, number],
    at: [number, number, number],
    who: [number, number, number, PhotoPose, string?][],
  ][] = [
    [
      'Mei & co',
      40,
      17.6,
      [0, 1.6, 13.4],
      [0, 1.6, 0],
      [
        [-0.8, 10.4, 12, 'cheer'],
        [0, 10.6, 45, 'peace', 'candyfloss'],
        [0.8, 10.3, 71, 'wave'],
      ],
    ],
    [
      'Old Bao',
      66,
      21.4,
      [58, 1.8, 3],
      [70, 10, -14],
      [
        [59.6, 0.6, 20, 'cheer', 'balloon'],
        [60.4, 0.9, 33, 'peace'],
      ],
    ],
    [
      'Dragon tamers',
      71,
      16.4,
      [38, 1.7, 15],
      [44, 3, 24],
      [
        [39.4, 17.6, 8, 'cheer'],
        [40.3, 17.9, 57, 'cheer'],
        [38.7, 18.2, 90, 'peace'],
      ],
    ],
    ['Maya', 27, 18.2, [-29, 1.5, -22.4], [-38, 2.2, -31], [[-30.6, -24, 29, 'wave', 'pinwheel']]],
    [
      'Lin & Pearl',
      90,
      12.5,
      [-66, 1.7, -4],
      [-66, 1.5, -12],
      [
        [-66.4, -7.2, 16, 'stand', 'tanghulu'],
        [-65.6, -7.3, 41, 'peace', 'mooncake'],
      ],
    ],
    [
      'Class 5B',
      52,
      11,
      [-70, 1.9, -53],
      [-80, 2, -66],
      [
        [-72.4, -55.6, 5, 'cheer'],
        [-71.5, -56, 38, 'cheer'],
        [-73.2, -56.4, 14, 'wave'],
      ],
    ],
    [
      'Night shift',
      14,
      22.3,
      [62, 2, -50],
      [62, 2, -72],
      [
        [61, -53.4, 24, 'dance'],
        [62, -53, 49, 'cheer'],
        [63, -53.5, 66, 'dance'],
      ],
    ],
    [
      'Granny won a panda',
      33,
      15,
      [-48, 1.7, -4.4],
      [-48, 1.4, -12],
      [[-48, -7.3, 65, 'cheer', 'panda']],
    ],
    [
      'Ship crew',
      61,
      17.9,
      [-26, 2, -45],
      [-38, 6, -60],
      [
        [-28, -47.2, 7, 'cheer'],
        [-27.2, -47.9, 28, 'peace'],
      ],
    ],
    [
      'Jun',
      8,
      10.5,
      [-50, 1.7, -52],
      [-38, 5, -60],
      [
        [-47.4, -53.2, 78, 'peace', 'jianbing'],
        [-46.7, -53.9, 12, 'cheer'],
      ],
    ],
    [
      'Sweet tooth',
      57,
      14,
      [-36, 1.7, 5.2],
      [-36, 1.5, 12],
      [
        [-36.4, 8, 23, 'wave', 'mooncake'],
        [-35.6, 8.1, 59, 'stand', 'candyfloss'],
      ],
    ],
    [
      'Dodgem gang',
      22,
      19.3,
      [-62, 1.7, 41],
      [-62, 2.4, 60],
      [
        [-63, 44.2, 9, 'cheer'],
        [-62, 44.6, 31, 'peace'],
        [-61.1, 44.3, 74, 'cheer'],
      ],
    ],
    ['Grandpa Wen', 80, 16.8, [8, 1.8, 40.5], [8, 4, 60], [[8.5, 43.4, 66, 'stand', 'chiya']]],
    [
      'Lila',
      36,
      20.9,
      [2, 1.7, -23],
      [27, 3, -34],
      [
        [4.6, -24, 17, 'dance'],
        [5.2, -24.9, 48, 'wave', 'balloon'],
      ],
    ],
    [
      'The cousins',
      19,
      13.2,
      [-22, 1.7, 47.5],
      [-22, 5, 62],
      [
        [-22.8, 50.4, 3, 'peace'],
        [-22, 50.7, 26, 'cheer'],
        [-21.2, 50.3, 52, 'wave'],
      ],
    ],
    [
      'First date',
      63,
      21.8,
      [26, 1.7, 1],
      [60, 16, -14],
      [
        [28.5, 0.1, 44, 'stand', 'candyfloss'],
        [29.1, 0.4, 85, 'peace'],
      ],
    ],
    ['Tao', 74, 17.2, [-90, 1.8, 6], [-40, 5, -4], [[-87.4, 4.9, 10, 'cheer', 'tanghulu']]],
    ['Kiran', 45, 20.6, [-84, 1.7, 0], [-40, 3.4, 0], [[-81.4, 0.3, 36, 'wave', 'sparkler']]],
  ];
  return shots.map(([by, clock, hour, eye, at, who], i) => {
    const e = fairAt(eye[0], eye[2]);
    const dx = at[0] - eye[0],
      dy = at[1] - eye[1],
      dz = at[2] - eye[2];
    return {
      id: -(i + 1),
      by,
      clock,
      hour,
      eye: [e.x, FAIR.elevation + eye[1], e.z],
      yaw: Math.atan2(-dx, -dz),
      pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      fov: 46,
      people: who.map(([x, z, index, pose, carry]): PhotoPerson => {
        const p = fairAt(x, z);
        const { body, complexion, hair, hairColor, beard, outfit } = crowdAppearance(index);
        return {
          x: p.x,
          y: FAIR.elevation + 0.05,
          z: p.z,
          angle: Math.atan2(x - eye[0], z - eye[2]),
          pose,
          look: { body, complexion, hair, hairColor, beard, outfit },
          ...(carry ? { carry } : {}),
        };
      }),
    };
  });
}

export interface Darkroom {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  /** Set the whole fair as it was at a moment, draw, and put it back. */
  relive(photo: Photo, camera: THREE.Camera, draw: () => void): void;
}
/**
 * The photo wall. A picture is hung as soon as its print is made: one's own from what is on
 * the screen just then, everybody else's by setting the fair up again as it was when they
 * pressed the button (see shared/fair.ts, Photo).
 */
export class PhotoWall {
  /** Hanging now, the newest first. */
  photos: Photo[] = [];
  private readonly atlas = new THREE.WebGLRenderTarget(W * columns, H * rows, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
  private readonly film = new THREE.WebGLRenderTarget(W, H, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  readonly camera = new THREE.PerspectiveCamera(46, W / H, 0.1, 900);
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly prints: THREE.Mesh[] = [];
  private readonly paper: THREE.MeshBasicMaterial;
  /** Which photograph each place on the sheet holds. */
  private readonly developed: (number | null)[] = Array(PHOTO_WALL).fill(null);
  private readonly sitters: Avatar[] = [];
  private readonly grips: THREE.Group[] = [];
  private assets: ReferenceAssets | null = null;
  private wait = 1;
  readonly names: { text: string; at: THREE.Vector3 }[] = [];
  constructor(
    group: THREE.Group,
    private readonly room: Darkroom,
  ) {
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { film: { value: this.film.texture } },
        vertexShader: 'varying vec2 at; void main(){ at=uv; gl_Position=vec4(position.xy,0.,1.); }',
        // A little warmth and a darker edge, as from a cheap camera.
        fragmentShader: `uniform sampler2D film; varying vec2 at;
          void main(){ vec3 c=min(texture2D(film,at).rgb*.8,vec3(3.)); vec2 d=at-.5;
            c*=vec3(1.05,1.,.93)*(1.-dot(d,d)*.55); gl_FragColor=vec4(c,1.); }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.quad.frustumCulled = false;
    this.paper = new THREE.MeshBasicMaterial({ map: this.atlas.texture });
    const frames = new THREE.Group();
    const kit = new Kit();
    for (let i = 0; i < PHOTO_WALL; i++) {
      const c = i % columns,
        r = Math.floor(i / columns);
      const x = PHOTO_FRAME.x + ((columns - 1) / 2 - c) * cell,
        y = 3.1 - r * 1.72,
        z = PHOTO_FRAME.z - 0.24;
      const tilt = Math.sin(i * 12.9) * 0.035;
      kit.in({ x, y, z, ry: Math.PI, rz: tilt }, () => {
        kit.box(1.96, 1.6, 0.03, 0xfffdf6, 0, -0.05, 0);
        kit.cyl(
          0.03,
          0.03,
          0.03,
          [0xe8303a, 0x2f7fe0, 0xf5b81e][i % 3]!,
          0,
          0.7,
          0.03,
          10,
          'gloss',
          { rx: Math.PI / 2 },
        );
      });
      const print = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.35), this.paper);
      const uv = print.geometry.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++)
        uv.setXY(k, (c + uv.getX(k)) / columns, (r + uv.getY(k)) / rows);
      print.position.set(x, y + 0.03, z - 0.022);
      print.rotation.set(0, Math.PI, tilt);
      print.visible = false;
      group.add(print);
      this.prints.push(print);
    }
    kit.build(frames, { name: 'Photo frames', shadows: false });
    group.add(frames);
    this.fill([]);
  }
  useReference(assets: ReferenceAssets) {
    this.assets = assets;
  }
  /** Hang these, and the regulars' in what room is left. */
  fill(photos: readonly Photo[]) {
    this.photos = [...photos, ...regulars()].slice(0, PHOTO_WALL);
  }
  add(photo: Photo) {
    this.photos = [photo, ...this.photos.filter((p) => p.id !== photo.id)].slice(0, PHOTO_WALL);
  }
  /** The server has numbered a picture taken here: the same print, under its new number. */
  settle(photo: Photo) {
    const mine = this.photos.find(
      (p) => p.by === photo.by && Math.abs(p.clock - photo.clock) < 0.02,
    );
    if (!mine) return this.add(photo);
    const at = this.developed.indexOf(mine.id);
    mine.id = photo.id;
    if (at >= 0) this.developed[at] = photo.id;
  }
  /** Which place on the sheet a photograph has, or a free one for it. */
  private place(id: number) {
    const had = this.developed.indexOf(id);
    if (had >= 0) return had;
    const hung = new Set(this.photos.map((p) => p.id));
    return this.developed.findIndex((held) => held === null || !hung.has(held));
  }
  /** Print what this wall's camera sees now as photograph `id`. */
  expose(id: number) {
    const { renderer, scene } = this.room;
    const at = this.place(id);
    if (at < 0) return;
    const target = renderer.getRenderTarget(),
      clear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.film);
    renderer.render(scene, this.camera);
    renderer.autoClear = false;
    this.atlas.viewport.set((at % columns) * W, Math.floor(at / columns) * H, W, H);
    this.atlas.scissor.copy(this.atlas.viewport);
    this.atlas.scissorTest = true;
    renderer.setRenderTarget(this.atlas);
    renderer.render(this.quad, this.flat);
    renderer.setRenderTarget(target);
    renderer.autoClear = clear;
    this.developed[at] = id;
  }
  private aim(photo: Photo) {
    this.camera.position.set(...photo.eye);
    this.camera.rotation.set(photo.pitch, photo.yaw, 0, 'YXZ');
    this.camera.fov = photo.fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
  /** Stand the people of a photograph where they stood. */
  private pose(photo: Photo) {
    photo.people.forEach((person, i) => {
      let avatar = this.sitters[i];
      const look = normalizeAppearance(person.look);
      if (!avatar) {
        avatar = this.sitters[i] = new Avatar(this.assets!, look);
        const grip = (this.grips[i] = new THREE.Group());
        avatar.hold('r', grip);
        this.room.scene.add(avatar.root);
      }
      avatar.setAppearance(look);
      avatar.setShadows(true);
      avatar.root.visible = true;
      avatar.root.position.set(person.x, person.y, person.z);
      avatar.root.rotation.set(0, person.angle, 0);
      strike(avatar, person.pose, photo.clock, 0.4 + (photo.clock % 1));
      this.grips[i]!.clear();
      if (person.carry) {
        this.grips[i]!.add(handheld(person.carry).group);
        if (person.pose !== 'cheer' && person.pose !== 'wave')
          carryIt(avatar, this.grips[i]!, person.carry, 0, -1, person.angle);
        else level(this.grips[i]!, person.angle);
      }
    });
  }
  /** One print at a time while someone is near enough to see it. */
  update(dt: number, near: boolean, night: number) {
    // Lit by the lamps along the top, less than the sun does.
    this.paper.color.setScalar(0.95 - night * 0.45);
    if (near && this.assets) {
      this.wait -= dt;
      const next = this.wait <= 0 && this.photos.find((p) => !this.developed.includes(p.id));
      if (next) {
        this.wait = 0.35;
        this.aim(next);
        this.room.relive(next, this.camera, () => {
          this.pose(next);
          this.expose(next.id);
          for (const avatar of this.sitters) avatar.root.visible = false;
        });
      }
    }
    // A print hangs where it was first pinned; the wall is a jumble, not a list.
    const hung = new Set(this.photos.map((p) => p.id));
    this.prints.forEach((print, i) => {
      const id = this.developed[i];
      print.visible = id !== null && id !== undefined && hung.has(id);
    });
  }
  /** Whose picture hangs nearest a point on the wall. */
  whose(x: number, y: number) {
    let best: { d: number; photo: Photo } | null = null;
    this.prints.forEach((print, i) => {
      const photo = this.photos.find((p) => p.id === this.developed[i]);
      if (!photo || !print.visible) return;
      const d = Math.hypot(print.position.x - x, (print.position.y - y) * 0.6);
      if (!best || d < best.d) best = { d, photo };
    });
    return (best as { d: number; photo: Photo } | null)?.photo ?? null;
  }
}
