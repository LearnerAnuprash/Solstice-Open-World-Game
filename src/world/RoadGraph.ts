import { ROADS } from '../core/config.js';
import type { Position2D } from '../core/types.js';

interface Edge {
  a: number;
  b: number;
  length: number;
}

/** Meters between kept points on a country road; finer detail does not change a route. */
const STEP = 25;
/** Road ends closer than this to another road join it. */
const JOIN = 40;

/**
 * Every drivable road as a graph: the city grid's intersections and the country roads.
 * `route` finds the shortest way by road between two places (A*), for the map's route line.
 */
export class RoadGraph {
  readonly nodes: Position2D[] = [];
  readonly edges: Edge[] = [];
  private readonly links: { to: number; edge: number }[][] = [];
  constructor(countryRoads: readonly (readonly Position2D[])[]) {
    // The city grid: every street runs the full width of town.
    const grid = new Map<string, number>();
    for (const x of ROADS) for (const z of ROADS) grid.set(`${x},${z}`, this.node(x, z));
    for (let i = 0; i < ROADS.length; i++)
      for (let j = 0; j + 1 < ROADS.length; j++) {
        this.edge(grid.get(`${ROADS[i]},${ROADS[j]}`)!, grid.get(`${ROADS[i]},${ROADS[j + 1]}`)!);
        this.edge(grid.get(`${ROADS[j]},${ROADS[i]}`)!, grid.get(`${ROADS[j + 1]},${ROADS[i]}`)!);
      }
    // Country roads, thinned to a point every STEP meters.
    const ends: number[] = [];
    const roadOf: number[] = [];
    countryRoads.forEach((road, r) => {
      let previous = -1;
      let since = Infinity;
      road.forEach((point, i) => {
        const last = i === road.length - 1;
        if (i > 0) since += Math.hypot(point.x - road[i - 1].x, point.z - road[i - 1].z);
        if (i > 0 && since < STEP && !last) return;
        since = 0;
        const node = this.node(point.x, point.z);
        roadOf[node] ??= r;
        if (previous >= 0 && previous !== node) this.edge(previous, node);
        if (i === 0 || last) ends.push(node);
        previous = node;
      });
    });
    // Ends that stop short of a junction meet the closest point of another road.
    for (const end of ends) {
      if (this.links[end].length > 1) continue;
      let best = -1,
        bestDistance = JOIN;
      this.nodes.forEach((node, i) => {
        if (i === end || this.links[end].some((l) => l.to === i)) return;
        if (roadOf[i] !== undefined && roadOf[i] === roadOf[end]) return;
        const d = Math.hypot(node.x - this.nodes[end].x, node.z - this.nodes[end].z);
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
      });
      if (best >= 0) this.edge(end, best);
    }
  }
  /** Reuse a node within a few meters, so roads that meet share one. */
  private node(x: number, z: number) {
    const existing = this.nodes.findIndex((n) => Math.hypot(n.x - x, n.z - z) < 6);
    if (existing >= 0) return existing;
    this.nodes.push({ x, z });
    this.links.push([]);
    return this.nodes.length - 1;
  }
  private edge(a: number, b: number) {
    const length = Math.hypot(this.nodes[a].x - this.nodes[b].x, this.nodes[a].z - this.nodes[b].z);
    const index = this.edges.push({ a, b, length }) - 1;
    this.links[a].push({ to: b, edge: index });
    this.links[b].push({ to: a, edge: index });
  }
  /** The closest point on any road. */
  snap(p: Position2D) {
    let best = { edge: 0, t: 0, x: this.nodes[0].x, z: this.nodes[0].z, distance: Infinity };
    this.edges.forEach((edge, index) => {
      const a = this.nodes[edge.a],
        b = this.nodes[edge.b];
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const t = edge.length
        ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / edge.length ** 2))
        : 0;
      const x = a.x + dx * t,
        z = a.z + dz * t;
      const distance = Math.hypot(p.x - x, p.z - z);
      if (distance < best.distance) best = { edge: index, t, x, z, distance };
    });
    return best;
  }
  /**
   * The way by road from `from` to `to`: on to the nearest road, along roads, and off again
   * at the end. Straight across country when the roads would be a long detour.
   */
  route(from: Position2D, to: Position2D): Position2D[] {
    const start = this.snap(from),
      goal = this.snap(to);
    const direct = Math.hypot(to.x - from.x, to.z - from.z);
    if (direct < 30) return [from, to];
    const startEdge = this.edges[start.edge],
      goalEdge = this.edges[goal.edge];
    const head = [
      { x: from.x, z: from.z },
      { x: start.x, z: start.z },
    ];
    const tail = [
      { x: goal.x, z: goal.z },
      { x: to.x, z: to.z },
    ];
    if (start.edge === goal.edge) return [...head, ...tail];
    // A* from both ends of the start's road to both ends of the goal's road.
    const n = this.nodes.length;
    const cost = new Float64Array(n).fill(Infinity);
    const from_ = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const open: number[] = [];
    const h = (i: number) => Math.hypot(this.nodes[i].x - goal.x, this.nodes[i].z - goal.z);
    const seed = (node: number, distance: number) => {
      if (distance < cost[node]) {
        cost[node] = distance;
        open.push(node);
      }
    };
    seed(startEdge.a, startEdge.length * start.t);
    seed(startEdge.b, startEdge.length * (1 - start.t));
    const finish = new Map([
      [goalEdge.a, goalEdge.length * goal.t],
      [goalEdge.b, goalEdge.length * (1 - goal.t)],
    ]);
    let best = -1,
      bestCost = Infinity;
    while (open.length) {
      let pick = 0;
      for (let i = 1; i < open.length; i++)
        if (cost[open[i]] + h(open[i]) < cost[open[pick]] + h(open[pick])) pick = i;
      const node = open.splice(pick, 1)[0];
      if (done[node]) continue;
      done[node] = 1;
      if (cost[node] + h(node) >= bestCost) break;
      const exit = finish.get(node);
      if (exit !== undefined && cost[node] + exit < bestCost) {
        bestCost = cost[node] + exit;
        best = node;
      }
      for (const link of this.links[node]) {
        const next = cost[node] + this.edges[link.edge].length;
        if (next < cost[link.to]) {
          cost[link.to] = next;
          from_[link.to] = node;
          open.push(link.to);
        }
      }
    }
    if (best < 0 || bestCost > direct * 3 + 400) return [from, to];
    const path: Position2D[] = [];
    for (let node = best; node >= 0; node = from_[node]) path.unshift(this.nodes[node]);
    return [...head, ...path, ...tail];
  }
}
