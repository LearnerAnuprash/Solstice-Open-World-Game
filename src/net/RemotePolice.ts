import * as THREE from 'three';
import { fromCamera, plainer } from '../rendering/Simpler.js';
import { Vehicle } from '../entities/Vehicle.js';
import { Avatar } from '../entities/Avatar.js';
import { UNIFORMS } from '../../shared/outfits.js';
import { weaponModel, releaseWeapon } from '../entities/WeaponModel.js';
import { WEAPONS } from '../game/Weapons.js';
import { crowdAppearance } from '../core/Appearance.js';
import { angleDelta, damp } from '../core/math.js';
import type { ReferenceAssets } from '../assets/ReferenceAssets.js';
import { OFFICER_KITS, POLICE_KINDS, policeFlies } from '../../shared/police.js';
import { COP_CAR, COP_OFFICER, type CopSnapshot } from '../../shared/protocol.js';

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
  /** Their place in OFFICER_KITS. */
  kit: number;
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
    const cars = snapshot.cars.length / COP_CAR;
    while (this.cars.length > cars) this.cars.pop()!.car.mesh.removeFromParent();
    for (let i = 0; i < cars; i++) {
      const [x, y, z, angle, speed, k] = snapshot.cars.slice(i * COP_CAR, (i + 1) * COP_CAR);
      const kind = POLICE_KINDS[k];
      const target = { x, y, z, angle, speed };
      let cruiser: Cruiser | undefined = this.cars[i];
      if (cruiser && cruiser.car.kind !== kind) {
        cruiser.car.mesh.removeFromParent();
        cruiser = undefined;
      }
      if (!cruiser) {
        const car = new Vehicle(this.scene, this.nextId++, 0xffffff, { x, z }, angle, kind);
        car.position.y = y;
        car.siren = !policeFlies(kind);
        car.remote = true;
        if (car.air) {
          car.air.grounded = false;
          car.air.power = 1;
        }
        this.assets?.dressVehicle(car);
        cruiser = { car, target };
        this.cars[i] = cruiser;
      }
      cruiser.target = target;
    }
    let gun = 0;
    for (const { car } of this.cars) {
      if (!car.armor) continue;
      const [yaw = 0, pitch = 0] = snapshot.guns?.slice(gun * 2, gun * 2 + 2) ?? [];
      car.armor.aim(yaw, pitch);
      gun++;
    }
    const officers = snapshot.officers.length / COP_OFFICER;
    while (this.officers.length > officers) this.remove(this.officers.pop()!);
    for (let i = 0; i < officers; i++) {
      const [x, y, z, angle, speed, mode, kit] = snapshot.officers.slice(
        i * COP_OFFICER,
        (i + 1) * COP_OFFICER,
      );
      const target = { x, y, z, angle, speed };
      let officer: Officer | undefined = this.officers[i];
      if (officer && officer.kit !== kit) {
        this.remove(officer);
        officer = undefined;
      }
      if (!officer && this.assets) {
        const avatar = new Avatar(
          this.assets,
          crowdAppearance(9000 + i * 7),
          UNIFORMS[OFFICER_KITS[kit].uniform],
        );
        const weapon = new THREE.Group();
        weapon.add(weaponModel(WEAPONS[OFFICER_KITS[kit].carries], this.assets));
        avatar.mountWeapon(weapon);
        this.scene.add(avatar.root);
        officer = {
          avatar,
          weapon,
          position: new THREE.Vector3(x, y, z),
          angle,
          target,
          mode,
          kit,
        };
        this.officers[i] = officer;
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
      if (car.air) {
        // Up there it leans the way it is going and turning.
        const moved = car.position.y - car.previousPosition.y;
        const turning = angleDelta(car.angle, target.angle);
        const jet = car.kind === 'policejet';
        car.parked = false;
        car.air.pitch = damp(
          car.air.pitch,
          jet ? Math.atan2(moved / Math.max(dt, 1e-3), Math.max(20, car.speed)) : -0.16,
          3,
          dt,
        );
        car.air.roll = damp(car.air.roll, Math.max(-1.2, Math.min(1.2, turning * 3)), 3, dt);
        car.air.pose();
        car.animate(dt);
        continue;
      }
      if (car.bike) car.parked = Math.abs(target.speed) < 0.3;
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
      officer.avatar.setPlain(plainer(fromCamera(officer.position), officer.avatar.isPlain));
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
