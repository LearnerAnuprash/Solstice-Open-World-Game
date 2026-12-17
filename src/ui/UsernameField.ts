import { api } from '../net/Api.js';

/** The same rules the server applies, so most mistakes show before a round trip. */
export function usernameProblem(name: string) {
  if (name.length < 3) return 'At least 3 characters.';
  if (name.length > 16) return 'At most 16 characters.';
  if (!/^[A-Za-z0-9_.]+$/.test(name)) return 'Only letters, numbers, dots and underscores.';
  if (!/[A-Za-z]/.test(name)) return 'Needs at least one letter.';
  return null;
}

type State = '' | 'checking' | 'ok' | 'bad';

/**
 * The username field, built from the #username-field template wherever a form needs one:
 * creating an account, and choosing a name after signing in with Google. It checks the
 * rules as you type and asks the server whether the name is free.
 */
export class UsernameField {
  readonly input: HTMLInputElement;
  private readonly field: HTMLElement;
  private readonly note: HTMLElement;
  private readonly hint: string;
  /** A name the server said no to, and why. */
  private refused = { name: '', reason: '' };
  /** Typing mistakes show once the field has been left with something in it. */
  private touched = false;
  private timer = 0;
  private asked = '';
  /** Called on every edit, so the form can clear its own error line. */
  onEdit: (() => void) | null = null;
  constructor(slot: Element, id: string) {
    const template = document.getElementById('username-field') as HTMLTemplateElement;
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    const part = <T extends HTMLElement>(name: string) =>
      fragment.querySelector<T>(`[data-part="${name}"]`)!;
    this.field = part('field');
    this.input = part<HTMLInputElement>('input');
    this.note = part('note');
    this.field.id = `${id}-field`;
    this.input.id = id;
    this.note.id = `${id}-note`;
    part<HTMLLabelElement>('label').htmlFor = id;
    this.input.setAttribute('aria-describedby', this.note.id);
    this.hint = this.note.textContent ?? '';
    slot.replaceWith(fragment);
    this.input.addEventListener('input', () => this.typed());
    this.input.addEventListener('blur', () => {
      if (this.value) this.touched = true;
      if (this.touched) this.mark(this.problem());
    });
  }
  get value() {
    return this.input.value.trim();
  }
  focus() {
    this.input.focus();
  }
  /** What is wrong with the name as typed, without asking the server. */
  problem() {
    const name = this.value;
    if (!name) return 'Choose a username.';
    if (name.toLowerCase() === this.refused.name.toLowerCase()) return this.refused.reason;
    return usernameProblem(name);
  }
  /** Check now, as on submit: marks the field and says whether it may be sent. */
  validate() {
    this.touched = true;
    const problem = this.problem();
    this.mark(problem);
    return !problem;
  }
  /** The server refused this name; it stays refused while it is typed again. */
  refuse(reason: string) {
    this.refused = { name: this.value, reason };
    this.touched = true;
    this.mark(reason);
  }
  private status(state: State, text: string) {
    this.field.dataset.state = state;
    this.note.dataset.state = state;
    this.note.textContent = text;
  }
  private mark(problem: string | null) {
    this.input.setAttribute('aria-invalid', String(!!problem));
    this.field.classList.toggle('is-invalid', !!problem);
    if (problem) this.status('bad', problem);
    else if (this.field.dataset.state === 'bad') this.status('', this.hint);
  }
  private typed() {
    window.clearTimeout(this.timer);
    this.onEdit?.();
    const name = this.value;
    const problem = this.problem();
    if (problem) {
      const refusedName = !!name && name.toLowerCase() === this.refused.name.toLowerCase();
      if (this.touched || refusedName) return this.mark(problem);
      this.mark(null);
      return this.status('', this.hint);
    }
    this.mark(null);
    this.status('checking', 'Checking if it is free…');
    this.timer = window.setTimeout(() => {
      this.asked = name;
      api
        .username(name)
        .then((result) => {
          if (this.value !== this.asked) return;
          if (result.available) return this.status('ok', `${name} is free.`);
          this.refuse(result.problem ?? 'That username is taken.');
        })
        .catch(() => {
          if (this.value === this.asked) this.status('', this.hint);
        });
    }, 350);
  }
}
