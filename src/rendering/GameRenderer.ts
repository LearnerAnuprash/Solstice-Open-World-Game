import * as THREE from 'three';
import { updateShown } from './Matrices.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { terrainHeight } from '../world/Terrain.js';
import { ATMOSPHERES } from '../core/config.js';
import { PHASE_HOURS, daylight, type Daylight } from '../core/Daylight.js';
import type { Atmosphere, Position2D, Quality } from '../core/types.js';

/**
 * The drawing resolution each quality may use, as [lowest, highest] pixel ratio: the
 * governor below works between them to hold the frame rate.
 */
const PIXELS: Record<Quality, readonly [number, number]> = {
  high: [0.9, 1.5],
  medium: [0.7, 1.2],
  low: [0.55, 0.85],
};
const SHADOW_SIZE: Record<Quality, number> = { high: 2048, medium: 1024, low: 512 };

/** How bright something has to be to glow in the dark. */
const LAMP = 1.1;
/** Smooth noise, and a few octaves of it, for the clouds and the sea. */
const NOISE = `
  float hash(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*37.);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
  float clouds(vec2 p){float v=0.,a=.5;mat2 turn=mat2(1.6,1.2,-1.2,1.6);
    for(int i=0;i<OCTAVES;i++){v+=a*noise(p);p=turn*p;a*=.5;}return v;}`;

export class GameRenderer {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.15, 4500);
  readonly renderer: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly sun = new THREE.DirectionalLight(0xffce99, 3.2);
  readonly ambient = new THREE.HemisphereLight(0x9fbbd8, 0x77706b, 1.8);
  readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  needsRender = true;
  quality: Quality = 'high';
  /** The look nearest the current blend; headlights and the settings go by it. */
  atmosphere: Atmosphere = 'sunset';
  /** How much of the night look is in the sky now (0 to 1). */
  night = 0;
  elapsed = 0;
  /** Height of the sun above the player, for its shadows: low in the evening. */
  private sunHeight = 65;
  private readonly fog = new THREE.FogExp2(0, 0);
  private readonly fromColor = new THREE.Color();
  private readonly toColor = new THREE.Color();
  private readonly toVector = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const environment = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(environment, 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    environment.dispose();
    pmrem.dispose();
    this.scene.add(this.ambient, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, {
      left: -115,
      right: 115,
      top: 115,
      bottom: -115,
      near: 1,
      far: 420,
    });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.22;

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(3500, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color() },
          horizon: { value: new THREE.Color() },
          sunDirection: { value: new THREE.Vector3() },
          night: { value: 0 },
          time: { value: 0 },
          sunColor: { value: new THREE.Color() },
        },
        defines: { OCTAVES: 5 },
        vertexShader: `varying vec3 vPosition; void main(){ vPosition = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying vec3 vPosition; uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDirection; uniform float night; uniform float time; uniform vec3 sunColor;
        ${NOISE}
        void main(){
          vec3 d=normalize(vPosition); float h=max(d.y,0.);
          vec3 color=mix(horizon,top,pow(smoothstep(0.,.85,h),.65));
          float s=max(dot(d,normalize(sunDirection)),0.);
          color+=vec3(1.,.52,.26)*pow(s,12.)*.35*(1.-night);
          color+=vec3(1.,.79,.46)*smoothstep(.9995,.99985,s)*4.*(1.-night);
          color+=vec3(.72,.84,1.)*smoothstep(.9997,.9999,s)*night*2.;
          float stars=step(.9985,hash(floor(d.xz/max(d.y,.01)*750.)))*smoothstep(.15,.4,d.y);
          color+=stars*night*.8;
          // Fair-weather clouds on a flat layer, drifting: lit from the sun's side, gray
          // beneath, gone in the haze at the horizon.
          if(d.y>.015){
            vec2 at=d.xz/(d.y+.12)*1.15+vec2(time*.004,time*.0016);
            float body=clouds(at);
            float cover=smoothstep(.5,.74,body)*smoothstep(.015,.2,d.y);
            if(cover>.003){
              vec3 sun=normalize(sunDirection);
              float toward=clouds(at+sun.xz*.16);
              float lit=clamp(.62+(body-toward)*2.6,0.,1.);
              vec3 shade=mix(horizon,top,.45)*.72+.05*(1.-night);
              vec3 bright=mix(sunColor*.92+.1,horizon*1.7,night);
              vec3 cloud=mix(shade,bright,lit*(1.-.35*smoothstep(.62,.9,body)));
              cloud+=sunColor*pow(s,24.)*(1.-smoothstep(.5,.8,body))*.8*(1.-night);
              color=mix(color,cloud,cover*mix(.88,.5,night));
            }
          }
          gl_FragColor=vec4(color,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    this.scene.add(this.sky);
    this.water = new THREE.Mesh(
      // In 500 m squares: across two triangles 14 km long, depth is rounded so coarsely that
      // the sea can come out in front of the road above it.
      new THREE.PlaneGeometry(14000, 14000, 28, 28),
      new THREE.ShaderMaterial({
        uniforms: {
          time: { value: 0 },
          waterColor: { value: new THREE.Color(0x4e8d9e) },
          skyColor: { value: new THREE.Color(0xf1ad8b) },
          eye: { value: this.camera.position },
          night: { value: 0 },
          topColor: { value: new THREE.Color() },
          sunColor: { value: new THREE.Color() },
          sunDirection: { value: new THREE.Vector3(0, 1, 0) },
        },
        defines: { OCTAVES: 3 },
        vertexShader: `varying vec3 worldPos; void main(){ vec4 p=modelMatrix*vec4(position,1.);worldPos=p.xyz;gl_Position=projectionMatrix*viewMatrix*p; }`,
        // Swell and ripples as a real slope, which the sky and the sun are mirrored in; both
        // calm down with distance, where they would only shimmer.
        fragmentShader: `varying vec3 worldPos; uniform float time; uniform vec3 waterColor; uniform vec3 skyColor; uniform vec3 topColor; uniform vec3 sunColor; uniform vec3 sunDirection; uniform vec3 eye; uniform float night;
        ${NOISE}
        float swell(vec2 p){
          float h=sin(p.x*.11+time*.7+sin(p.y*.05)*1.5)*.5+sin(p.y*.17-time*.6+p.x*.06)*.35;
          h+=clouds(p*.22+vec2(time*.16,time*.1))*1.5;
          return h+noise(p*1.5-vec2(time*.7,-time*.5))*.22;}
        void main(){ vec2 p=worldPos.xz;
          vec3 to=eye-worldPos;float far=length(to);vec3 view=to/far;
          float calm=1./(1.+far*.006);
          float h=swell(p);
          vec2 slope=vec2(swell(p+vec2(.35,0.))-h,swell(p+vec2(0.,.35))-h)*calm*.75;
          vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
          float fresnel=.03+.97*pow(1.-max(dot(normal,view),0.),4.);
          vec3 mirror=reflect(-view,normal);
          vec3 sky=mix(skyColor,topColor,pow(smoothstep(0.,.7,max(mirror.y,0.)),.65));
          vec3 body=waterColor*(.62+.16*h*calm+.25*max(view.y,0.));
          vec3 color=mix(body,sky,fresnel*.85);
          float glint=pow(max(dot(mirror,normalize(sunDirection)),0.),mix(90.,320.,calm));
          color+=sunColor*glint*mix(1.1,.35,night)*(.6+2.2*calm);
          float foam=smoothstep(1.62,1.95,h)*smoothstep(.45,.75,noise(p*2.6+time*.25))*calm;
          color=mix(color,vec3(.86,.9,.9)*mix(1.,.2,night),foam*.55);
          gl_FragColor=vec4(color,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(-5000, -0.35, 0);
    this.scene.add(this.water);
    const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.6, LAMP);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.scene.fog = this.fog;
    this.setDaylight(daylight(PHASE_HOURS.sunset));
    window.addEventListener('resize', () => this.resize());
  }
  /** Light the world for a moment of the day: the two nearest looks, blended. */
  setDaylight(light: Daylight) {
    const from = ATMOSPHERES[light.from],
      to = ATMOSPHERES[light.to],
      t = light.blend;
    const mix = (a: number, b: number) => a + (b - a) * t;
    const color = (target: THREE.Color, a: number, b: number) =>
      target.lerpColors(this.fromColor.setHex(a), this.toColor.setHex(b), t);
    this.atmosphere = light.phase;
    this.night = light.night;
    this.needsRender = true;
    this.scene.environmentIntensity = 0.45 - 0.25 * light.night;
    const sky = this.sky.material.uniforms;
    color(sky.top.value, from.top, to.top);
    color(sky.horizon.value, from.horizon, to.horizon);
    sky.sunDirection.value
      .fromArray(from.skySun)
      .lerp(this.toVector.fromArray(to.skySun), t)
      .normalize();
    sky.night.value = light.night;
    color(this.sun.color, from.sun, to.sun);
    this.sun.intensity = mix(from.sunPower, to.sunPower);
    this.sunHeight = mix(light.from === 'sunset' ? 65 : 160, light.to === 'sunset' ? 65 : 160);
    this.ambient.intensity = mix(from.ambient, to.ambient);
    // White paint in full sun is bright, not a lamp: only what outshines it glows.
    this.bloom.threshold = Math.max(
      LAMP,
      (this.sun.intensity + this.ambient.intensity) / Math.PI + this.scene.environmentIntensity,
    );
    // By day, glints fade into their glow instead of switching it on.
    const highPass = this.bloom.highPassUniforms as Record<string, THREE.IUniform<number>>;
    highPass.smoothWidth!.value = 0.01 + (this.bloom.threshold - LAMP) * 0.5;
    color(this.fog.color, from.fog, to.fog);
    this.fog.density = mix(from.fogDensity, to.fogDensity);
    this.renderer.toneMappingExposure = mix(from.exposure, to.exposure);
    const water = this.water.material.uniforms;
    color(water.skyColor.value, from.horizon, to.horizon);
    water.waterColor.value.lerpColors(
      this.fromColor.setHex(0x407d89),
      this.toColor.setHex(0x102d42),
      light.night,
    );
    water.night.value = light.night;
    water.topColor.value.copy(sky.top.value);
    water.sunDirection.value.copy(sky.sunDirection.value);
    water.sunColor.value.copy(this.sun.color);
    sky.sunColor.value.copy(this.sun.color);
  }
  setQuality(quality: Quality) {
    this.quality = quality;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.autoUpdate = quality === 'high';
    this.renderer.shadowMap.needsUpdate = true;
    const size = SHADOW_SIZE[quality];
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.renderer.setPixelRatio(this.pixelRange()[1]);
    this.bloom.enabled = quality === 'high';
    this.frameTime = 1 / 60;
    this.settled = 0;
    this.resize();
  }
  /** The pixel ratios this quality may draw at on this screen. */
  private pixelRange() {
    const [lowest, highest] = PIXELS[this.quality];
    const top = Math.min(devicePixelRatio, highest);
    return [Math.min(lowest, top), top] as const;
  }
  /** Average time between frames, and how long since the resolution last changed. */
  private frameTime = 1 / 60;
  private settled = 0;
  /**
   * Hold the frame rate by drawing fewer pixels when frames run long, and more again once
   * they have been quick for a while. The gap between the two thresholds, and the wait
   * between changes, keep it from hunting back and forth.
   */
  private govern(dt: number) {
    if (dt <= 0) return;
    this.frameTime += (Math.min(dt, 0.1) - this.frameTime) * 0.04;
    this.settled += dt;
    if (this.settled < 2.5) return;
    const [lowest, highest] = this.pixelRange();
    const ratio = this.renderer.getPixelRatio();
    let next = ratio;
    if (this.frameTime > 1 / 46 && ratio > lowest + 0.01) next = Math.max(lowest, ratio - 0.1);
    else if (this.frameTime < 1 / 57 && ratio < highest - 0.01 && this.settled > 8)
      next = Math.min(highest, ratio + 0.05);
    if (next === ratio) return;
    this.renderer.setPixelRatio(next);
    this.settled = 0;
    this.resize();
  }
  /** The current drawing resolution, for diagnostics. */
  get pixelRatio() {
    return this.renderer.getPixelRatio();
  }
  private shadowFrame = 0;
  private readonly sunAt = new THREE.Vector3();
  resize() {
    this.needsRender = true;
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(innerWidth, innerHeight);
  }
  /**
   * Make every shader and send every texture in the scene to the graphics card, seen yet or
   * not, so that nothing stalls the game when it first comes into view.
   */
  async prepare(headlights: THREE.Object3D) {
    const { renderer, scene, camera } = this;
    // A shader is made for where it draws to: at High that is the composer's own image, and
    // shaders made for the screen would all be made again on first sight.
    const target = renderer.getRenderTarget(),
      driving = headlights.visible;
    // It is made for a number of lights as well, and a car's lamps are only there while
    // driving: once with them and once without, or getting out would make them all again.
    for (const lit of [!driving, driving]) {
      headlights.visible = lit;
      if (this.quality === 'high') renderer.setRenderTarget(this.composer.readBuffer);
      const made = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(target);
      headlights.visible = driving;
      await made;
    }
    const textures = new Set<THREE.Texture>();
    scene.traverse((object) => {
      const { material } = object as Partial<THREE.Mesh>;
      for (const one of Array.isArray(material) ? material : material ? [material] : [])
        for (const value of Object.values(one))
          if (
            value instanceof THREE.Texture &&
            !(value as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture &&
            (value.image as { width?: number } | null)?.width
          )
            textures.add(value);
    });
    let since = performance.now();
    for (const texture of textures) {
      renderer.initTexture(texture);
      if (performance.now() - since < 40) continue;
      // The loading screen keeps moving meanwhile.
      await new Promise(requestAnimationFrame);
      since = performance.now();
    }
  }
  /**
   * One frame with everything that is not hidden, whichever way the camera looks, so that
   * all of it is on the graphics card before the game starts.
   */
  drawAll(focus: Position2D) {
    const culled: THREE.Object3D[] = [];
    this.scene.traverseVisible((object) => {
      if (!object.frustumCulled) return;
      object.frustumCulled = false;
      culled.push(object);
    });
    this.render(0, focus);
    for (const object of culled) object.frustumCulled = true;
  }
  render(dt: number, focus: Position2D) {
    this.renderer.info.reset();
    this.needsRender = false;
    this.elapsed += dt;
    this.water.material.uniforms.time.value = this.elapsed;
    this.sky.material.uniforms.time.value = this.elapsed;
    const x = Math.round(focus.x / 4) * 4,
      z = Math.round(focus.z / 4) * 4;
    const elevation = terrainHeight(x, z);
    this.sun.position.set(x - 90, elevation + this.sunHeight, z - 100);
    this.sun.target.position.set(x, elevation, z);
    this.sky.position.copy(this.camera.position);
    // At medium quality the sun's shadows are drawn every other frame, and at once when
    // the sun has moved with the player.
    if (this.quality === 'medium') {
      const moved = !this.sunAt.equals(this.sun.position);
      this.sunAt.copy(this.sun.position);
      this.renderer.shadowMap.needsUpdate = moved || (this.shadowFrame++ & 1) === 0;
    }
    this.govern(dt);
    // Bloom needs the composer; without it, drawing straight to the screen saves a pass.
    updateShown(this.scene);
    this.scene.matrixWorldAutoUpdate = false;
    if (this.quality === 'high') this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    // Anyone else who draws the scene (photographs) goes the ordinary way.
    this.scene.matrixWorldAutoUpdate = true;
  }
}
