import * as THREE from 'three';
import { LAUNCH, SHOWS, SHOW_LENGTH } from '../../../shared/fair.js';
import { chance } from './Ride.js';

/** Sparks in each burst, and how many bursts can be in the sky at once. */
const SPARKS = 420,
  SHELLS = 22;
/** Seconds a shell climbs, and its stars burn. */
const CLIMB = 1.5,
  BURN = 3.1;
const COLORS = [0xff4a5c, 0xffc94a, 0x5ad7ff, 0x9dff7a, 0xd58bff, 0xff8a3a, 0xffffff, 0xff7ad0];
/** How the stars fly: a ball, a ring, a willow that droops, a palm, a heart. */
type Kind = 0 | 1 | 2 | 3 | 4;

export interface Shell {
  /** Seconds since it left the ground. */
  age: number;
  x: number;
  y: number;
  z: number;
  color: number;
  second: number;
  kind: Kind;
  size: number;
}
/** Shells a second into the show, each at its own place in the sky, given by its number. */
function shellAt(n: number, night: number, out: Shell) {
  const c = (k: number) => chance(n, night, k);
  out.x = LAUNCH.x + (c(1) - 0.5) * 70;
  out.z = LAUNCH.z + (c(2) - 0.5) * 60;
  out.y = 62 + c(3) * 42;
  out.color = COLORS[Math.floor(c(4) * 8)]!;
  out.second = COLORS[Math.floor(c(5) * 8)]!;
  out.kind = Math.floor(c(6) * 5) as Kind;
  out.size = 22 + c(7) * 18;
  return out;
}
/** When shell `n` goes up, in seconds from the start: slow to begin, all at once at the end. */
export function firedAt(n: number) {
  if (n < 30) return n * 1.2;
  if (n < 76) return 36 + (n - 30) * 0.5;
  return 59 + (n - 76) * 0.3;
}
/** Shells in a whole show. */
export const VOLLEYS = 120;
/** Seconds into the show at this hour of the clock, or −1. `daySeconds`: a day's real length. */
export function showTime(hour: number, daySeconds: number) {
  for (const start of SHOWS) {
    const since = ((((hour - start) % 24) + 24) % 24) * (daySeconds / 24);
    if (since < SHOW_LENGTH + 6) return since;
  }
  return -1;
}

/**
 * Fireworks: every spark of every shell is worked out by the graphics card from when it was
 * fired, so a sky full of them is one draw and costs nothing to keep moving. The big show
 * goes by the world's clock; rockets that people buy are let off where they stand.
 */
export class Fireworks {
  private readonly points: THREE.Points;
  private readonly shells: { value: THREE.Vector4[] };
  private readonly looks: { value: THREE.Vector4[] };
  private readonly tints: { value: THREE.Color[] };
  private readonly scale = { value: 600 };
  private readonly own: Shell[] = [];
  private readonly blank: Shell = {
    age: 0,
    x: 0,
    y: 0,
    z: 0,
    color: 0,
    second: 0,
    kind: 0,
    size: 0,
  };
  private readonly heard = new Set<string>();
  /** Light thrown over the ground by the bursts just now, 0 to 1, and its color. */
  flash = 0;
  readonly tint = new THREE.Color();
  /** Told of every launch and burst, for its sound. */
  onSound:
    ((what: 'launch' | 'burst' | 'crackle', at: THREE.Vector3, size: number) => void) | null = null;
  constructor(scene: THREE.Scene) {
    const count = SPARKS * SHELLS;
    const data = new Float32Array(count * 4),
      which = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const k = i % SPARKS;
      const y = 1 - (2 * (k + 0.5)) / SPARKS,
        r = Math.sqrt(1 - y * y),
        a = k * 2.39996;
      data.set([Math.cos(a) * r, y, Math.sin(a) * r, chance(k, 5)], i * 4);
      which[i] = Math.floor(i / SPARKS);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('way', new THREE.BufferAttribute(data, 4));
    geometry.setAttribute('which', new THREE.BufferAttribute(which, 1));
    this.shells = { value: Array.from({ length: SHELLS }, () => new THREE.Vector4(0, 0, 0, -1)) };
    this.looks = { value: Array.from({ length: SHELLS }, () => new THREE.Vector4()) };
    this.tints = { value: Array.from({ length: SHELLS * 2 }, () => new THREE.Color()) };
    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { shells: this.shells, looks: this.looks, tints: this.tints, scale: this.scale },
        vertexShader: `
          attribute vec4 way; attribute float which;
          uniform vec4 shells[${SHELLS}]; uniform vec4 looks[${SHELLS}]; uniform vec3 tints[${SHELLS * 2}]; uniform float scale;
          varying vec3 vColor; varying float vAlpha;
          void main(){
            int i=int(which+.5); vec4 shell=shells[i]; vec4 look=looks[i];
            float age=shell.w; vec3 p=shell.xyz; float size=.42; float alpha=0.;
            vec3 color=way.w<.5?tints[i*2]:tints[i*2+1];
            float climb=${CLIMB.toFixed(2)};
            if(age>=0.&&age<climb){
              // The rising spark, with a tail of embers behind it.
              float back=way.w*.35; float u=max(0.,age-back)/climb;
              float up=1.-pow(1.-u,2.);
              p.y=look.z+(shell.y-look.z)*up;
              p.xz+=way.xz*back*1.6; p.x+=sin(age*9.+way.w*3.)*.25;
              alpha=(1.-way.w)*.9; color=vec3(1.,.78,.42); size=.34;
            } else if(age>=climb){
              float t=age-climb; float burn=${BURN.toFixed(2)}; float kind=look.y;
              vec3 d=way.xyz; float speed=1.;
              if(kind<.5) speed=.86+.14*way.w;
              else if(kind<1.5){ float a=way.w*6.2832+way.x*.05; d=vec3(cos(a),sin(a)*.42,sin(a)*.9); }
              else if(kind<2.5){ speed=.55+.45*way.w; burn*=1.3; }
              else if(kind<3.5){ float a=floor(way.w*11.)/11.*6.2832; d=normalize(vec3(cos(a),.55+.1*way.y,sin(a))); speed=.35+.65*fract(way.w*53.); }
              else { float a=way.w*6.2832; float s=sin(a);
                d=vec3(s*s*s,(13.*cos(a)-5.*cos(2.*a)-2.*cos(3.*a)-cos(4.*a))/16.,way.y*.06); d=vec3(d.x*.7,d.y,d.x*.7+d.z); }
              // Flung out hard, stopped by the air, then falling.
              float reach=look.x*(1.-exp(-t*2.3));
              p+=d*speed*reach; p.y-=(kind>1.5&&kind<2.5?2.6:1.5)*t*t;
              float left=1.-t/burn;
              alpha=clamp(left*1.6,0.,1.);
              if(way.w>.72) alpha*=step(.35,fract(sin(floor(t*17.)+way.x*91.)*43758.5));
              color=mix(color,vec3(1.,.62,.25),kind>1.5&&kind<3.5?smoothstep(.2,1.,t/burn):0.);
              color=mix(vec3(1.),color,smoothstep(0.,.22,t));
              size=1.15*(.5+.5*left);
            }
            vec4 at=modelViewMatrix*vec4(p,1.);
            gl_Position=alpha>0.?projectionMatrix*at:vec4(2.,2.,2.,1.);
            gl_PointSize=clamp(size*scale*2./max(1.,-at.z),1.6,40.);
            vColor=color; vAlpha=alpha;
          }`,
        fragmentShader: `
          varying vec3 vColor; varying float vAlpha;
          void main(){
            float d=length(gl_PointCoord-.5)*2.;
            float glow=exp(-d*d*4.)*(1.-smoothstep(.8,1.,d));
            gl_FragColor=vec4(vColor*(1.+1.6*exp(-d*d*18.)),1.)*glow*vAlpha*1.7;
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.name = 'Fireworks';
    scene.add(this.points);
  }
  /** A bought rocket, let off from the ground at a place. */
  launch(x: number, ground: number, z: number, seed: number) {
    const shell = shellAt(seed, 77, { ...this.blank });
    this.own.push({
      ...shell,
      age: 0,
      x: x + (chance(seed, 8) - 0.5) * 6,
      z: z + (chance(seed, 9) - 0.5) * 6,
      y: ground + 34 + chance(seed, 10) * 14,
      size: 11 + chance(seed, 11) * 6,
    });
    if (this.own.length > 6) this.own.shift();
  }
  get busy() {
    return this.points.visible;
  }
  private readonly at = new THREE.Vector3();
  /** `show`: seconds into the night's show, or −1. */
  update(dt: number, show: number, day: number, pixels: number, ground = 1.6) {
    this.scale.value = pixels;
    this.flash = 0;
    let slot = 0;
    const put = (shell: Shell, name: string) => {
      if (slot >= SHELLS || shell.age < 0 || shell.age > CLIMB + BURN * 1.35) return;
      this.shells.value[slot]!.set(shell.x, shell.y, shell.z, shell.age);
      this.looks.value[slot]!.set(shell.size, shell.kind, ground, 0);
      this.tints.value[slot * 2]!.setHex(shell.color);
      this.tints.value[slot * 2 + 1]!.setHex(shell.second);
      slot++;
      const since = shell.age - CLIMB;
      const bright = since < 0 ? 0 : Math.exp(-since * 2.4);
      if (bright > this.flash) {
        this.flash = bright;
        this.tint.setHex(shell.color);
      }
      this.tell(name, shell);
    };
    if (show >= 0)
      for (let n = VOLLEYS - 1; n >= 0; n--) {
        const age = show - firedAt(n);
        if (age < 0 || age > CLIMB + BURN * 1.35) continue;
        shellAt(n, day, this.blank).age = age;
        put(this.blank, `s${n}`);
      }
    else if (this.heard.size > 60) this.heard.clear();
    this.own.forEach((shell, i) => {
      shell.age += dt;
      put(shell, `o${shell.x.toFixed(2)}${shell.z.toFixed(2)}${i * 0}`);
    });
    while (this.own[0] && this.own[0].age > 7) this.own.shift();
    for (let i = slot; i < SHELLS; i++) this.shells.value[i]!.w = -1;
    this.points.visible = slot > 0;
  }
  private tell(name: string, shell: Shell) {
    const say = (what: 'launch' | 'burst' | 'crackle', from: number, size: number) => {
      const key = `${name}${what}`;
      if (shell.age < from || shell.age > from + 0.5 || this.heard.has(key)) return;
      this.heard.add(key);
      this.onSound?.(what, this.at.set(shell.x, what === 'launch' ? 2 : shell.y, shell.z), size);
    };
    say('launch', 0, shell.size);
    say('burst', CLIMB, shell.size);
    if (shell.kind === 2 || shell.kind === 3) say('crackle', CLIMB + 0.7, shell.size);
  }
}
