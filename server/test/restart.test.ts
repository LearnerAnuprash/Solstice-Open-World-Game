// A server that stops and starts again puts the crews back together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../db.ts';
import { Hub, type Player } from '../world.ts';
import type { Socket } from '../websocket.ts';
import type { ServerMessage } from '../../shared/protocol.ts';

const line = () => {
  const heard: ServerMessage[] = [];
  const socket = {
    lastSeen: Date.now(),
    backlog: 0,
    onMessage: null as ((text: string) => void) | null,
    onClose: null,
    send: (text: string) => void heard.push(JSON.parse(text) as ServerMessage),
    ping: () => {},
    close: () => {},
    terminate: () => {},
  };
  return { heard, socket, as: socket as unknown as Socket };
};
const addUser = (store: Store, name: string) => {
  const user = store.createUser({
    email: `${name}@example.com`,
    password: null,
    googleSub: null,
    username: name,
    firstName: name,
    lastName: '',
    verified: true,
  });
  store.createProfile(user.id, name, look);
  return user.id;
};
const look = {
  body: 'female',
  complexion: 'dark',
  hair: 'long',
  hairColor: 'black',
  beard: false,
  outfit: 'tunic',
};

test('crews are back together after a restart, and only once', () => {
  const folder = mkdtempSync(join(tmpdir(), 'solstice-'));
  const file = join(folder, 'game.db');
  const users: number[] = [];
  const enter = (store: Store, hub: Hub, id: number) => {
    const wire = line();
    const player: Player = hub.connect(wire.as, id, store.profile(id)!);
    return { ...wire, player };
  };
  let store = new Store(file);
  for (const name of ['ana', 'ben', 'cy']) users.push(addUser(store, name));
  let hub = new Hub(store, () => []);
  const [ana, ben, cy] = users.map((id) => enter(store, hub, id));
  ana!.socket.onMessage!(JSON.stringify({ type: 'invite', to: ben!.player.id }));
  ben!.socket.onMessage!(JSON.stringify({ type: 'crew-accept', from: ana!.player.id }));
  ana!.socket.onMessage!(JSON.stringify({ type: 'team-register', name: 'Harbour Herons' }));
  assert.equal(ana!.player.crew?.team?.name, 'Harbour Herons');
  assert.equal(cy!.player.crew, null);
  hub.stop();
  store.close();

  store = new Store(file);
  hub = new Hub(store, () => []);
  // Ben is back first; Ana, who led them, leads again.
  const back = [users[1]!, users[2]!, users[0]!].map((id) => enter(store, hub, id));
  const crew = back[0]!.player.crew;
  assert.equal(crew?.members.length, 2);
  assert.equal(crew.leader.userId, users[0]);
  assert.equal(crew.team?.name, 'Harbour Herons');
  assert.equal(back[1]!.player.crew, null);
  assert.ok(back[2]!.heard.some((m) => m.type === 'notice' && /back together/.test(m.text)));
  assert.deepEqual(store.takeCrews(0), [], 'handed out once');
  hub.stop();
  store.close();
  rmSync(folder, { recursive: true, force: true });
});
