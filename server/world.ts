// The shared world: who is online, where they are, their homes, chat, voice neighbors,
// crews and co-op jobs. Players are split into worlds of up to 16.
import { randomBytes } from 'node:crypto';
import type { Socket } from './websocket.ts';
import type { Store, ProfileRow } from './db.ts';
import { CoopMission, JOBS, type Member } from './coop.ts';
import { HOME_PLOTS, SUBURB, homeAt, homeDoor, homeSpawn, insideHome } from '../shared/homes.ts';
import {
  LIMITS,
  PROTOCOL_VERSION,
  parseClientMessage,
  type Appearance,
  type ChatLine,
  type ClientMessage,
  type CrewInfo,
  type HomeInfo,
  type PlayerInfo,
  type PlayerState,
  type Progress,
  type ServerMessage,
} from '../shared/protocol.ts';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}
/** The STUN/TURN servers for one account; TURN credentials are minted per player. */
export type IceProvider = (userId: number) => IceServer[];

export class Player {
  readonly id = randomBytes(9).toString('base64url');
  state: PlayerState;
  home = -1;
  voice = false;
  passive = false;
  crew: Crew | null = null;
  readonly invites = new Map<string, number>();
  readonly voicePeers = new Set<string>();
  readonly chatTimes: number[] = [];
  readonly eventTimes: number[] = [];
  /** Server-granted money and xp since the last save, so saves can be checked. */
  granted = { cash: 0, xp: 0 };
  paid = 0;
  lastSaveCheck = Date.now();
  messages = 0;
  messageWindow = Date.now();
  readonly userId: number;
  name: string;
  appearance: Appearance;
  progress: Progress;
  savedAt: number | null;
  readonly socket: Socket;
  constructor(
    userId: number,
    name: string,
    appearance: Appearance,
    progress: Progress,
    savedAt: number | null,
    socket: Socket,
  ) {
    this.userId = userId;
    this.name = name;
    this.appearance = appearance;
    this.progress = progress;
    this.savedAt = savedAt;
    this.socket = socket;
    this.state = {
      x: 0,
      y: 0,
      z: 0,
      angle: 0,
      speed: 0,
      weapon: 0,
      aiming: false,
      dead: false,
      health: 100,
      wanted: 0,
    };
  }
  info(): PlayerInfo {
    return {
      id: this.id,
      name: this.name,
      appearance: this.appearance,
      home: this.home,
      passive: this.passive,
      voice: this.voice,
    };
  }
  send(message: ServerMessage) {
    this.socket.send(JSON.stringify(message));
  }
  member(): Member {
    return {
      id: this.id,
      name: this.name,
      x: this.state.x,
      z: this.state.z,
      driving: !!this.state.vehicle,
      dead: this.state.dead,
    };
  }
}

class Crew {
  readonly id = randomBytes(6).toString('base64url');
  readonly members: Player[] = [];
  mission: CoopMission | null = null;
  lastBroadcast = 0;
  leader: Player;
  constructor(leader: Player) {
    this.leader = leader;
    this.members.push(leader);
  }
  info(): CrewInfo {
    return {
      id: this.id,
      leader: this.leader.id,
      members: this.members.map((m) => ({ id: m.id, name: m.name })),
    };
  }
}

const distance = (a: PlayerState, b: PlayerState) => Math.hypot(a.x - b.x, a.z - b.z);
const inSafeZone = (state: PlayerState) =>
  Math.hypot(state.x - SUBURB.x, state.z - SUBURB.z) < SUBURB.radius;

export class World {
  readonly players = new Map<string, Player>();
  readonly chat: ChatLine[] = [];
  readonly homes = new Map<number, Player>();
  readonly name: string;
  private readonly store: Store;
  private readonly ice: IceProvider;
  constructor(name: string, store: Store, ice: IceProvider) {
    this.name = name;
    this.store = store;
    this.ice = ice;
  }
  get full() {
    return this.players.size >= LIMITS.worldCapacity;
  }
  broadcast(message: ServerMessage, except?: Player) {
    const text = JSON.stringify(message);
    for (const player of this.players.values())
      if (player !== except && player.socket.backlog < 256 * 1024) player.socket.send(text);
  }
  system(text: string) {
    this.say({ from: null, name: 'SOLSTICE', text, channel: 'system', at: Date.now() });
  }
  private say(line: ChatLine) {
    this.chat.push(line);
    if (this.chat.length > 40) this.chat.shift();
    this.broadcast({ type: 'chat', line });
  }
  homeList(): HomeInfo[] {
    return HOME_PLOTS.map((plot) => {
      const owner = this.homes.get(plot.id);
      return { plot: plot.id, owner: owner?.id ?? null, name: owner?.name ?? null };
    });
  }
  join(player: Player, preferredHome: number | null) {
    // Keep the player's own house when it is free here; otherwise the first empty plot.
    const free = (id: number) => id >= 0 && id < HOME_PLOTS.length && !this.homes.has(id);
    player.home =
      preferredHome !== null && free(preferredHome)
        ? preferredHome
        : HOME_PLOTS.find((plot) => !this.homes.has(plot.id))!.id;
    this.homes.set(player.home, player);
    if (preferredHome !== player.home) this.store.setHome(player.userId, player.home);
    const spawn = homeSpawn(HOME_PLOTS[player.home]);
    player.state = {
      ...player.state,
      x: spawn.x,
      z: spawn.z,
      y: SUBURB.elevation,
      angle: spawn.angle,
    };
    this.players.set(player.id, player);
    player.send({
      type: 'welcome',
      v: PROTOCOL_VERSION,
      id: player.id,
      world: this.name,
      you: player.info(),
      progress: player.progress,
      savedAt: player.savedAt,
      players: [...this.players.values()].filter((p) => p !== player).map((p) => p.info()),
      homes: this.homeList(),
      chat: this.chat,
      jobs: JOBS.map(({ kind: _kind, ...job }) => job),
      ice: this.ice(player.userId),
    });
    this.broadcast({ type: 'join', player: player.info() }, player);
    this.broadcast({ type: 'homes', homes: this.homeList() });
    this.system(`${player.name} arrived in Bay City.`);
  }
  leave(player: Player) {
    if (!this.players.delete(player.id)) return;
    if (this.homes.get(player.home) === player) this.homes.delete(player.home);
    this.leaveCrew(player, false);
    for (const other of this.players.values()) {
      other.invites.delete(player.id);
      other.voicePeers.delete(player.id);
    }
    this.broadcast({ type: 'leave', id: player.id });
    this.broadcast({ type: 'homes', homes: this.homeList() });
    this.system(`${player.name} left.`);
  }
  /** Handle one raw message; false means the client misbehaved badly enough to drop. */
  receive(player: Player, text: string): boolean {
    const now = Date.now();
    if (now - player.messageWindow > 1000) {
      player.messageWindow = now;
      player.messages = 0;
    }
    if (++player.messages > 60) return true; // Over budget: ignore quietly.
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return false;
    }
    const message = parseClientMessage(raw);
    if (!message) return true;
    this.handle(player, message, now);
    return true;
  }
  private handle(player: Player, m: ClientMessage, now: number) {
    switch (m.type) {
      case 'state': {
        const { type: _type, ...state } = m;
        player.state = state;
        this.guardHomes(player);
        this.broadcast({ type: 'state', id: player.id, ...state }, player);
        return;
      }
      case 'shot':
        for (const other of this.players.values())
          if (other !== player && distance(other.state, player.state) < 450)
            other.send({ type: 'shot', id: player.id, from: m.from, to: m.to });
        return;
      case 'hit': {
        const target = this.players.get(m.target);
        if (!target || target === player || player.passive || target.passive) return;
        if (inSafeZone(target.state) || inSafeZone(player.state)) return;
        if (distance(target.state, player.state) > 260) return;
        target.send({ type: 'hit', id: player.id, damage: m.damage });
        return;
      }
      case 'emote':
        this.broadcast({ type: 'emote', id: player.id, emote: m.emote }, player);
        return;
      case 'chat':
        return this.chatMessage(player, m, now);
      case 'voice':
        player.voice = m.enabled;
        if (!m.enabled) player.voicePeers.clear();
        this.broadcast({ type: 'player', player: player.info() });
        this.updateVoice();
        return;
      case 'rtc': {
        // Signaling only flows between players who are currently voice neighbors.
        const target = this.players.get(m.to);
        if (!target || !player.voicePeers.has(target.id)) return;
        target.send({ type: 'rtc', from: player.id, data: m.data });
        return;
      }
      case 'save':
        return this.save(player, m.progress, m.appearance);
      case 'invite': {
        const target = this.players.get(m.to);
        if (!target || target === player) return;
        if (target.crew && target.crew === player.crew) return;
        if (player.crew && player.crew.members.length >= LIMITS.crewSize)
          return player.send({ type: 'notice', text: 'Your crew is full.' });
        target.invites.set(player.id, now);
        target.send({ type: 'invite', from: player.id, name: player.name });
        player.send({ type: 'notice', text: `Invited ${target.name} to your crew.` });
        return;
      }
      case 'crew-accept': {
        const inviter = this.players.get(m.from);
        const at = player.invites.get(m.from);
        player.invites.delete(m.from);
        if (!inviter || at === undefined || now - at > 120_000) return;
        const crew = inviter.crew ?? new Crew(inviter);
        if (crew.members.length >= LIMITS.crewSize)
          return player.send({ type: 'notice', text: 'That crew is full.' });
        if (crew.mission) return player.send({ type: 'notice', text: 'That crew is on a job.' });
        this.leaveCrew(player, true);
        inviter.crew = crew;
        crew.members.push(player);
        player.crew = crew;
        this.sendCrew(crew);
        for (const member of crew.members)
          member.send({ type: 'notice', text: `${player.name} joined the crew.` });
        return;
      }
      case 'crew-leave':
        return this.leaveCrew(player, true);
      case 'coop-start': {
        if (!JOBS.some((job) => job.id === m.job)) return;
        if (!player.crew) {
          player.crew = new Crew(player);
          this.sendCrew(player.crew);
        }
        const crew = player.crew;
        if (crew.leader !== player)
          return player.send({ type: 'notice', text: 'Only the crew leader can start a job.' });
        if (crew.mission) return;
        crew.mission = new CoopMission(m.job, () => crew.members.map((p) => p.member()));
        for (const member of crew.members)
          member.send({ type: 'notice', text: `${crew.mission.job.title} started.` });
        this.sendCoop(crew, now);
        return;
      }
      case 'coop-quit':
        if (player.crew?.mission && player.crew.leader === player)
          player.crew.mission.quit(`${player.name} called off the job.`);
        return;
      case 'coop-kill':
        if (player.crew?.mission?.reportKill(player.member(), now)) this.sendCoop(player.crew, now);
        return;
      case 'pay': {
        const target = this.players.get(m.to);
        if (!target || target === player) return;
        const available = player.progress.cash + player.granted.cash - player.paid;
        if (m.amount > available)
          return player.send({
            type: 'notice',
            text: 'Save at home first: you can only send saved money.',
          });
        player.paid += m.amount;
        target.granted.cash += m.amount;
        target.send({ type: 'reward', cash: m.amount, xp: 0, reason: `Sent by ${player.name}` });
        player.send({ type: 'reward', cash: -m.amount, xp: 0, reason: `Sent to ${target.name}` });
        return;
      }
      case 'passive':
        player.passive = m.on;
        this.broadcast({ type: 'player', player: player.info() });
        return;
      case 'event': {
        const recent = player.eventTimes.filter((t) => now - t < 30_000);
        if (recent.length >= 3) return;
        player.eventTimes.splice(0, player.eventTimes.length, ...recent, now);
        this.broadcast({ type: 'notice', text: `${player.name} ${m.text}` }, player);
        return;
      }
    }
  }
  private chatMessage(player: Player, m: Extract<ClientMessage, { type: 'chat' }>, now: number) {
    const recent = player.chatTimes.filter((t) => now - t < LIMITS.chatWindow);
    player.chatTimes.splice(0, player.chatTimes.length, ...recent);
    if (recent.length >= LIMITS.chatBurst)
      return player.send({ type: 'notice', text: 'Slow down: chat is rate limited.' });
    player.chatTimes.push(now);
    const line: ChatLine = {
      from: player.id,
      name: player.name,
      text: m.text,
      channel: m.channel,
      at: now,
    };
    if (m.channel === 'all') return this.say(line);
    if (m.channel === 'crew') {
      if (!player.crew) return player.send({ type: 'notice', text: 'You are not in a crew.' });
      for (const member of player.crew.members) member.send({ type: 'chat', line });
      return;
    }
    const target = this.players.get(m.to ?? '');
    if (!target) return player.send({ type: 'notice', text: 'That player is not online.' });
    line.to = target.id;
    target.send({ type: 'chat', line });
    if (target !== player) player.send({ type: 'chat', line });
  }
  /** Saving only works standing inside your own house. */
  private save(player: Player, claimed: Progress, appearance: Appearance) {
    const plot = HOME_PLOTS[player.home];
    if (!plot || !insideHome(plot, player.state.x, player.state.z, 0.3) || player.state.dead)
      return player.send({
        type: 'save-denied',
        reason: 'You can only save inside your own house.',
      });
    // Money and xp the client could have earned on its own since the last save: generous
    // for heists and missions, but it stops a tampered client from inventing millions.
    const now = Date.now();
    const minutes = (now - player.lastSaveCheck) / 60_000;
    const cashCap =
      player.progress.cash + player.granted.cash - player.paid + 1500 + minutes * 6000;
    const xpCap = player.progress.xp + player.granted.xp + 100 + minutes * 400;
    const progress: Progress = {
      ...claimed,
      // Co-op and race counts are the server's own; the client cannot raise them.
      stats: {
        ...claimed.stats,
        coop: player.progress.stats.coop,
        races: player.progress.stats.races,
      },
      cash: Math.min(claimed.cash, Math.max(0, Math.floor(cashCap))),
      xp: Math.min(claimed.xp, Math.floor(xpCap)),
    };
    player.savedAt = this.store.saveProgress(player.userId, progress, appearance);
    player.progress = progress;
    player.appearance = appearance;
    player.granted = { cash: 0, xp: 0 };
    player.paid = 0;
    player.lastSaveCheck = now;
    player.send({ type: 'saved', at: player.savedAt });
    this.broadcast({ type: 'player', player: player.info() }, player);
  }
  /** Nobody stands inside a house that is not theirs. */
  private guardHomes(player: Player) {
    const plot = homeAt(player.state.x, player.state.z, -0.4);
    if (!plot || plot.id === player.home) return;
    const door = homeDoor(plot);
    player.send({ type: 'evict', x: door.x, z: door.z + plot.facing * 2.5 });
  }
  private sendCrew(crew: Crew) {
    for (const member of crew.members) member.send({ type: 'crew', crew: crew.info() });
  }
  private leaveCrew(player: Player, notify: boolean) {
    const crew = player.crew;
    if (!crew) return;
    crew.members.splice(crew.members.indexOf(player), 1);
    player.crew = null;
    if (notify) {
      player.send({ type: 'crew', crew: null });
      player.send({ type: 'coop', mission: null });
    }
    if (!crew.members.length) return;
    if (crew.leader === player) crew.leader = crew.members[0];
    for (const member of crew.members)
      member.send({ type: 'notice', text: `${player.name} left the crew.` });
    this.sendCrew(crew);
  }
  private sendCoop(crew: Crew, now: number) {
    crew.lastBroadcast = now;
    const mission = crew.mission;
    if (!mission) return;
    const state = mission.state(now);
    for (const member of crew.members)
      member.send({
        type: 'coop',
        mission: mission.raceTarget(member.id)
          ? { ...state, target: mission.raceTarget(member.id)! }
          : state,
      });
  }
  /** Runs twice a second: co-op progress and voice neighbors. */
  tick(now = Date.now()) {
    const crews = new Set<Crew>();
    for (const player of this.players.values()) if (player.crew) crews.add(player.crew);
    for (const crew of crews) {
      const mission = crew.mission;
      if (!mission) continue;
      const changed = mission.tick(now);
      const result = mission.done;
      if (result) {
        crew.mission = null;
        for (const member of crew.members) {
          const pay = result.pay.get(member.id);
          member.send({ type: 'coop', mission: null });
          member.send({
            type: 'coop-result',
            title: mission.job.title,
            passed: result.passed,
            detail: result.detail,
          });
          if (pay) {
            member.granted.cash += pay.cash;
            member.granted.xp += pay.xp;
            member.progress.stats.coop++;
            if (mission.job.id === 'race') member.progress.stats.races++;
            member.send({ type: 'reward', cash: pay.cash, xp: pay.xp, reason: mission.job.title });
          }
        }
        if (result.passed)
          this.system(
            `${crew.members.map((m) => m.name).join(', ')} completed ${mission.job.title}.`,
          );
      } else if (changed || now - crew.lastBroadcast > 1000) this.sendCoop(crew, now);
    }
    this.updateVoice();
  }
  /** Voice connects between nearby players, with hysteresis so the edge does not flicker. */
  private updateVoice() {
    for (const player of this.players.values()) {
      const peers = new Set<string>();
      if (player.voice)
        for (const other of this.players.values()) {
          if (other === player || !other.voice) continue;
          const d = distance(player.state, other.state);
          const connected = player.voicePeers.has(other.id);
          if (d < LIMITS.voiceRange || (connected && d < LIMITS.voiceDrop)) peers.add(other.id);
        }
      const changed =
        peers.size !== player.voicePeers.size ||
        [...peers].some((id) => !player.voicePeers.has(id));
      if (!changed) continue;
      player.voicePeers.clear();
      for (const id of peers) player.voicePeers.add(id);
      player.send({ type: 'voice-peers', peers: [...peers] });
    }
  }
}

/** Every world on this server; players go to the first one with room. */
export class Hub {
  readonly worlds: World[] = [];
  private readonly online = new Map<number, Player>();
  private readonly timer: NodeJS.Timeout;
  private readonly store: Store;
  private readonly ice: IceProvider;
  constructor(store: Store, ice: IceProvider) {
    this.store = store;
    this.ice = ice;
    this.timer = setInterval(() => {
      for (const world of this.worlds) world.tick();
      for (const player of this.online.values()) {
        if (!player.socket.alive) player.socket.terminate();
        else {
          player.socket.alive = false;
          player.socket.ping();
        }
      }
    }, 500);
    this.timer.unref();
  }
  get count() {
    return this.online.size;
  }
  stop() {
    clearInterval(this.timer);
    for (const player of this.online.values()) player.socket.close(1001);
  }
  connect(socket: Socket, userId: number, profile: ProfileRow) {
    // One session per account: a new login replaces the old connection.
    this.online.get(userId)?.socket.close(4000);
    const player = new Player(
      userId,
      profile.name,
      profile.appearance,
      profile.progress,
      profile.saved_at,
      socket,
    );
    let world = this.worlds.find((w) => !w.full);
    if (!world) {
      world = new World(`Bay City ${this.worlds.length + 1}`, this.store, this.ice);
      this.worlds.push(world);
    }
    const home = world;
    this.online.set(userId, player);
    home.join(player, profile.home_plot);
    socket.onMessage = (text) => {
      if (!home.receive(player, text)) socket.close(1003);
    };
    socket.onClose = () => {
      home.leave(player);
      if (this.online.get(userId) === player) this.online.delete(userId);
      const index = this.worlds.indexOf(home);
      if (!home.players.size && index > 0) this.worlds.splice(index, 1);
    };
    return player;
  }
  /** The account is online: profile edits go through the live player. */
  isOnline(userId: number) {
    return this.online.has(userId);
  }
}
