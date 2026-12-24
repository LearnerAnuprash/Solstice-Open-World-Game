import { element, setText } from './dom.js';

/** What is over the picture while a mission is given out: film bars, who is talking, and how to skip. */
export class BriefScreen {
  private open = false;
  show(who: string, title: string, skipped: number, crew: number, mine: boolean) {
    if (!this.open) {
      this.open = true;
      element('cutscene').classList.remove('hidden');
      document.body.classList.add('in-cutscene');
    }
    setText(element('cutscene-who'), who);
    setText(element('cutscene-title'), title);
    setText(
      element('cutscene-skip'),
      mine
        ? `Waiting for the others · ${skipped} of ${crew} ready`
        : `Skip · ${skipped} of ${crew} ready`,
    );
    element('cutscene-key').classList.toggle('hidden', mine);
  }
  hide() {
    if (!this.open) return;
    this.open = false;
    element('cutscene').classList.add('hidden');
    document.body.classList.remove('in-cutscene');
  }
}
