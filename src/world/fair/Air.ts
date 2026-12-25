import * as THREE from 'three';

const color = new THREE.Color();
/**
 * Drops and steam: each a point on a path of its own, over and over, worked out by the
 * graphics card from where it starts. The fountain and all the kettles are one draw.
 */
export class Motes {
  readonly time = { value: 0 };
  private readonly data = {
    from: [] as number[],
    way: [] as number[],
    tint: [] as number[],
    life: [] as number[],
  };
  private built: THREE.Points | null = null;
  private put(
    from: readonly number[],
    way: readonly number[],
    life: number,
    phase: number,
    gravity: number,
    size: number,
    hex: number,
    alpha: number,
  ) {
    this.data.from.push(...from, phase);
    this.data.way.push(...way, gravity);
    color.setHex(hex);
    this.data.tint.push(color.r, color.g, color.b, alpha);
    this.data.life.push(life, size);
  }
  water(
    from: readonly [number, number, number],
    way: readonly [number, number, number],
    life: number,
    phase: number,
  ) {
    this.put(from, way, life, phase, 9.8, 0.055, 0xdff4ff, 0.75);
  }
  steam(from: readonly [number, number, number], phase: number, hex: number) {
    const a = phase * 40;
    this.put(from, [Math.cos(a) * 0.1, 0.62, Math.sin(a) * 0.1], 2.6, phase, 0, 0.5, hex, 0.13);
  }
  get points() {
    if (this.built) return this.built;
    const geometry = new THREE.BufferGeometry();
    const put = (name: string, array: number[], size: number) =>
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
    put(
      'position',
      this.data.from.filter((_, i) => i % 4 < 3),
      3,
    );
    put('from', this.data.from, 4);
    put('way', this.data.way, 4);
    put('tint', this.data.tint, 4);
    put('life', this.data.life, 2);
    const material = new THREE.ShaderMaterial({
      uniforms: { time: this.time },
      vertexShader: `
        attribute vec4 from; attribute vec4 way; attribute vec4 tint; attribute vec2 life;
        uniform float time; varying vec4 vTint;
        void main(){
          float u=fract(time/life.x+from.w),t=u*life.x;
          vec3 p=from.xyz+way.xyz*t;p.y-=.5*way.w*t*t;
          float steam=step(way.w,.1);
          p.x+=steam*sin(t*2.+from.w*20.)*.1*t;
          vec4 at=modelViewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*at;
          gl_PointSize=clamp(life.y*(1.+steam*u*1.6)*projectionMatrix[1][1]*420./max(.1,-at.z),1.,120.);
          vTint=tint;vTint.a*=mix(1.,smoothstep(0.,.15,u)*(1.-u),steam);
        }`,
      fragmentShader: `
        varying vec4 vTint;
        void main(){
          float d=length(gl_PointCoord-.5)*2.;
          float a=vTint.a*smoothstep(1.,.2,d);
          if(a<.004)discard;
          gl_FragColor=vec4(vTint.rgb,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.built = new THREE.Points(geometry, material);
    this.built.frustumCulled = false;
    this.built.name = 'Fair water and steam';
    return this.built;
  }
}

/** Lamplight lying on the ground: soft round pools, all one draw, up only at night. */
export class Pools {
  private readonly spots: { x: number; z: number; r: number; hex: number }[] = [];
  private built: THREE.InstancedMesh | null = null;
  private readonly material: THREE.MeshBasicMaterial;
  constructor() {
    const size = 64,
      data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const d = Math.hypot((x / (size - 1)) * 2 - 1, (y / (size - 1)) * 2 - 1),
          at = (y * size + x) * 4;
        data.fill(Math.round(255 * Math.max(0, 1 - d) ** 1.6), at, at + 4);
      }
    const map = new THREE.DataTexture(data, size, size);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.material = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -20,
    });
  }
  add(x: number, z: number, r: number, hex: number) {
    this.spots.push({ x, z, r, hex });
  }
  get mesh() {
    if (this.built) return this.built;
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.built = new THREE.InstancedMesh(plane, this.material, this.spots.length);
    const place = new THREE.Matrix4();
    this.spots.forEach(({ x, z, r, hex }, i) => {
      place.makeScale(r, 1, r).setPosition(x, 0.09 + (i % 7) * 0.002, z);
      this.built!.setMatrixAt(i, place);
      this.built!.setColorAt(i, color.setHex(hex));
    });
    this.built.frustumCulled = false;
    this.built.name = 'Fair lamplight';
    return this.built;
  }
  set(night: number) {
    this.built!.visible = night > 0.04;
    this.material.opacity = 0.5 * night;
  }
}
