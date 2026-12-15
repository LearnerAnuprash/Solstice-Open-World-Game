import type { Multiplayer } from '../net/Multiplayer.js';
import { LIMITS, type ChatLine, type CoopState } from '../../shared/protocol.js';
import { HOME_PLOTS, garageBay } from '../../shared/homes.js';
import { VEHICLE_TYPES, isVehicleKind } from '../entities/VehicleTypes.js';
import { api } from '../net/Api.js';
import { element } from './HUD.js';

const HELP = [
  'Enter: chat with everyone in this world.',
  '/c message: talk to your crew only.',
  '/w name message: whisper to one player.',
  '/dance /sit /talk /kneel /crouch: emotes (or press G).',
  'P: players, crews and payments · J: crew missions · V: hold to talk · Q: ride along in a car.',
];

export interface SocialHooks {
  toast(text: string): void;
  emote(name: string): boolean;
  /** Pointer lock and keys are released while typing or browsing a panel. */
  focusChanged(open: boolean): void;
  /** Put the player's map marker on a place. */
  mark(point: { x: number; z: number }, label: string): void;
}

/** Chat box, player list, crew invitations, the crew mission board and the mission card. */
export class Social {
  chatOpen = false;
  panel: 'players' | 'jobs' | 'garage' | null = null;
  /** A bay whose SCRAP was pressed once: the second press confirms. */
  private scrapping = -1;
  private invite: { from: string; name: string } | null = null;
  private coopEnds = 0;
  private readonly lines: { item: HTMLLIElement; at: number }[] = [];
  private readonly net: Multiplayer;
  private readonly hooks: SocialHooks;
  constructor(net: Multiplayer, hooks: SocialHooks) {
    this.net = net;
    this.hooks = hooks;
    const form = element<HTMLFormElement>('chat-form');
    const input = element<HTMLInputElement>('chat-input');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit(input.value);
      input.value = '';
      this.closeChat();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeChat();
      }
      event.stopPropagation();
    });
    input.addEventListener('input', () => {
      element('chat-channel').textContent = input.value.startsWith('/c ')
        ? 'CREW'
        : input.value.startsWith('/w ')
          ? 'WHISPER'
          : 'ALL';
    });
    element('close-players').addEventListener('click', () => this.toggle('players'));
    element('close-jobs').addEventListener('click', () => this.toggle('jobs'));
    element('close-garage').addEventListener('click', () => this.toggle('garage'));
    element('quit-job').addEventListener('click', () => {
      this.net.send({ type: 'coop-quit' });
      this.toggle('jobs');
    });
    net.onChat = (line) => this.addLine(line);
    net.onCrew = () => this.render();
    net.onRoster = () => this.render();
    net.onInvite = (from, name) => {
      this.invite = { from, name };
      this.hooks.toast(`${name} invited you to their crew · Press Y to join`);
      this.render();
    };
    net.onCoop = (coop) => this.showCoop(coop);
  }
  /** Show the HUD parts of online play once connected. */
  show() {
    element('chat').classList.remove('hidden');
    element('chat-log').replaceChildren();
    for (const line of this.net.chat) this.addLine(line, true);
    this.addLine({
      from: null,
      name: '',
      text: 'Press Enter to chat · /help for commands',
      channel: 'system',
      at: Date.now(),
    });
  }
  openChat() {
    if (this.chatOpen) return;
    this.chatOpen = true;
    element('chat').classList.add('open');
    element('chat-form').classList.remove('hidden');
    this.hooks.focusChanged(true);
    element<HTMLInputElement>('chat-input').focus();
  }
  closeChat() {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    element('chat').classList.remove('open');
    element('chat-form').classList.add('hidden');
    element<HTMLInputElement>('chat-input').blur();
    this.hooks.focusChanged(false);
  }
  private submit(raw: string) {
    const text = raw.trim();
    if (!text) return;
    if (text === '/help') {
      for (const line of HELP)
        this.addLine({ from: null, name: '', text: line, channel: 'system', at: Date.now() });
      return;
    }
    if (text.startsWith('/c '))
      return this.net.send({ type: 'chat', channel: 'crew', text: text.slice(3) });
    if (text.startsWith('/w ')) {
      const match = /^\/w\s+(\S+)\s+(.+)$/.exec(text);
      const target = match && this.net.playerByName(match[1]);
      if (!match || !target) return this.hooks.toast('Whisper to whom? Use /w name message');
      return this.net.send({ type: 'chat', channel: 'whisper', to: target.id, text: match[2] });
    }
    if (text.startsWith('/')) {
      if (this.hooks.emote(text.slice(1))) return;
      return this.hooks.toast('Unknown command · /help lists them');
    }
    this.net.send({ type: 'chat', channel: 'all', text });
  }
  private addLine(line: ChatLine, old = false) {
    const item = document.createElement('li');
    item.className = line.channel;
    if (line.channel !== 'system') {
      const name = document.createElement('b');
      const to =
        line.to && line.to !== this.net.self?.id ? this.net.roster.get(line.to)?.name : null;
      name.textContent =
        line.channel === 'whisper'
          ? to
            ? `→ ${to}`
            : `${line.name} (whisper)`
          : line.channel === 'crew'
            ? `[CREW] ${line.name}`
            : line.name;
      item.append(name);
    }
    item.append(document.createTextNode(line.text));
    const log = element('chat-log');
    log.append(item);
    this.lines.push({ item, at: old ? performance.now() - 20000 : performance.now() });
    if (old) item.classList.add('faded');
    while (this.lines.length > 40) this.lines.shift()!.item.remove();
  }
  /** Fade chat lines out after a while unless the chat box is open. */
  update(dt: number) {
    const now = performance.now();
    for (const line of this.lines)
      if (!line.item.classList.contains('faded') && now - line.at > 14000)
        line.item.classList.add('faded');
    if (this.net.coop && this.coopEnds) {
      const left = Math.max(0, Math.round((this.coopEnds - now) / 1000));
      element('coop-timer').textContent =
        `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    }
    const indicator = element('voice-indicator');
    const voice = this.net.voice;
    indicator.classList.toggle('hidden', !voice.active);
    if (voice.active) {
      const live = voice.mode === 'open' || voice.talking;
      indicator.classList.toggle('live', live && voice.localLevel > 0.02);
      indicator.textContent = live
        ? voice.mode === 'open'
          ? 'MIC OPEN'
          : 'TALKING…'
        : 'HOLD V TO TALK';
    }
    void dt;
  }
  acceptInvite() {
    if (!this.invite) return false;
    this.net.send({ type: 'crew-accept', from: this.invite.from });
    this.invite = null;
    this.render();
    return true;
  }
  toggle(panel: 'players' | 'jobs' | 'garage') {
    const next = this.panel === panel ? null : panel;
    if (this.panel) element(this.panel).classList.add('hidden');
    this.panel = next;
    this.scrapping = -1;
    if (next) {
      element(next).classList.remove('hidden');
      this.render();
      if (next === 'players') void this.loadLeaderboard();
      element(`close-${next}`).focus();
    }
    this.hooks.focusChanged(!!next);
  }
  private async loadLeaderboard() {
    const board = element('leaderboard');
    try {
      const { players } = await api.leaderboard();
      const title = document.createElement('div');
      title.className = 'eyebrow';
      title.textContent = 'TOP PLAYERS · SAVED PROGRESS';
      const list = document.createElement('ol');
      for (const p of players) {
        const item = document.createElement('li');
        item.textContent = `${p.name} · ${p.xp.toLocaleString('en-US')} XP · $${p.cash.toLocaleString('en-US')} · ${p.coop} crew missions`;
        list.append(item);
      }
      board.replaceChildren(title, list);
    } catch {
      board.replaceChildren();
    }
  }
  private button(label: string, action: () => void, disabled = false) {
    const button = document.createElement('button');
    button.textContent = label;
    button.disabled = disabled;
    button.addEventListener('click', action);
    return button;
  }
  /** Rebuild the open panel from the latest roster, crew and job state. */
  render() {
    const net = this.net;
    const crew = net.crew;
    const leader = !crew || crew.leader === net.self?.id;
    if (this.panel === 'players') {
      element('players-world').textContent =
        `${net.world.toUpperCase()} · ${net.players + 1} ONLINE`;
      const crewLine = element('crew-line');
      crewLine.replaceChildren();
      const label = document.createElement('span');
      label.textContent = crew
        ? `CREW · ${crew.members.map((m) => (m.id === crew.leader ? `${m.name} ★` : m.name)).join(', ')}`
        : 'No crew yet. Invite someone to start one.';
      crewLine.append(label);
      if (this.invite)
        crewLine.append(
          this.button(`JOIN ${this.invite.name.toUpperCase()}'S CREW`, () => this.acceptInvite()),
        );
      if (crew) crewLine.append(this.button('LEAVE CREW', () => net.send({ type: 'crew-leave' })));
      const list = element('player-list');
      list.replaceChildren();
      const self = net.self;
      if (self) {
        const item = document.createElement('li');
        const info = document.createElement('span');
        info.textContent = `${self.name} (you)`;
        const small = document.createElement('small');
        small.textContent = `House ${self.home + 1} · Solstice Heights${self.passive ? ' · passive' : ''}`;
        info.append(small);
        item.append(info);
        list.append(item);
      }
      for (const player of net.roster.values()) {
        const item = document.createElement('li');
        const info = document.createElement('span');
        const inCrew = !!crew?.members.some((m) => m.id === player.id);
        info.textContent = `${player.name}${inCrew ? ' · crew' : ''}`;
        const small = document.createElement('small');
        const plot = HOME_PLOTS[player.home];
        small.textContent = `House ${player.home + 1}${plot ? '' : ''}${player.voice ? ' · voice on' : ''}${player.passive ? ' · passive' : ''}${net.voice.speaking(player.id) ? ' · speaking' : ''}`;
        info.append(small);
        const actions = document.createElement('div');
        actions.className = 'actions';
        if (!inCrew)
          actions.append(
            this.button(
              'INVITE',
              () => net.send({ type: 'invite', to: player.id }),
              !!crew && crew.members.length >= 4,
            ),
          );
        actions.append(
          this.button('WHISPER', () => {
            this.toggle('players');
            this.openChat();
            const input = element<HTMLInputElement>('chat-input');
            input.value = `/w ${player.name} `;
            input.dispatchEvent(new Event('input'));
          }),
          this.button('PAY $500', () => net.send({ type: 'pay', to: player.id, amount: 500 })),
          this.button(net.voice.muted.has(player.id) ? 'UNMUTE' : 'MUTE', () => {
            if (net.voice.muted.has(player.id)) net.voice.muted.delete(player.id);
            else net.voice.muted.add(player.id);
            this.render();
          }),
        );
        item.append(info, actions);
        list.append(item);
      }
      if (!net.roster.size) {
        const item = document.createElement('li');
        item.textContent = 'Nobody else is here yet. Share this page’s address with a friend.';
        list.append(item);
      }
    }
    if (this.panel === 'jobs') {
      const list = element('job-list');
      list.replaceChildren();
      const ready = !!crew && crew.members.length >= 2;
      element('jobs-note').textContent = net.coop
        ? `On a mission: ${net.coop.title}. ${net.coop.objective}.`
        : ready
          ? `Your crew: ${crew.members.map((m) => m.name).join(', ')}. Meet at a ★ marker on the map and press E to start.`
          : 'Crew missions need a crew of two or more. Invite a player from the list (P); the missions then show on your map as orange ★ markers.';
      for (const mission of net.missions) {
        const item = document.createElement('li');
        item.className = 'mission-card';
        const info = document.createElement('span');
        const title = document.createElement('b');
        title.textContent = mission.title;
        const meta = document.createElement('em');
        meta.textContent = `${mission.place} · $${mission.reward.toLocaleString('en-US')} each · ${mission.xp} XP · up to ${mission.minutes} min`;
        const tagline = document.createElement('i');
        tagline.textContent = mission.tagline;
        const small = document.createElement('small');
        small.textContent = mission.description;
        info.append(title, meta, tagline, small);
        const active = net.coop?.id === mission.id;
        item.append(
          info,
          this.button(
            active ? 'ACTIVE' : 'SHOW ON MAP',
            () => {
              this.hooks.mark(mission.start, mission.title);
              this.toggle('jobs');
            },
            active,
          ),
        );
        list.append(item);
      }
      element('quit-job').classList.toggle('hidden', !net.coop || !leader);
    }
    if (this.panel === 'garage') this.renderGarage();
  }
  /** Each bay: the car kept there, where it is now, and what can be done with it. */
  private renderGarage() {
    const net = this.net;
    const self = net.self;
    const plot = self ? HOME_PLOTS[self.home] : undefined;
    const list = element('garage-list');
    list.replaceChildren();
    if (!self || !plot) return;
    for (let slot = 0; slot < LIMITS.garage; slot++) {
      const kept = net.garage[slot] ?? null;
      const item = document.createElement('li');
      const info = document.createElement('span');
      const title = document.createElement('b');
      const where = document.createElement('em');
      info.append(title, where);
      item.append(info);
      list.append(item);
      if (!kept) {
        item.className = 'empty';
        title.textContent = `Bay ${slot + 1} · empty`;
        where.textContent = 'DRIVE A CAR IN AND PRESS E TO KEEP IT';
        continue;
      }
      const swatch = document.createElement('i');
      swatch.className = 'swatch';
      swatch.style.background = `#${kept.color.toString(16).padStart(6, '0')}`;
      title.append(
        swatch,
        `Bay ${slot + 1} · ${isVehicleKind(kept.kind) ? VEHICLE_TYPES[kept.kind].name : kept.kind}`,
      );
      const car = net.cars.get(`${self.id}.g${slot}`);
      const bay = garageBay(plot, slot);
      const away = car ? Math.hypot(car.info.x - bay.x, car.info.z - bay.z) : 0;
      const busy = !!car && (!!car.info.driver || car.info.passengers.length > 0);
      where.textContent = !car
        ? 'ON ITS WAY'
        : car.info.driver
          ? `OUT ON THE ROAD WITH ${net.occupants(car).driver?.toUpperCase()}`
          : busy
            ? 'SOMEONE IS SITTING IN IT'
            : away < 4
              ? 'IN ITS BAY'
              : `PARKED ${Math.round(away).toLocaleString('en-US')} M AWAY`;
      const actions = document.createElement('div');
      actions.className = 'actions';
      if (car && !busy && away >= 4)
        actions.append(
          this.button('BRING IT BACK', () => net.send({ type: 'garage-recall', slot })),
        );
      const confirm = this.scrapping === slot;
      const scrap = this.button(
        confirm ? 'SURE? SCRAP IT' : 'SCRAP',
        () => {
          if (!confirm) {
            this.scrapping = slot;
            this.render();
            return;
          }
          this.scrapping = -1;
          net.send({ type: 'garage-scrap', slot });
        },
        busy,
      );
      scrap.classList.add('danger');
      actions.append(scrap);
      item.append(actions);
    }
  }
  private showCoop(coop: CoopState | null) {
    element('coop').classList.toggle('hidden', !coop);
    if (!coop) {
      this.coopEnds = 0;
      return;
    }
    this.coopEnds = performance.now() + coop.remaining * 1000;
    element('coop-title').textContent = coop.title.toUpperCase();
    element('coop-objective').textContent = coop.objective;
    element('coop-progress').textContent = coop.progress;
    const bar = element('coop-bar');
    bar.parentElement!.classList.toggle('hidden', coop.bar === undefined);
    bar.style.width = `${Math.round((coop.bar ?? 0) * 100)}%`;
    element('coop-phases').replaceChildren(
      ...coop.phases.map((phase, i) => {
        const item = document.createElement('li');
        item.textContent = phase;
        item.className = i < coop.phase ? 'done' : i === coop.phase ? 'current' : '';
        return item;
      }),
    );
  }
}
