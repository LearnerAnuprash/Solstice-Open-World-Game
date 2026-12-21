import type { Agent, Agents } from '../entities/Agents.js';
import type { Position2D } from '../core/types.js';

/** Solo, someone new takes over this many seconds after a death, once nobody is watching. */
const RETURN = 90,
  /** Close enough to see them walk in out of nowhere (m); after `LONGEST` it happens anyway. */
  WATCHING = 30,
  LONGEST = 150;

interface Post {
  id: string;
  fill: () => Agent;
  agent: Agent;
  /** Seconds since the last one died; 0 while someone is at the post. */
  empty: number;
  /** The server has said they are dead, so its word that they are back counts. */
  confirmed: boolean;
}

/**
 * People with a place to be (shopkeepers, tellers, those with work to offer). When one
 * dies the post stays empty for a while and then is filled again. Online the server keeps
 * the time, so a shop is shut, and opens again, for everyone at once.
 */
export class Shifts {
  private readonly posts = new Map<string, Post>();
  /** Someone died at their post on this player's screen. */
  onDown: ((id: string) => void) | null = null;
  /** Whether the server keeps the time. */
  shared = false;
  constructor(private readonly agents: Agents) {}
  /** A post, filled at once; `fill` is called again each time someone takes over. */
  add(id: string, fill: () => Agent) {
    const agent = fill();
    this.posts.set(id, { id, fill, agent, empty: 0, confirmed: false });
    return agent;
  }
  /** Someone fresh at every post whose id starts with `prefix`. */
  refill(prefix: string) {
    for (const post of this.posts.values()) if (post.id.startsWith(prefix)) this.replace(post);
  }
  private replace(post: Post) {
    this.agents.remove(post.agent);
    post.agent = post.fill();
    post.empty = 0;
    post.confirmed = false;
  }
  /** An agent was killed here: online, everyone hears if they had a post. */
  killed(agent: Agent) {
    for (const post of this.posts.values()) if (post.agent === agent) this.onDown?.(post.id);
  }
  /** Everyone the server says is dead right now. */
  report(down: readonly string[]) {
    const dead = new Set(down);
    for (const post of this.posts.values()) {
      if (dead.has(post.id)) {
        post.confirmed = true;
        if (post.agent.mode !== 'dead') this.agents.drop(post.agent, true);
      } else if (post.confirmed) this.replace(post);
    }
  }
  update(dt: number, player: Position2D) {
    for (const post of this.posts.values()) {
      if (post.agent.mode !== 'dead') continue;
      post.empty += dt;
      if (post.empty < RETURN) continue;
      // Online the server says when; without word from it for long, they come back anyway.
      if (this.shared) {
        if (post.empty > LONGEST) this.replace(post);
        continue;
      }
      const { home } = post.agent;
      const away = Math.hypot(home.x - player.x, home.z - player.z) > WATCHING;
      if (away || post.empty > LONGEST) this.replace(post);
    }
  }
}
