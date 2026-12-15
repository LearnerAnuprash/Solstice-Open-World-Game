// Co-op jobs for crews. The server runs them from the positions players report, so a job
// only advances when the crew is really where it needs to be.
import type { CoopJob, CoopState } from '../shared/protocol.ts';

export interface Member {
  id: string;
  name: string;
  x: number;
  z: number;
  driving: boolean;
  dead: boolean;
}

interface Point {
  x: number;
  z: number;
}

export const JOBS: readonly (CoopJob & { kind: 'convoy' | 'supply' | 'cull' | 'race' })[] = [
  {
    id: 'convoy',
    kind: 'convoy',
    title: 'Convoy to Pine Hollow',
    description: 'Drive together up the mountain road. Every checkpoint needs the whole crew.',
    reward: 2400,
    xp: 180,
    minutes: 9,
  },
  {
    id: 'supply',
    kind: 'supply',
    title: 'Supply Run',
    description: 'Split up and drop supplies at six spots around Bay City before the timer ends.',
    reward: 1800,
    xp: 140,
    minutes: 6,
  },
  {
    id: 'cull',
    kind: 'cull',
    title: 'Creature Cull',
    description:
      'The villages are overrun. Defeat creatures together around Pine Hollow or Sundust.',
    reward: 2000,
    xp: 200,
    minutes: 10,
  },
  {
    id: 'race',
    kind: 'race',
    title: 'Crew Street Race',
    description:
      'Race your crew through downtown. Everyone who finishes is paid; the winner gets double.',
    reward: 1200,
    xp: 120,
    minutes: 5,
  },
];

const CONVOY: Point[] = [
  { x: 560, z: 140 },
  { x: 680, z: 0 },
  { x: 880, z: -180 },
  { x: 1200, z: -300 },
  { x: 1450, z: -620 },
  { x: 1050, z: -900 },
];
const DROPS: Point[] = [
  { x: -420, z: -420 },
  { x: 280, z: -560 },
  { x: 420, z: 420 },
  { x: -280, z: 560 },
  { x: 0, z: 0 },
  { x: 560, z: -140 },
];
const RACE: Point[] = [
  { x: 560, z: 140 },
  { x: 420, z: 0 },
  { x: 140, z: -280 },
  { x: -280, z: -280 },
  { x: -420, z: 140 },
  { x: -140, z: 420 },
  { x: 280, z: 420 },
  { x: 560, z: 280 },
];
const VILLAGES: Point[] = [
  { x: 1050, z: -900 },
  { x: 1700, z: 1000 },
];

export interface Outcome {
  passed: boolean;
  detail: string;
  /** Pay per member id. */
  pay: Map<string, { cash: number; xp: number }>;
}

const near = (member: Member, point: Point, radius: number) =>
  !member.dead && Math.hypot(member.x - point.x, member.z - point.z) < radius;

export class CoopMission {
  readonly job: (typeof JOBS)[number];
  private step = 0;
  private readonly visited = new Set<number>();
  private kills = 0;
  private readonly killTimes: number[] = [];
  private readonly progress = new Map<string, number>();
  private readonly finished: string[] = [];
  private readonly deadline: number;
  private result: Outcome | null = null;
  private readonly members: () => Member[];
  constructor(jobId: string, members: () => Member[], now = Date.now()) {
    this.members = members;
    const job = JOBS.find((j) => j.id === jobId);
    if (!job) throw new Error('unknown job');
    this.job = job;
    this.deadline = now + job.minutes * 60_000;
  }
  get done() {
    return this.result;
  }
  /** Advance from current positions; returns true when anything visible changed. */
  tick(now = Date.now()): boolean {
    if (this.result) return false;
    const crew = this.members();
    if (!crew.length) return this.finish(false, 'The crew left.');
    if (now > this.deadline) return this.finish(false, 'Out of time.');
    switch (this.job.kind) {
      case 'convoy': {
        const point = CONVOY[this.step];
        if (crew.every((m) => near(m, point, 30))) {
          this.step++;
          if (this.step === CONVOY.length)
            return this.finish(true, 'The convoy made it to Pine Hollow.');
          return true;
        }
        return false;
      }
      case 'supply': {
        let changed = false;
        DROPS.forEach((point, index) => {
          if (!this.visited.has(index) && crew.some((m) => near(m, point, 16))) {
            this.visited.add(index);
            changed = true;
          }
        });
        if (this.visited.size === DROPS.length) return this.finish(true, 'All supplies delivered.');
        return changed;
      }
      case 'cull':
        if (this.kills >= this.cullTarget)
          return this.finish(true, `${this.kills} creatures defeated.`);
        return false;
      case 'race': {
        let changed = false;
        for (const member of crew) {
          const reached = this.progress.get(member.id) ?? 0;
          if (reached < RACE.length && member.driving && near(member, RACE[reached], 22)) {
            this.progress.set(member.id, reached + 1);
            if (reached + 1 === RACE.length) this.finished.push(member.id);
            changed = true;
          }
        }
        if (crew.every((m) => this.finished.includes(m.id)))
          return this.finish(
            true,
            `${crew.find((m) => m.id === this.finished[0])?.name ?? 'Someone'} won the race.`,
          );
        return changed;
      }
    }
  }
  private get cullTarget() {
    return 4 + this.members().length * 3;
  }
  /**
   * A client reports defeating a creature. Kills only count near a village and at a
   * believable pace (no more than one per member every 2.5 seconds).
   */
  reportKill(member: Member, now = Date.now()) {
    if (this.job.kind !== 'cull' || this.result) return false;
    if (!VILLAGES.some((village) => near(member, village, 240))) return false;
    const recent = this.killTimes.filter((t) => now - t < 2500 * this.members().length);
    if (recent.length >= this.members().length) return false;
    this.killTimes.splice(0, this.killTimes.length, ...recent, now);
    this.kills++;
    return true;
  }
  quit(reason: string) {
    this.finish(false, reason);
  }
  private finish(passed: boolean, detail: string) {
    const pay = new Map<string, { cash: number; xp: number }>();
    if (passed)
      for (const member of this.members()) {
        const winner = this.job.kind === 'race' && this.finished[0] === member.id;
        const finishedRace = this.job.kind !== 'race' || this.finished.includes(member.id);
        if (finishedRace)
          pay.set(member.id, {
            cash: this.job.reward * (winner ? 2 : 1),
            xp: this.job.xp * (winner ? 2 : 1),
          });
      }
    this.result = { passed, detail, pay };
    return true;
  }
  state(now = Date.now()): CoopState {
    const remaining = Math.max(0, Math.round((this.deadline - now) / 1000));
    const base = { id: this.job.id, title: this.job.title, remaining };
    switch (this.job.kind) {
      case 'convoy': {
        const point = CONVOY[Math.min(this.step, CONVOY.length - 1)];
        return {
          ...base,
          objective: 'Drive to the checkpoint together. Wait for the whole crew.',
          target: { ...point, radius: 30 },
          route: CONVOY.slice(this.step),
          progress: `Checkpoint ${Math.min(this.step + 1, CONVOY.length)} / ${CONVOY.length}`,
        };
      }
      case 'supply': {
        const left = DROPS.filter((_, i) => !this.visited.has(i));
        return {
          ...base,
          objective: 'Split up and reach every drop point.',
          route: left,
          progress: `${this.visited.size} / ${DROPS.length} drops`,
        };
      }
      case 'cull':
        return {
          ...base,
          objective: 'Defeat creatures around the villages.',
          route: VILLAGES,
          progress: `${this.kills} / ${this.cullTarget} creatures`,
        };
      case 'race': {
        const crew = this.members();
        return {
          ...base,
          objective: 'Drive through every checkpoint. First to finish wins double.',
          route: RACE,
          progress: `${this.finished.length} / ${crew.length} finished`,
          standings: crew
            .map((m) => ({
              name: m.name,
              checkpoint: this.progress.get(m.id) ?? 0,
              finished: this.finished.includes(m.id),
            }))
            .sort((a, b) => b.checkpoint - a.checkpoint),
        };
      }
    }
  }
  /** The next race checkpoint for one racer; races show each player their own target. */
  raceTarget(memberId: string) {
    if (this.job.kind !== 'race') return null;
    const reached = this.progress.get(memberId) ?? 0;
    return reached < RACE.length ? { ...RACE[reached], radius: 22 } : null;
  }
}
