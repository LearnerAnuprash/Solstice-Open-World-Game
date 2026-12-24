import type { Multiplayer } from '../net/Multiplayer.js';
import type { CrewMission } from '../../shared/protocol.js';
import {
  ROUND_BONUS,
  TEAM_IDEAS,
  TEAM_NAME,
  chainBonus,
  openTo,
  payShare,
  startable,
  teamName,
} from '../../shared/teams.js';
import { missionIcon } from '../game/CrewPlay.js';
import { dollars, missionPay } from '../core/format.js';
import { element, setText } from './dom.js';
import { pictogram } from './MissionCard.js';

/** The team's own order of business: what it has left this round, best paid last. */
export function nextUp(net: Pick<Multiplayer, 'crew' | 'missions'>): CrewMission | null {
  const { crew } = net;
  if (!crew?.team) return null;
  const tours = crew.members.map((m) => m.tour);
  return (
    openTo(net.missions, crew.members.length)
      .filter((m) => tours.some((tour) => !tour.includes(m.id)))
      .sort((a, b) => a.reward - b.reward)[0] ?? null
  );
}

/** The J panel: get a crew together, register it as a team, and work through the missions. */
export class TeamBoard {
  /** What is typed in the name box survives the panel being drawn again. */
  private draft = TEAM_IDEAS[Math.floor(Math.random() * TEAM_IDEAS.length)]!;
  /** The mission whose story is open. */
  private reading = '';
  constructor(
    private readonly net: Multiplayer,
    private readonly hooks: {
      mark(mission: CrewMission): void;
      players(): void;
      accept(): void;
    },
  ) {
    const form = element<HTMLFormElement>('team-form');
    const input = element<HTMLInputElement>('team-name');
    input.maxLength = TEAM_NAME.max;
    input.value = this.draft;
    input.addEventListener('input', () => {
      this.draft = input.value;
      this.check();
    });
    // The keys typed here are letters, not the game's.
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') event.stopPropagation();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const name = teamName(this.draft);
      if (!name) return;
      input.blur();
      net.send({ type: 'team-register', name });
    });
    element('team-idea').addEventListener('click', () => {
      const others = TEAM_IDEAS.filter((idea) => idea !== this.draft);
      input.value = this.draft = others[Math.floor(Math.random() * others.length)]!;
      this.check();
    });
    element('team-invite').addEventListener('click', () => hooks.players());
    element('team-accept').addEventListener('click', () => hooks.accept());
  }
  private check() {
    const good = !!teamName(this.draft);
    element<HTMLButtonElement>('team-register').disabled = !good;
    setText(
      element('team-hint'),
      good
        ? 'Everyone in the crew plays under this name.'
        : `${TEAM_NAME.min} to ${TEAM_NAME.max} letters and numbers.`,
    );
  }
  render(invitedBy: string | null) {
    const { crew, coop, self } = this.net;
    const team = crew?.team ?? null;
    const members = crew?.members ?? [];
    const together = members.length >= 2;
    const leader = crew?.leader === self?.id;
    setText(element('jobs-title'), team ? team.name.toUpperCase() : 'YOUR TEAM');
    // Three steps: people, a name, and off you go.
    const step = !together ? 0 : !team ? 1 : 2;
    Array.from(element('team-steps').children).forEach((item, i) => {
      item.className = i < step ? 'done' : i === step ? 'now' : '';
    });
    setText(
      element('jobs-note'),
      coop
        ? `On a mission: ${coop.title}. ${coop.objective}.`
        : !together
          ? 'Missions are played as a team. Some take two of you, others three.'
          : !team
            ? leader
              ? 'Register your team to start its first mission.'
              : 'Your crew’s leader registers the team. Any moment now.'
            : 'Finish every mission once and the round pays a bonus.',
    );
    const list = element('team-members');
    list.replaceChildren();
    const open = openTo(this.net.missions, members.length);
    for (const member of members) {
      const item = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = member.id === self?.id ? `${member.name} (you)` : member.name;
      const done = document.createElement('small');
      const count = open.filter((m) => member.tour.includes(m.id)).length;
      done.textContent = `${member.id === crew?.leader ? 'Leader · ' : ''}${count} of ${open.length} done`;
      const bar = document.createElement('i');
      bar.style.setProperty('--done', String(open.length ? count / open.length : 0));
      item.append(name, done, bar);
      list.append(item);
    }
    element('team-invite').classList.toggle('hidden', members.length >= 4);
    const accept = element('team-accept');
    accept.classList.toggle('hidden', !invitedBy);
    setText(accept, invitedBy ? `JOIN ${invitedBy.toUpperCase()}` : '');
    element('team-form').classList.toggle('hidden', !together || !!team || !leader);
    this.check();
    const run = element('team-run');
    run.classList.toggle('hidden', !team);
    if (team) {
      const bonus = Math.round(chainBonus(team.chain) * 100);
      setText(element('team-done'), String(team.done));
      setText(element('team-chain'), String(team.chain));
      setText(element('team-bonus'), `+${bonus}%`);
      setText(element('team-round'), dollars(ROUND_BONUS));
    }
    this.missions();
  }
  private missions() {
    const { net } = this;
    const { crew, coop } = net;
    const size = crew?.members.length ?? 1;
    const tours = crew?.members.map((m) => m.tour) ?? [];
    const mine = crew?.members.find((m) => m.id === net.self?.id)?.tour ?? [];
    const next = nextUp(net);
    const rank = (m: CrewMission) =>
      m.id === coop?.id || m.id === next?.id ? 0 : m.crew > size ? 2 : mine.includes(m.id) ? 3 : 1;
    const list = element('job-list');
    list.replaceChildren();
    for (const mission of [...net.missions].sort((a, b) => rank(a) - rank(b))) {
      const active = coop?.id === mission.id;
      const closed = !!crew?.team && !startable(mission, tours);
      const short = mission.crew > Math.max(size, 2);
      const item = document.createElement('li');
      item.className = `mission-row${active ? ' active' : ''}${closed ? ' closed' : ''}`;
      const icon = document.createElement('span');
      icon.className = 'mission-icon';
      icon.append(pictogram(missionIcon(mission.id), 24, '#23320a'));
      const info = document.createElement('span');
      info.className = 'mission-info';
      const title = document.createElement('b');
      title.textContent = mission.title;
      const tagline = document.createElement('i');
      tagline.textContent = mission.tagline;
      const more = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'How it goes';
      const story = document.createElement('small');
      story.textContent = mission.description;
      more.append(summary, story);
      more.open = active || mission.id === this.reading;
      more.addEventListener('toggle', () => {
        if (more.open) this.reading = mission.id;
        else if (this.reading === mission.id) this.reading = '';
      });
      const share = crew?.team ? payShare(mission, mine, crew.team.chain) : 1;
      const pay = document.createElement('em');
      pay.textContent = [
        missionPay({ ...mission, reward: Math.round(mission.reward * share) }),
        `${mission.crew}+ players`,
        `${mission.minutes} min`,
      ].join(' · ');
      const state = active
        ? 'ACTIVE'
        : closed
          ? 'DONE THIS ROUND'
          : mission.id === next?.id
            ? 'NEXT UP'
            : short
              ? `NEEDS ${mission.crew}`
              : mine.includes(mission.id)
                ? 'DONE · QUARTER PAY'
                : '';
      if (state) {
        const tag = document.createElement('u');
        tag.textContent = state;
        title.append(' ', tag);
      }
      info.append(title, tagline, pay, more);
      const show = document.createElement('button');
      show.type = 'button';
      show.textContent = 'SHOW ON MAP';
      show.addEventListener('click', () => this.hooks.mark(mission));
      item.append(icon, info, show);
      list.append(item);
    }
  }
}
