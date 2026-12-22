/**
 * A sport bike's six-speed box and its revs, timed like the real thing: it pulls each gear
 * to near the redline, cuts the ignition for a blink to shift up, and blips the throttle
 * coming down through the box. The engine note and the dash both read it.
 */
const IDLE = 1300;
export const REDLINE = 14000;
const SHIFT_UP = 12300;
const SHIFT_DOWN = 6200;
/**
 * Road speed (m/s) at the redline in each gear, from first to sixth: flat out (70 m/s) it
 * cruises in sixth, and the boost takes it near the redline there.
 */
const TOPS = [34, 46, 57, 67, 77, 92];

export class Gearbox {
  gear = 1;
  rpm = IDLE;
  /** 0 off the throttle to 1 wide open, as the engine feels it. */
  load = 0;
  /** The ignition is cut this instant: shifting up, or bouncing off the limiter. */
  cut = false;
  /** Seconds left of the cut that comes with an upshift. */
  private shifting = 0;
  /** Seconds left of the throttle blip that comes with a downshift. */
  private blip = 0;
  private limiter = 0;
  private lastSpeed = 0;
  private accel = 0;
  /** How long since the throttle was shut at high revs: the overrun pops and crackles. */
  overrun = 0;
  /**
   * `throttle`: the rider's, 0 to 1, or null when unknown (someone else's bike), when it
   * is judged from how hard the bike is pulling.
   */
  update(dt: number, speed: number, throttle: number | null, acceleration: number) {
    if (dt <= 0) return;
    const v = Math.abs(speed);
    this.accel += ((v - this.lastSpeed) / dt - this.accel) * Math.min(1, dt * 6);
    this.lastSpeed = v;
    const open =
      throttle ?? (this.accel > 0.8 ? Math.min(1, this.accel / (acceleration * 0.6)) : 0);
    this.load += (open - this.load) * Math.min(1, dt * 12);
    this.shifting = Math.max(0, this.shifting - dt);
    this.blip = Math.max(0, this.blip - dt);
    // Through the box: up near the redline under power, down as the revs sag.
    const wheel = (gear: number) => (v / TOPS[gear - 1]!) * REDLINE;
    if (this.gear < TOPS.length && wheel(this.gear) > SHIFT_UP && open > 0.2 && !this.shifting) {
      this.gear++;
      this.shifting = 0.07;
    } else if (this.gear > 1 && wheel(this.gear) < (open > 0.2 ? SHIFT_DOWN * 0.7 : SHIFT_DOWN)) {
      this.gear--;
      this.blip = 0.12;
    }
    if (v < 2) this.gear = 1;
    // The clutch slips away from a standstill, so the engine can rev with the bike still.
    const slip = Math.max(0, 1 - v / 8);
    const free = IDLE + open * (9500 - IDLE) + this.blip * 22000;
    const target = Math.max(
      IDLE,
      wheel(this.gear) * (1 - slip) + free * slip,
      this.blip ? free : 0,
    );
    const rate = target > this.rpm ? (slip > 0.5 ? 9 : 18) : this.shifting ? 40 : 7;
    this.rpm += (Math.min(REDLINE + 150, target) - this.rpm) * Math.min(1, dt * rate);
    // Bouncing off the limiter: the ignition cuts in and out.
    this.limiter = this.rpm > REDLINE - 60 && open > 0.5 ? this.limiter + dt : 0;
    this.cut = this.shifting > 0 || (this.limiter > 0 && Math.floor(this.limiter * 28) % 2 === 1);
    if (this.limiter && this.cut) this.rpm -= 2100 * dt;
    // Shutting the throttle with the revs up sets off a spell of pops on the overrun.
    this.overrun = open < 0.1 && this.rpm > 5500 ? this.overrun + dt : 0;
  }
}
