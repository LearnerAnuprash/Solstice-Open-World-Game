/**
 * Opening or closing the microphone can move a device's sound to another output (a
 * Bluetooth headset changes profile, a phone switches to its call route). The browser may
 * then suspend or interrupt what was playing, or leave it "running" into an output that is
 * gone. Every audio context kept here is brought back when that happens.
 */
const CHECK_EVERY = 2000;
/** How long a dead output gets to suspend before it is resumed regardless (ms). */
const SUSPEND_LIMIT = 500;

const outputs = new Set<Output>();

class Output {
  private restarting = false;
  private again = false;
  private lastTime = -1;
  private stalls = 0;
  private readonly context: AudioContext;
  constructor(context: AudioContext) {
    this.context = context;
    context.addEventListener('statechange', this.resume);
  }
  readonly resume = () => {
    const { state } = this.context;
    if (this.restarting || state === 'running' || state === 'closed') return;
    void this.context.resume().catch(() => undefined);
  };
  /** Let go of the output device and open the current one. */
  async reopen() {
    if (this.restarting) {
      this.again = true;
      return;
    }
    if (this.context.state !== 'running') return this.resume();
    this.restarting = true;
    this.stalls = 0;
    await Promise.race([
      this.context.suspend().catch(() => undefined),
      new Promise((done) => setTimeout(done, SUSPEND_LIMIT)),
    ]);
    this.restarting = false;
    // Called even if it still says "running": the suspend may only be late.
    await this.context.resume().catch(() => undefined);
    if (this.again) {
      this.again = false;
      await this.reopen();
    }
  }
  /** A context whose clock stands still while it says "running" has lost its output. */
  check() {
    if (this.context.state !== 'running') return this.resume();
    this.stalls = this.context.currentTime === this.lastTime ? this.stalls + 1 : 0;
    this.lastTime = this.context.currentTime;
    if (this.stalls >= 2) void this.reopen();
  }
  release() {
    this.context.removeEventListener('statechange', this.resume);
  }
}

const resumeAll = () => outputs.forEach((output) => output.resume());

/** Call whenever the microphone opens or closes. */
export const reopenOutputs = () => outputs.forEach((output) => void output.reopen());

let watching = false;
function watch() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  // Some browsers only let audio start again from a press.
  for (const type of ['pointerdown', 'keydown', 'touchend'])
    window.addEventListener(type, resumeAll, { capture: true, passive: true });
  window.addEventListener('focus', resumeAll);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) resumeAll();
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', reopenOutputs);
  setInterval(() => {
    if (!document.hidden) outputs.forEach((output) => output.check());
  }, CHECK_EVERY);
}

/** Keep a context sounding until the returned function is called. */
export function keepSounding(context: AudioContext) {
  watch();
  const output = new Output(context);
  outputs.add(output);
  return () => {
    outputs.delete(output);
    output.release();
  };
}
