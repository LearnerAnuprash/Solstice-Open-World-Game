import * as THREE from 'three';
import { Vehicle } from '../entities/Vehicle.js';
import { Avatar } from '../entities/Avatar.js';
import { UNIFORMS } from '../../shared/outfits.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';
import { crowdAppearance } from '../core/Appearance.js';
import { angleDelta, damp } from '../core/math.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import type { CopSnapshot } from '../../shared/protocol.js';

interface Pose {
  x: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
}
interface Cruiser {
  car: Vehicle;
  target: Pose;
}
interface Officer {
  avatar: Avatar;
  weapon: THREE.Group;
  position: THREE.Vector3;
  angle: number;
  target: Pose;
  mode: number;
}

/** Seconds without news before another player's police are taken away. */
const STALE = 1.6;

/**
 * The police chasing another player, as that player's game reports them: cruisers with
 * their lights on and officers on foot, eased between updates. They are only pictures
 * here; the chase itself runs on the wanted player's game.
 */
export class RemotePolice {
  readonly cars: Cruiser[] = [];
  readonly officers: Officer[] = [];
  private age = Infinity;
  private nextId = 7000;
  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: ReferenceAssets | null,
  ) {}
  apply(snapshot: CopSnapshot) {
    this.age = 0;
    const cars = snapshot.cars.length / 5;
    while (this.cars.length > cars) this.cars.pop()!.car.mesh.removeFromParent();
    for (let i = 0; i < cars; i++) {
      const [x, y, z, angle, speed] = snapshot.cars.slice(i * 5, i * 5 + 5);
      const target = { x, y, z, angle, speed };
      let cruiser = this.cars[i];
      if (!cruiser) {
        const car = new Vehicle(this.scene, this.nextId++, 0xffffff, { x, z }, angle, 'police');
        car.position.y = y;
        car.siren = true;
        car.remote = true;
        this.assets?.dressVehicle(car);
        cruiser = { car, target };
        this.cars.push(cruiser);
      }
      cruiser.target = target;
    }
    const officers = snapshot.officers.length / 6;
    while (this.officers.length > officers) this.remove(this.officers.pop()!);
    for (let i = 0; i < officers; i++) {
      const [x, y, z, angle, speed, mode] = snapshot.officers.slice(i * 6, i * 6 + 6);
      const target = { x, y, z, angle, speed };
      let officer = this.officers[i];
      if (!officer && this.assets) {
        const avatar = new Avatar(this.assets, crowdAppearance(9000 + i * 7), UNIFORMS.police);
        const weapon = new THREE.Group();
        weapon.add(weaponModel(WEAPONS[1], this.assets));
        avatar.mountWeapon(weapon);
        this.scene.add(avatar.root);
        officer = {
          avatar,
          weapon,
          position: new THREE.Vector3(x, y, z),
          angle,
          target,
          mode,
        };
        this.officers.push(officer);
      }
      if (officer) {
        officer.target = target;
        officer.mode = mode;
      }
    }
  }
  get active() {
    return this.cars.length > 0 || this.officers.length > 0;
  }
  update(dt: number, ground: (x: number, z: number, y: number) => number) {
    this.age += dt;
    if (this.age > STALE) {
      this.clear();
      return;
    }
    for (const { car, target } of this.cars) {
      const far = Math.hypot(car.position.x - target.x, car.position.z - target.z) > 25;
      const rate = far ? 1 : 1 - Math.exp(-dt * 8);
      car.previousPosition.copy(car.position);
      car.position.x += (target.x - car.position.x) * rate;
      car.position.y += (target.y - car.position.y) * rate;
      car.position.z += (target.z - car.position.z) * rate;
      car.angle += angleDelta(car.angle, target.angle) * rate;
      car.speed = damp(car.speed, target.speed, 6, dt);
      car.orient((x, z) => ground(x, z, car.position.y + 0.5));
      car.animate(dt);
    }
    for (const officer of this.officers) {
      const rate = 1 - Math.exp(-dt * 10);
      const { target } = officer;
      officer.position.x += (target.x - officer.position.x) * rate;
      officer.position.y += (target.y - officer.position.y) * rate;
      officer.position.z += (target.z - officer.position.z) * rate;
      officer.angle += angleDelta(officer.angle, target.angle) * rate;
      const root = officer.avatar.root;
      root.position.copy(officer.position);
      root.rotation.set(0, officer.angle, 0);
      const aiming = officer.mode === 1;
      officer.avatar.pose(0, target.speed, aiming, 0, false, dt, {
        dead: officer.mode === 2,
        aiming,
      });
    }
  }
  /** Map blips: cruisers and officers on foot. */
  get blips() {
    return [
      ...this.cars.map(({ car }) => ({ x: car.position.x, z: car.position.z, car: true })),
      ...this.officers
        .filter((o) => o.mode !== 2)
        .map((o) => ({ x: o.position.x, z: o.position.z, car: false })),
    ];
  }
  private remove(officer: Officer) {
    releaseWeapon(officer.weapon);
    officer.avatar.dispose();
  }
  clear() {
    for (const { car } of this.cars.splice(0)) car.mesh.removeFromParent();
    for (const officer of this.officers.splice(0)) this.remove(officer);
  }
}
