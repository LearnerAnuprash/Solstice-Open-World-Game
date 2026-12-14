import type { City } from '../world/City.js';
import type { Position2D } from '../core/types.js';
import type { Vehicle } from '../entities/Vehicle.js';
import type { Race } from '../game/Race.js';
import { WORLD, biomeAt, BIOME_COLORS, VILLAGES } from '../world/Terrain.js';
import { RACE, ROADS } from '../core/config.js';

/** Something to mark on the map: a job, a mission target, the police, another player. */
export interface Blip extends Position2D {
  color: string;
  label?: string;
  ring?: boolean;
}

export class Minimap {
  private readonly mini: CanvasRenderingContext2D;
  private readonly terrain = document.createElement('canvas');
  private readonly full: CanvasRenderingContext2D;
  constructor(private readonly city: City) {
    this.mini = (document.getElementById('minimap') as HTMLCanvasElement).getContext('2d')!;
    this.full = (document.getElementById('city-map') as HTMLCanvasElement).getContext('2d')!;
    this.terrain.width = 190;
    this.terrain.height = 280;
    const ctx = this.terrain.getContext('2d')!;
    for (let x = 0; x < 190; x++)
      for (let z = 0; z < 280; z++) {
        const color = BIOME_COLORS[biomeAt({ x: WORLD.minX + x * 16, z: WORLD.minZ + z * 16 })];
        ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
        ctx.fillRect(x, z, 1, 1);
      }
  }
  draw(
    position: Position2D,
    heading: number,
    vehicles: Vehicle[],
    race: Race,
    fullMap: boolean,
    blips: readonly Blip[] = [],
  ) {
    this.blips = blips;
    this.render(this.mini, position, heading, vehicles, race, false);
    if (fullMap) this.render(this.full, position, heading, vehicles, race, true);
  }
  private blips: readonly Blip[] = [];
  private render(
    ctx: CanvasRenderingContext2D,
    position: Position2D,
    heading: number,
    vehicles: Vehicle[],
    race: Race,
    full: boolean,
  ) {
    const { width, height } = ctx.canvas;
    const scale = full
      ? Math.min(
          (width - 80) / (WORLD.maxX - WORLD.minX),
          (height - 70) / (WORLD.maxZ - WORLD.minZ),
        )
      : 0.91;
    ctx.fillStyle = '#152f3b';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(full ? -(WORLD.maxX + WORLD.minX) / 2 : -position.x, full ? 0 : -position.z);
    ctx.drawImage(
      this.terrain,
      WORLD.minX,
      WORLD.minZ,
      WORLD.maxX - WORLD.minX,
      WORLD.maxZ - WORLD.minZ,
    );
    for (const road of this.city.countryRoads) {
      ctx.beginPath();
      road.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      ctx.strokeStyle = '#cfbf94';
      ctx.lineWidth = full ? 10 : 12;
      ctx.stroke();
    }
    ctx.fillStyle = '#29404a';
    ctx.fillRect(-625, -625, 1250, 1250);
    ctx.fillStyle = '#56615c';
    ctx.fillRect(-642, -625, 17, 1250);
    ctx.fillStyle = '#384f53';
    ctx.fillRect(-620, -625, 43, 1250);
    for (const block of this.city.blocks) {
      ctx.fillStyle = block.park ? '#3c6356' : '#314b53';
      ctx.fillRect(block.x - 56, block.z - 56, 112, 112);
    }
    for (const building of this.city.buildings) {
      ctx.fillStyle = building.height > 60 ? '#688086' : '#536b70';
      ctx.fillRect(
        building.x - building.width / 2,
        building.z - building.depth / 2,
        building.width,
        building.depth,
      );
    }
    ctx.strokeStyle = '#779094';
    ctx.lineWidth = 1.2;
    for (const road of ROADS) {
      ctx.beginPath();
      ctx.moveTo(-620, road);
      ctx.lineTo(620, road);
      ctx.moveTo(road, -620);
      ctx.lineTo(road, 620);
      ctx.stroke();
    }
    if (race.active || full) {
      ctx.strokeStyle = race.active ? '#93e7d8' : '#93e7d850';
      ctx.lineWidth = full ? 3.3 : 2.7;
      ctx.setLineDash(race.active ? [] : [7, 6]);
      ctx.beginPath();
      const checkpoints = RACE.checkpoints;
      ctx.moveTo(checkpoints[0].x, checkpoints[0].z);
      for (let i = 1; i < checkpoints.length; i++) {
        const previous = checkpoints[i - 1],
          target = checkpoints[i];
        ctx.lineTo(previous.x, target.z);
        ctx.lineTo(target.x, target.z);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      checkpoints.forEach((p, index) => {
        const current = race.active && index === race.checkpoint;
        ctx.fillStyle = current ? '#bdff9e' : '#81bfb8';
        ctx.beginPath();
        ctx.arc(p.x, p.z, current ? 9 : 5, 0, Math.PI * 2);
        ctx.fill();
        if (full) {
          ctx.fillStyle = '#e5eeea';
          ctx.font = '15px Arial';
          ctx.fillText(String(index + 1), p.x + 11, p.z - 9);
        }
      });
    }
    if (!full)
      for (const vehicle of vehicles) {
        ctx.fillStyle = vehicle.controlled ? '#c1ee80' : '#d8c5a0';
        ctx.save();
        ctx.translate(vehicle.position.x, vehicle.position.z);
        ctx.rotate(vehicle.angle);
        ctx.fillRect(-1.8, -3, 3.6, 6);
        ctx.restore();
      }
    if (full) {
      ctx.fillStyle = '#a9c6c2';
      ctx.font = `${10 / scale}px Arial`;
      ctx.textAlign = 'center';
      ctx.fillText('BAY CITY', -100, -370);
      ctx.fillText('GOLDEN MEADOWS', 300, 1100);
      ctx.fillText('NORTHRIDGE', 1300, -1900);
      ctx.fillText('SUNDUST DESERT', 1800, 1700);
      for (const village of VILLAGES) {
        ctx.fillStyle = '#e5b9a3';
        ctx.fillText(village.name + ' · CREATURE HUNT', village.x, village.z - 190);
        ctx.strokeStyle = '#d4a6db';
        ctx.lineWidth = 1.2 / scale;
        ctx.beginPath();
        ctx.arc(village.x, village.z, 135, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(-690, 0);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = '#719da9';
      ctx.font = `${10 / scale}px Arial`;
      ctx.fillText('P A C I F I C   O C E A N', 0, 0);
      ctx.restore();
    }
    for (const landmark of this.city.landmarks) {
      ctx.save();
      ctx.translate(landmark.entrance.x, landmark.entrance.z);
      ctx.scale(1 / scale, 1 / scale);
      const style = {
        hospital: ['#ff9394', 'H'],
        bank: ['#efce83', '$'],
        school: ['#96d7fa', 'S'],
        police: ['#8fb3ff', 'P'],
      }[landmark.kind];
      ctx.fillStyle = style[0];
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#152b32';
      ctx.font = 'bold 10px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(style[1], 0, 4);
      ctx.restore();
    }
    for (const venue of this.city.venues) {
      ctx.save();
      ctx.translate(venue.door.x, venue.door.z);
      ctx.scale(1 / scale, 1 / scale);
      const [color, letter] =
        venue.kind === 'bank'
          ? ['#efce83', '$']
          : venue.kind === 'store'
            ? ['#89e9df', '◆']
            : ['#c1ee80', '⌂'];
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#152b32';
      ctx.font = 'bold 10px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(letter, 0, 4);
      ctx.restore();
    }
    for (const blip of this.blips) {
      ctx.save();
      // Off-screen blips cling to the minimap's edge so they still point the way.
      let { x, z } = blip;
      if (!full) {
        const limitX = (width / 2 - 10) / scale,
          limitZ = (height / 2 - 10) / scale;
        x = Math.max(position.x - limitX, Math.min(position.x + limitX, x));
        z = Math.max(position.z - limitZ, Math.min(position.z + limitZ, z));
      }
      ctx.translate(x, z);
      ctx.scale(1 / scale, 1 / scale);
      ctx.fillStyle = blip.color;
      ctx.strokeStyle = '#0e2029';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, blip.ring ? 8 : 5.5, 0, Math.PI * 2);
      if (blip.ring) {
        ctx.strokeStyle = blip.color;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        ctx.fill();
        ctx.stroke();
      }
      if (blip.label) {
        ctx.fillStyle = blip.ring ? blip.color : '#152b32';
        ctx.font = 'bold 9px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(blip.label, 0, blip.ring ? -12 : 3.5);
      }
      ctx.restore();
    }
    if (full) {
      for (const car of vehicles.filter((v) => v.parked && v.kind !== 'sports')) {
        ctx.fillStyle = '#f5e2bc';
        ctx.font = `${9 / scale}px Arial`;
        ctx.textAlign = 'center';
        ctx.fillText('V', car.position.x - 45, car.position.z);
      }
    }
    ctx.translate(position.x, position.z);
    ctx.rotate(-heading);
    ctx.shadowColor = '#baff82';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#c1ee80';
    ctx.strokeStyle = '#20382e';
    ctx.lineWidth = 2;
    const size = full ? 10 / scale : 9;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.68, size * 0.65);
    ctx.lineTo(0, size * 0.3);
    ctx.lineTo(-size * 0.68, size * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
