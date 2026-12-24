import type { City } from '../world/City.js';
import type { Position2D } from '../core/types.js';
import type { Vehicle } from '../entities/Vehicle.js';
import {
  WORLD,
  biomeAt,
  BIOME_COLORS,
  VILLAGES,
  terrainHeight,
  SNOW_LINE,
} from '../world/Terrain.js';
import { AIRPORT, SEA_LEVEL } from '../../shared/airport.js';
import { ROADS } from '../core/config.js';
import { drawPictogram, type PictogramName } from './Pictograms.js';
import { element } from './dom.js';
import { titleCase } from '../core/format.js';

/** Something to mark on the map: a mission target, the police, another player. */
export interface Blip extends Position2D {
  color: string;
  /** A short glyph drawn inside the icon. */
  label?: string;
  /** A ring around a place rather than a filled dot (mission targets). */
  ring?: boolean;
  /** Shown when the pointer rests on the icon in the big map. */
  title?: string;
  detail?: string;
  /** Kept on the minimap's edge when off-screen, pointing the way. */
  edge?: boolean;
  /** Small dots (police, gangs) rather than full icons. */
  dot?: boolean;
  /** An area this many meters across from its middle, shaded, instead of an icon. */
  radius?: number;
  /** Drawn as an arrow facing this way (other players). */
  heading?: number;
  /** A drawn icon instead of the glyph. */
  icon?: PictogramName;
}

interface Icon {
  x: number;
  y: number;
  r: number;
  title: string;
  detail: string;
}

/** What each kind of icon means, for the legend and the tooltips. */
export const LEGEND: readonly {
  color: string;
  label: string;
  icon?: PictogramName;
  title: string;
  detail: string;
}[] = [
  {
    color: '#c1ee80',
    label: '▲',
    icon: 'you',
    title: 'You',
    detail: 'Where you are, facing your way.',
  },
  {
    color: '#e07dff',
    label: '⚑',
    icon: 'marker',
    title: 'Your marker',
    detail: 'Right click marks the middle of the map; a line leads there.',
  },
  {
    color: '#ff9f43',
    label: '★',
    icon: 'crew',
    title: 'Crew mission',
    detail: 'A mission for your crew. Meet there and press E.',
  },
  {
    color: '#9ff0c0',
    label: 'P',
    icon: 'player',
    title: 'Crew mate',
    detail: 'A player in your crew.',
  },
  {
    color: '#c1ee80',
    label: 'P',
    icon: 'player',
    title: 'Player',
    detail: 'Another player in this world.',
  },
  {
    color: '#ff9394',
    label: 'H',
    icon: 'hospital',
    title: 'Hospital',
    detail: 'Heal at the entrance.',
  },
  {
    color: '#efce83',
    label: '$',
    icon: 'bank',
    title: 'Bank',
    detail: 'Solstice Bank and its vault.',
  },
  {
    color: '#8fb3ff',
    label: 'P',
    icon: 'police',
    title: 'Police',
    detail: 'Where the busted end up.',
  },
  { color: '#96d7fa', label: 'S', icon: 'school', title: 'School', detail: 'A quiet landmark.' },
  { color: '#89e9df', label: '◆', icon: 'store', title: 'Store', detail: 'Shop, or hold it up.' },
  {
    color: '#ffb36b',
    label: '◔',
    icon: 'pizza',
    title: 'Pizzeria',
    detail: 'A hot slice puts you back on your feet.',
  },
  {
    color: '#ff9a5c',
    label: '⌖',
    icon: 'gunshop',
    title: 'Gun shop',
    detail: 'Weapons and ammunition.',
  },
  {
    color: '#ffb3d9',
    label: '♦',
    icon: 'clothes',
    title: 'Clothes shop',
    detail: 'Try on outfits and buy them.',
  },
  {
    color: '#7ff0cf',
    label: '⚗',
    icon: 'lab',
    title: 'Krosto Labs',
    detail: 'Dr. Krosto, his chemicals and his pizza.',
  },
  {
    color: '#a9d4ff',
    label: '',
    icon: 'airport',
    title: 'Airport',
    detail: 'Runway, helipads and hangars.',
  },
  {
    color: '#c1ee80',
    label: '⌂',
    icon: 'safehouse',
    title: 'Safehouse',
    detail: 'Rest, heal and buy armor.',
  },
  {
    color: '#e5b9a3',
    label: '⚔',
    icon: 'village',
    title: 'Creature village',
    detail: 'Hunt creatures for XP.',
  },
  {
    color: '#e9eef2',
    label: '',
    icon: 'peak',
    title: 'Mountains',
    detail: 'Peaks, passes and a lookout.',
  },
  { color: '#5a8cff', label: '', title: 'Police', detail: 'Cruisers and officers.' },
];

const LANDMARKS = {
  hospital: {
    color: '#ff9394',
    label: 'H',
    icon: 'hospital',
    detail: 'Stand at the entrance to heal. You wake up here when wasted.',
  },
  bank: {
    color: '#efce83',
    label: '$',
    icon: 'bank',
    detail: 'The vault waits inside. Crews can rob it in The Getaway.',
  },
  school: { color: '#96d7fa', label: 'S', icon: 'school', detail: 'A quiet landmark.' },
  police: {
    color: '#8fb3ff',
    label: 'P',
    icon: 'police',
    detail: 'Where the busted are booked and released.',
  },
} as const;

const AREAS = [
  { name: 'BAY CITY', x: -100, z: -380 },
  { name: 'GOLDEN MEADOWS', x: 300, z: 1100 },
  { name: 'NORTHRIDGE', x: 1300, z: -1900 },
  { name: 'SUNDUST DESERT', x: 1800, z: 1700 },
  { name: 'KESTREL PEAKS', x: 1400, z: -3000 },
  { name: 'IRONSPINE RANGE', x: 3300, z: -400 },
  { name: 'RED MESA', x: 2500, z: 2700 },
  { name: 'SOUTHERN DOWNS', x: 300, z: 2700 },
];
const SEA_COLOR = 0x235062;
/** Meters of world to a pixel of the painted terrain. */
const TERRAIN_CELL = 16;

const FONT = "'Jost Variable', Jost, sans-serif";
const MINI_ZOOM = 0.55;
const MAX_ZOOM = 4;

/**
 * The corner minimap turns with the player, so the road ahead is always up. The big map
 * (Tab) is north-up: scroll to zoom, drag to pan, rest on an icon to read what it is, and
 * right-click to set (or clear) a marker that the route line leads to.
 */
export class Minimap {
  /** The player's own marker; the route line leads there. */
  waypoint: Position2D | null = null;
  onWaypoint: ((point: Position2D | null) => void) | null = null;
  private readonly miniCanvas: HTMLCanvasElement;
  private readonly fullCanvas: HTMLCanvasElement;
  private readonly terrain = document.createElement('canvas');
  private readonly tooltip: HTMLElement;
  private readonly staticIcons: Blip[] = [];
  /** The player's own house in Solstice Heights, once bought. */
  private home: Blip | null = null;
  private blips: readonly Blip[] = [];
  private route: readonly Position2D[] | null = null;
  private routeColor = '#e07dff';
  /** A race's roads, each in its own colour, under the route line. */
  private course: readonly { line: readonly Position2D[]; color: string }[] = [];
  private icons: Icon[] = [];
  /** Big map view: the world point at its center and pixels per meter. */
  private view = { x: 0, z: 0, zoom: 0.3 };
  private last: {
    position: Position2D;
    heading: number;
    vehicles: Vehicle[];
  } | null = null;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  /** The big map keeps the player in the middle until it is moved by hand. */
  private follow = true;
  /**
   * Each canvas's size on screen, kept up to date by a ResizeObserver: reading it from the
   * element while drawing would make the browser lay out the page again, every frame.
   */
  private readonly sizes = new WeakMap<Element, { width: number; height: number }>();
  constructor(private readonly city: City) {
    this.miniCanvas = element<HTMLCanvasElement>('minimap');
    this.fullCanvas = element<HTMLCanvasElement>('city-map');
    this.tooltip = document.getElementById('map-tooltip') ?? document.createElement('div');
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        this.sizes.set(entry.target, { width, height });
      }
      // The big map draws as soon as it is shown, rather than at the next tick.
      this.redraw();
    });
    observer.observe(this.miniCanvas);
    observer.observe(this.fullCanvas);
    this.paintTerrain();
    for (const landmark of city.landmarks) {
      const style = LANDMARKS[landmark.kind];
      this.staticIcons.push({
        x: landmark.entrance.x,
        z: landmark.entrance.z,
        color: style.color,
        label: style.label,
        icon: style.icon,
        title: titleCase(landmark.name),
        detail: style.detail,
      });
    }
    const VENUE_ICONS = {
      bank: { color: '#efce83', label: '$', icon: 'bank', detail: 'Bank · the vault is inside.' },
      store: {
        color: '#89e9df',
        label: '◆',
        icon: 'store',
        detail: 'Store · buy supplies, or hold it up.',
      },
      pizzeria: {
        color: '#ffb36b',
        label: '◔',
        icon: 'pizza',
        detail: 'Slice of the Bay · a slice heals you, or hold up the till.',
      },
      gunshop: {
        color: '#ff9a5c',
        label: '⌖',
        icon: 'gunshop',
        detail: 'Gun shop · weapons and ammunition.',
      },
      clothes: {
        color: '#ffb3d9',
        label: '♦',
        icon: 'clothes',
        detail: 'Clothes shop · try outfits on and buy them.',
      },
      lab: {
        color: '#7ff0cf',
        label: '⚗',
        icon: 'lab',
        detail: 'Krosto Labs · say hello to Dr. Krosto.',
      },
      safehouse: {
        color: '#c1ee80',
        label: '⌂',
        icon: 'safehouse',
        detail: 'Safehouse · rest, heal and buy armor.',
      },
    } as const;
    for (const venue of city.venues) {
      const icon = VENUE_ICONS[venue.kind as keyof typeof VENUE_ICONS] ?? VENUE_ICONS.safehouse;
      this.staticIcons.push({
        x: venue.door.x,
        z: venue.door.z,
        color: icon.color,
        label: icon.label,
        icon: icon.icon,
        title: titleCase(venue.name),
        detail: icon.detail,
      });
    }
    for (const village of VILLAGES)
      this.staticIcons.push({
        x: village.x,
        z: village.z,
        color: '#e5b9a3',
        label: '⚔',
        icon: 'village',
        title: village.name,
        detail: 'Creature village · defeat creatures for XP.',
      });
    for (const site of city.wildSites)
      this.staticIcons.push({
        x: site.x,
        z: site.z,
        color: '#d6b48a',
        icon: site.kind,
        title: site.name,
        detail:
          site.kind === 'cabin'
            ? 'A log cabin far out in the downs · rest in its bed.'
            : 'A fire lookout above the forest · climb its stairs for the view.',
      });
    this.staticIcons.push({
      x: (AIRPORT.terminal.minX + AIRPORT.terminal.maxX) / 2,
      z: 30,
      color: '#a9d4ff',
      icon: 'airport',
      title: 'Bay City International',
      detail: 'Runway, helipads and hangars, out in the bay.',
    });
    this.staticIcons.push({
      x: 2420,
      z: -3260,
      color: '#e9eef2',
      icon: 'peak',
      title: 'Kestrel Lookout',
      detail: 'The top of Kestrel Pass, with a radio mast and a view.',
    });
    this.wireBigMap();
  }
  /** The big map opens centered on the player, zoomed to show the neighborhood. */
  open(position: Position2D) {
    this.view = { x: position.x, z: position.z, zoom: this.view.zoom || 0.55 };
    this.follow = true;
    this.clampView();
  }
  /** Mouse movement while the map is held open (the pointer stays locked to the game). */
  pan(dx: number, dy: number) {
    this.follow = false;
    this.view.x += dx / this.view.zoom;
    this.view.z += dy / this.view.zoom;
    this.clampView();
    this.redraw();
  }
  /** The wheel while the map is held open: zoom about the middle. */
  zoomWheel(delta: number) {
    this.zoomBy(Math.exp(-delta * 0.0015));
  }
  /** Right click while the map is held open: mark the middle, or clear a marker there. */
  markCenter() {
    const marker = this.waypoint;
    if (
      marker &&
      Math.hypot(marker.x - this.view.x, marker.z - this.view.z) * this.view.zoom < 18
    ) {
      this.setWaypoint(null);
      return;
    }
    this.setWaypoint({ x: this.view.x, z: this.view.z });
  }
  setRoute(route: readonly Position2D[] | null, color = '#e07dff') {
    this.route = route;
    this.routeColor = color;
  }
  setCourse(course: Minimap['course']) {
    this.course = course;
  }
  /** Show the player's house (or none). */
  setHome(point: Position2D | null, title = 'Your house') {
    this.home = point
      ? {
          x: point.x,
          z: point.z,
          color: '#ffd98a',
          label: '⌂',
          icon: 'safehouse',
          title,
          detail: 'Your house · the door opens for you; rest in the bed upstairs.',
        }
      : null;
  }
  setWaypoint(point: Position2D | null) {
    this.waypoint = point ? { x: point.x, z: point.z } : null;
    this.onWaypoint?.(this.waypoint);
    this.redraw();
  }
  draw(
    position: Position2D,
    heading: number,
    vehicles: Vehicle[],
    fullMap: boolean,
    blips: readonly Blip[] = [],
  ) {
    this.blips = blips;
    this.last = { position, heading, vehicles };
    this.renderMini(position, heading, vehicles);
    if (fullMap) this.renderFull(position, heading, vehicles);
  }
  private redraw() {
    const last = this.last;
    if (last && this.sizeOf(this.fullCanvas))
      this.renderFull(last.position, last.heading, last.vehicles);
  }
  /** A canvas's size on screen; null while it is hidden. */
  private sizeOf(canvas: HTMLCanvasElement) {
    const size = this.sizes.get(canvas);
    return size && size.width > 0 && size.height > 0 ? size : null;
  }
  /** Match the canvas to its on-screen size for crisp lines; null while hidden. */
  private fit(canvas: HTMLCanvasElement) {
    const size = this.sizeOf(canvas);
    if (!size) return null;
    const { width, height } = size;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { ctx, width, height };
  }
  // ----- the corner minimap -----------------------------------------------------------

  private renderMini(position: Position2D, heading: number, vehicles: Vehicle[]) {
    const fitted = this.fit(this.miniCanvas);
    if (!fitted) return;
    const { ctx, width, height } = fitted;
    const speed = vehicles.find((v) => v.controlled)?.speed ?? 0;
    const zoom = MINI_ZOOM * (1 - Math.min(0.4, Math.abs(speed) / 90));
    const cx = width / 2,
      cy = height * 0.62;
    // Turn the world so the player's heading points up the screen.
    const cos = Math.cos(heading),
      sin = Math.sin(heading);
    const toScreen = (x: number, z: number) => {
      const dx = (x - position.x) * zoom,
        dz = (z - position.z) * zoom;
      return { x: cx + dx * cos - dz * sin, y: cy + dx * sin + dz * cos };
    };
    ctx.fillStyle = '#152f3b';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(heading);
    ctx.scale(zoom, zoom);
    ctx.translate(-position.x, -position.z);
    this.drawWorld(ctx, zoom);
    this.drawRoute(ctx, zoom);
    for (const vehicle of vehicles) {
      if (Math.abs(vehicle.position.x - position.x) > 400) continue;
      if (Math.abs(vehicle.position.z - position.z) > 400) continue;
      ctx.fillStyle = vehicle.controlled ? '#c1ee80' : vehicle.netId ? '#f0e6ff' : '#d8c5a0';
      ctx.save();
      ctx.translate(vehicle.position.x, vehicle.position.z);
      ctx.rotate(-vehicle.angle);
      ctx.fillRect(-1.8, -3, 3.6, 6);
      ctx.restore();
    }
    ctx.restore();
    // Icons stay upright and the same size whatever the zoom or turn.
    const inset = 11;
    const pin = (blip: Blip, r: number) => {
      let { x, y } = toScreen(blip.x, blip.z);
      if (blip.radius) return this.area(ctx, x, y, blip.radius * zoom, blip.color);
      const outside = x < inset || y < inset || x > width - inset || y > height - inset;
      if (outside) {
        if (!blip.edge) {
          if (x < -r || y < -r || x > width + r || y > height + r) return;
        } else {
          // Slide toward the player until it is on the edge.
          const dx = x - cx,
            dy = y - cy;
          const t = Math.min(
            dx ? Math.abs((dx > 0 ? width - inset - cx : inset - cx) / dx) : Infinity,
            dy ? Math.abs((dy > 0 ? height - inset - cy : inset - cy) / dy) : Infinity,
          );
          x = cx + dx * t;
          y = cy + dy * t;
        }
      }
      this.icon(ctx, x, y, blip, r, heading);
    };
    for (const blip of this.staticIcons) pin(blip, 7);
    if (this.home) pin(this.home, 7);
    for (const blip of this.blips) pin(blip, blip.ring ? 8 : 7);
    if (this.waypoint) pin(this.waypointBlip(), 8);
    // North, on the edge.
    const north = { x: cx + sin * 1000, y: cy - cos * 1000 };
    const t = Math.min(
      Math.abs((north.x > cx ? width - 12 - cx : 12 - cx) / (north.x - cx || 1e-6)),
      Math.abs((north.y > cy ? height - 12 - cy : 12 - cy) / (north.y - cy || 1e-6)),
    );
    const nx = cx + (north.x - cx) * t,
      ny = cy + (north.y - cy) * t;
    ctx.fillStyle = '#0e2029';
    ctx.beginPath();
    ctx.arc(nx, ny, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff8b7a';
    ctx.font = `600 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
    this.arrow(ctx, cx, cy, 0, 9);
  }
  // ----- the big map ------------------------------------------------------------------

  private renderFull(position: Position2D, heading: number, vehicles: Vehicle[]) {
    const fitted = this.fit(this.fullCanvas);
    if (!fitted) return;
    const { ctx, width, height } = fitted;
    if (this.follow) {
      this.view.x = position.x;
      this.view.z = position.z;
    }
    const { zoom } = this.view;
    const toScreen = (x: number, z: number) => ({
      x: width / 2 + (x - this.view.x) * zoom,
      y: height / 2 + (z - this.view.z) * zoom,
    });
    ctx.fillStyle = '#112b35';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.view.x, -this.view.z);
    this.drawWorld(ctx, zoom);
    this.drawRoute(ctx, zoom);
    if (zoom > 1.2)
      for (const vehicle of vehicles) {
        ctx.fillStyle = vehicle.controlled ? '#c1ee80' : vehicle.netId ? '#f0e6ff' : '#d8c5a0';
        ctx.save();
        ctx.translate(vehicle.position.x, vehicle.position.z);
        ctx.rotate(-vehicle.angle);
        ctx.fillRect(-1.8, -3, 3.6, 6);
        ctx.restore();
      }
    ctx.restore();
    // Area names.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = '#a9c6c2';
    for (const area of AREAS) {
      const p = toScreen(area.x, area.z);
      ctx.fillText(area.name, p.x, p.y);
    }
    const ocean = toScreen(-1640, 0);
    ctx.save();
    ctx.translate(ocean.x, ocean.y);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#719da9';
    ctx.fillText('P A C I F I C   O C E A N', 0, 0);
    ctx.restore();
    this.icons = [];
    const r = zoom < 0.2 ? 10 : 13;
    const draw = (blip: Blip, size: number) => {
      const p = toScreen(blip.x, blip.z);
      if (blip.radius) return this.area(ctx, p.x, p.y, blip.radius * zoom, blip.color);
      if (p.x < -20 || p.y < -20 || p.x > width + 20 || p.y > height + 20) return;
      this.icon(ctx, p.x, p.y, blip, size, 0);
      if (blip.title)
        this.icons.push({
          x: p.x,
          y: p.y,
          r: blip.dot ? 6 : size,
          title: blip.title,
          detail: blip.detail ?? '',
        });
    };
    for (const blip of this.staticIcons) draw(blip, r);
    if (this.home) draw(this.home, r);
    for (const blip of this.blips) draw(blip, blip.ring ? r + 2 : r);
    if (this.waypoint) draw(this.waypointBlip(), r + 2);
    const me = toScreen(position.x, position.z);
    this.arrow(ctx, me.x, me.y, -heading, 13);
    this.icons.push({ x: me.x, y: me.y, r: 13, title: 'You', detail: 'Where you are now.' });
  }
  private waypointBlip(): Blip {
    return {
      ...this.waypoint!,
      color: '#e07dff',
      label: '⚑',
      edge: true,
      title: 'Your marker',
      detail: 'Follow the purple line. Right-click it again to remove it.',
    };
  }
  /** Terrain, roads, blocks and buildings, in world coordinates. */
  private drawWorld(ctx: CanvasRenderingContext2D, zoom: number) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      this.terrain,
      WORLD.minX,
      WORLD.minZ,
      WORLD.maxX - WORLD.minX,
      WORLD.maxZ - WORLD.minZ,
    );
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const { countryRoads, raceTracks } = this.city;
    for (const road of [...raceTracks, ...countryRoads]) {
      ctx.beginPath();
      road.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      ctx.strokeStyle = raceTracks.includes(road) ? '#a3845c' : '#cfbf94';
      ctx.lineWidth = Math.max(8, 4 / zoom);
      ctx.stroke();
    }
    const { runway, taxiway, apron, links } = AIRPORT;
    ctx.fillStyle = '#7d8a8a';
    ctx.fillRect(apron.minX, apron.minZ, apron.maxX - apron.minX, apron.maxZ - apron.minZ);
    for (const { x, width, fromZ, toZ } of [taxiway, runway]) {
      ctx.fillStyle = width > 30 ? '#39474c' : '#66737a';
      ctx.fillRect(x - width / 2, fromZ, width, toZ - fromZ);
    }
    ctx.fillStyle = '#66737a';
    for (const z of links) ctx.fillRect(runway.x + 20, z - 9, taxiway.x - runway.x - 20, 18);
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
    ctx.lineWidth = Math.max(1.2, 2 / zoom);
    ctx.beginPath();
    for (const road of ROADS) {
      ctx.moveTo(-620, road);
      ctx.lineTo(620, road);
      ctx.moveTo(road, -620);
      ctx.lineTo(road, 620);
    }
    ctx.stroke();
    for (const village of VILLAGES) {
      ctx.strokeStyle = '#d4a6db';
      ctx.lineWidth = 1.5 / zoom;
      ctx.beginPath();
      ctx.arc(village.x, village.z, 135, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  /** The way to the marker (or the mission), as a bright line over the roads. */
  private area(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  }
  private drawRoute(ctx: CanvasRenderingContext2D, zoom: number) {
    ctx.lineWidth = 3 / zoom;
    for (const { line, color } of this.course) {
      ctx.beginPath();
      line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    const route = this.route;
    if (!route || route.length < 2) return;
    ctx.beginPath();
    route.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
    ctx.strokeStyle = '#0b1a20';
    ctx.lineWidth = 7 / zoom;
    ctx.stroke();
    ctx.strokeStyle = this.routeColor;
    ctx.lineWidth = 4 / zoom;
    ctx.stroke();
  }
  /** A round icon with a glyph; dots for police and gangs; arrows for players. */
  private icon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    blip: Blip,
    r: number,
    mapTurn: number,
  ) {
    if (blip.dot) {
      ctx.fillStyle = blip.color;
      ctx.strokeStyle = '#0e2029';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(3.5, r * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return;
    }
    if (blip.heading !== undefined) {
      this.arrow(ctx, x, y, mapTurn - blip.heading, r * 0.85, blip.color);
      if (blip.label) {
        ctx.fillStyle = '#e8f3ef';
        ctx.font = `bold ${Math.round(r * 0.85)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(blip.label, x, y - r);
      }
      return;
    }
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (blip.ring) {
      ctx.fillStyle = '#0e2029b0';
      ctx.fill();
      ctx.strokeStyle = blip.color;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      ctx.fillStyle = blip.color;
      ctx.fill();
      ctx.strokeStyle = '#0e2029';
      ctx.stroke();
    }
    if (blip.icon)
      drawPictogram(ctx, blip.icon, x, y, r * 1.25, blip.ring ? blip.color : '#13262d');
    else if (blip.label) {
      ctx.fillStyle = blip.ring ? blip.color : '#13262d';
      ctx.font = `bold ${Math.round(r * 1.05)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(blip.label, x, y + 1);
    }
  }
  /**
   * The land under the map: biome colors, shaded by the slopes as if lit from the
   * north-west, with snow on the high peaks.
   */
  private paintTerrain() {
    const cols = Math.ceil((WORLD.maxX - WORLD.minX) / TERRAIN_CELL),
      rows = Math.ceil((WORLD.maxZ - WORLD.minZ) / TERRAIN_CELL);
    this.terrain.width = cols;
    this.terrain.height = rows;
    const ctx = this.terrain.getContext('2d')!;
    const image = ctx.createImageData(cols, rows);
    // Heights on a coarser grid, interpolated: the shading needs slopes, not every meter.
    const step = 2,
      gw = Math.ceil(cols / step) + 2,
      gh = Math.ceil(rows / step) + 2;
    const heights = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++)
        heights[j * gw + i] = terrainHeight(
          WORLD.minX + i * step * TERRAIN_CELL,
          WORLD.minZ + j * step * TERRAIN_CELL,
        );
    const height = (px: number, pz: number) => {
      const gx = Math.min(gw - 2, px / step),
        gz = Math.min(gh - 2, pz / step);
      const i = Math.floor(gx),
        j = Math.floor(gz),
        u = gx - i,
        v = gz - j;
      const a = heights[j * gw + i],
        b = heights[j * gw + i + 1],
        c = heights[(j + 1) * gw + i],
        d = heights[(j + 1) * gw + i + 1];
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    };
    for (let pz = 0; pz < rows; pz++)
      for (let px = 0; px < cols; px++) {
        const x = WORLD.minX + (px + 0.5) * TERRAIN_CELL,
          z = WORLD.minZ + (pz + 0.5) * TERRAIN_CELL;
        const y = height(px, pz);
        const color = y < SEA_LEVEL ? SEA_COLOR : BIOME_COLORS[biomeAt({ x, z })];
        const slope =
          (height(px + 1, pz + 1) - height(Math.max(0, px - 1), Math.max(0, pz - 1))) /
          (TERRAIN_CELL * 2.8);
        const light = Math.max(0.55, Math.min(1.3, 1 - slope * 1.6));
        const snow = Math.max(0, Math.min(1, (y - SNOW_LINE) / 60));
        const k = (pz * cols + px) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const base = (color >> (16 - ch * 8)) & 255;
          const lit = base * light;
          image.data[k + ch] = Math.min(255, lit + (236 - lit) * snow);
        }
        image.data[k + 3] = 255;
      }
    ctx.putImageData(image, 0, 0);
  }
  private arrow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rotation: number,
    size: number,
    color = '#c1ee80',
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#20382e';
    ctx.lineWidth = 2;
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
  // ----- big map controls -------------------------------------------------------------

  private fitZoom() {
    const { width, height } = this.sizeOf(this.fullCanvas) ?? { width: 800, height: 600 };
    return Math.min(width / (WORLD.maxX - WORLD.minX), height / (WORLD.maxZ - WORLD.minZ));
  }
  private clampView() {
    const min = this.fitZoom() * 0.9;
    this.view.zoom = Math.min(MAX_ZOOM, Math.max(min, this.view.zoom));
    this.view.x = Math.min(WORLD.maxX, Math.max(WORLD.minX, this.view.x));
    this.view.z = Math.min(WORLD.maxZ, Math.max(WORLD.minZ, this.view.z));
  }
  /** Screen point in the big map to world coordinates. */
  private toWorld(event: MouseEvent) {
    const rect = this.fullCanvas.getBoundingClientRect();
    return {
      x: this.view.x + (event.clientX - rect.left - rect.width / 2) / this.view.zoom,
      z: this.view.z + (event.clientY - rect.top - rect.height / 2) / this.view.zoom,
    };
  }
  zoomBy(factor: number) {
    this.view.zoom *= factor;
    this.clampView();
    this.redraw();
  }
  centerOn(position: Position2D) {
    this.view.x = position.x;
    this.view.z = position.z;
    this.clampView();
    this.redraw();
  }
  private wireBigMap() {
    const canvas = this.fullCanvas;
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const before = this.toWorld(event);
        this.view.zoom *= Math.exp(-event.deltaY * 0.0015);
        this.clampView();
        // Keep the point under the pointer still while zooming.
        const after = this.toWorld(event);
        this.view.x += before.x - after.x;
        this.view.z += before.z - after.z;
        this.clampView();
        this.redraw();
      },
      { passive: false },
    );
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.drag = { x: event.clientX, y: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (this.drag) {
        const dx = event.clientX - this.drag.x,
          dy = event.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.drag.moved = true;
        this.follow = false;
        this.drag.x = event.clientX;
        this.drag.y = event.clientY;
        this.view.x -= dx / this.view.zoom;
        this.view.z -= dy / this.view.zoom;
        this.clampView();
        this.redraw();
        this.hideTooltip();
        return;
      }
      this.hover(event);
    });
    const end = (event: PointerEvent) => {
      if (!this.drag) return;
      this.drag = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', () => this.hideTooltip());
    canvas.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left,
        y = event.clientY - rect.top;
      const marker = this.waypoint;
      if (marker) {
        const mx = rect.width / 2 + (marker.x - this.view.x) * this.view.zoom,
          my = rect.height / 2 + (marker.z - this.view.z) * this.view.zoom;
        if (Math.hypot(mx - x, my - y) < 18) {
          this.setWaypoint(null);
          return;
        }
      }
      const point = this.toWorld(event);
      if (
        point.x < WORLD.minX ||
        point.x > WORLD.maxX ||
        point.z < WORLD.minZ ||
        point.z > WORLD.maxZ
      )
        return;
      this.setWaypoint(point);
    });
  }
  private hover(event: MouseEvent) {
    const rect = this.fullCanvas.getBoundingClientRect();
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    let found: Icon | null = null;
    for (let i = this.icons.length - 1; i >= 0; i--) {
      const icon = this.icons[i];
      if (Math.hypot(icon.x - x, icon.y - y) <= icon.r + 3) {
        found = icon;
        break;
      }
    }
    if (!found) return this.hideTooltip();
    this.tooltip.replaceChildren();
    const title = document.createElement('b');
    title.textContent = found.title;
    this.tooltip.append(title);
    if (found.detail) {
      const detail = document.createElement('span');
      detail.textContent = found.detail;
      this.tooltip.append(detail);
    }
    const parent = this.tooltip.offsetParent?.getBoundingClientRect() ?? rect;
    this.tooltip.style.left = `${event.clientX - parent.left + 16}px`;
    this.tooltip.style.top = `${event.clientY - parent.top + 12}px`;
    this.tooltip.classList.remove('hidden');
  }
  private hideTooltip() {
    this.tooltip.classList.add('hidden');
  }
}
