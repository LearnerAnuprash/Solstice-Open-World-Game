// The admin dashboard: who is in Bay City, for how long and from where, and blocking.
// Everything shown comes from /api/admin/*; names and emails are always set as text.

/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const SVG = 'http://www.w3.org/2000/svg';

/**
 * Build an element: attributes (`class`, `data-*`, aria and the rest) and children, which
 * are nodes or text. Never HTML.
 * @param {string} tag
 * @param {Record<string, string | boolean | null | undefined>} [attrs]
 * @param {(Node | string | null | undefined | false)[]} children
 */
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') node.className = String(value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children)
    if (child !== null && child !== undefined && child !== false)
      node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  return node;
}

// ----- formatting -----
const numbers = new Intl.NumberFormat('en');
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('en', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const dates = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });
const days = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const regions = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

/** @param {number} n */
const count = (n) => (n >= 10_000 ? compact.format(n) : numbers.format(n));
/** Seconds as "3 h 20 m", "12 m" or "under a minute". @param {number} seconds */
function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return seconds > 0 ? 'under a minute' : '0 m';
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} m`;
  return minutes % 60
    ? `${numbers.format(hours)} h ${minutes % 60} m`
    : `${numbers.format(hours)} h`;
}
/** @param {number | null} at */
function ago(at) {
  if (!at) return 'never';
  const seconds = Math.max(0, (Date.now() - at) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 30 * 86_400) return `${Math.floor(seconds / 86_400)} d ago`;
  return dates.format(at);
}
/** A country code as its flag and name ("🇮🇳 India"). @param {string | null} code */
function country(code) {
  if (!code) return '—';
  const flag = String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
  return `${flag} ${regions?.of(code) ?? code}`;
}

// ----- talking to the server -----
/** @param {string} path @param {unknown} [body] */
async function api(path, body) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...(body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  });
  if (response.status === 401 && !path.endsWith('/password')) {
    location.replace('/admin/login');
    throw new Error('signed out');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong.'), data);
  return data;
}

// ----- overview -----
async function loadStats() {
  const stats = await api('/api/admin/stats');
  $('k-online').textContent = count(stats.online);
  $('k-peak').textContent =
    `Peak ${count(stats.peak.players)} since the server started ${ago(stats.startedAt)}`;
  $('k-signed').textContent = count(stats.signedIn);
  $('k-accounts').textContent = count(stats.accounts);
  $('k-new').textContent = `+${count(stats.newDay)} today · +${count(stats.newWeek)} this week`;
  $('k-active-day').textContent = count(stats.activeDay);
  $('k-active-week').textContent = `${count(stats.activeWeek)} this week`;
  $('k-hours').textContent = duration(stats.playSeconds);
  $('k-average').textContent = stats.everPlayed
    ? `${duration(stats.averageSeconds)} per player · ${count(stats.everPlayed)} have played`
    : 'nobody has played yet';
  $('k-blocked').textContent = count(stats.blocked);
  renderRanked(
    $('worlds'),
    stats.worlds.map((/** @type {{name: string, players: number}} */ w) => ({
      label: w.name,
      value: w.players,
      shown: `${w.players} / 16`,
    })),
    16,
    'No worlds are open: nobody is playing.',
  );
  $('worlds-note').textContent = stats.worlds.length
    ? 'Up to 16 players a world; a full one opens the next.'
    : '';
  renderRanked(
    $('countries'),
    stats.countries.map((/** @type {{code: string, players: number}} */ c) => ({
      label: country(c.code),
      value: c.players,
      shown: count(c.players),
    })),
    Math.max(1, ...stats.countries.map((/** @type {{players: number}} */ c) => c.players)),
    'No countries yet. They are recorded behind CloudFront.',
  );
  renderSignups(stats.signups);
  $('updated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
}

/**
 * A ranked list: name, a thin bar for its share of `max`, and the number.
 * @param {HTMLElement} list
 * @param {{label: string, value: number, shown: string}[]} rows
 * @param {number} max
 * @param {string} empty
 */
function renderRanked(list, rows, max, empty) {
  list.replaceChildren(
    ...(rows.length
      ? rows.map((row) => {
          const fill = h('span', { class: 'bar-fill' });
          fill.style.width = `${Math.min(100, (row.value / max) * 100)}%`;
          return h(
            'li',
            {},
            h('span', { class: 'ranked-label' }, row.label),
            h('span', { class: 'ranked-value' }, row.shown),
            h('span', { class: 'bar', 'aria-hidden': 'true' }, fill),
          );
        })
      : [h('li', { class: 'empty' }, empty)]),
  );
}

/** Sign-ups per day: one series of columns, a hover readout and a table to match. */
function renderSignups(/** @type {{day: string, accounts: number}[]} */ series) {
  const chart = $('signups-chart');
  const width = Math.max(260, chart.clientWidth || 520);
  const height = 170;
  const pad = { top: 12, right: 8, bottom: 26, left: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const top = Math.max(4, ...series.map((d) => d.accounts));
  // Ticks at 0, half and the top, rounded to whole accounts.
  const scaleMax = Math.ceil(top / 2) * 2;
  const y = (/** @type {number} */ v) => pad.top + plotH - (v / scaleMax) * plotH;
  const band = plotW / series.length;
  const barW = Math.min(24, band - 2);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('role', 'img');
  const total = series.reduce((sum, d) => sum + d.accounts, 0);
  svg.setAttribute(
    'aria-label',
    `New accounts per day for the last 14 days: ${total} in all, at most ${top} in a day.`,
  );
  const add = (/** @type {string} */ tag, /** @type {Record<string, string | number>} */ attrs) => {
    const node = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
    return node;
  };
  for (const tick of [0, scaleMax / 2, scaleMax]) {
    add('line', {
      x1: pad.left,
      x2: width - pad.right,
      y1: y(tick),
      y2: y(tick),
      class: tick ? 'grid' : 'baseline',
    });
    add('text', {
      x: pad.left - 6,
      y: y(tick) + 4,
      class: 'tick',
      'text-anchor': 'end',
    }).textContent = String(tick);
  }
  series.forEach((d, i) => {
    const x = pad.left + i * band + (band - barW) / 2;
    if (d.accounts > 0) {
      // Square at the baseline, a 4 px rounded end at the top.
      const top = y(d.accounts);
      const base = y(0);
      const r = Math.min(4, (base - top) / 2, barW / 2);
      add('path', {
        class: 'column',
        d: `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${base} Z`,
      });
    }
    // Labels on the first, middle and last day only.
    if (i === 0 || i === series.length - 1 || i === Math.floor(series.length / 2))
      add('text', {
        x: x + barW / 2,
        y: height - 8,
        class: 'tick',
        'text-anchor': 'middle',
      }).textContent = days.format(new Date(`${d.day}T00:00:00Z`));
    // The whole band is the hover and focus target, not just the painted column.
    const hit = add('rect', {
      x: pad.left + i * band,
      y: pad.top,
      width: band,
      height: plotH,
      class: 'hit',
      tabindex: 0,
      'aria-label': `${days.format(new Date(`${d.day}T00:00:00Z`))}: ${d.accounts} new`,
    });
    const show = () => showTooltip(hit, d.accounts, d.day);
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('focus', show);
    hit.addEventListener('pointerleave', hideTooltip);
    hit.addEventListener('blur', hideTooltip);
  });
  chart.replaceChildren(svg);
  $('signups-table')
    .querySelector('tbody')
    ?.replaceChildren(
      ...series.map((d) =>
        h(
          'tr',
          {},
          h('td', {}, days.format(new Date(`${d.day}T00:00:00Z`))),
          h('td', { class: 'num' }, String(d.accounts)),
        ),
      ),
    );
}
/** @param {Element} target @param {number} value @param {string} day */
function showTooltip(target, value, day) {
  const tooltip = $('tooltip');
  $('tooltip-value').textContent = `${value} new ${value === 1 ? 'account' : 'accounts'}`;
  $('tooltip-label').textContent = days.format(new Date(`${day}T00:00:00Z`));
  target.classList.add('active');
  tooltip.hidden = false;
  const box = target.getBoundingClientRect();
  const panel = /** @type {HTMLElement} */ (tooltip.parentElement).getBoundingClientRect();
  const left = box.left - panel.left + box.width / 2 - tooltip.offsetWidth / 2;
  tooltip.style.left = `${Math.max(8, Math.min(panel.width - tooltip.offsetWidth - 8, left))}px`;
  tooltip.style.top = `${box.top - panel.top - tooltip.offsetHeight + 6}px`;
}
function hideTooltip() {
  $('tooltip').hidden = true;
  for (const hit of document.querySelectorAll('.hit.active')) hit.classList.remove('active');
}
$('signups-toggle').addEventListener('click', () => {
  const table = $('signups-table');
  table.hidden = !table.hidden;
  $('signups-toggle').setAttribute('aria-expanded', String(!table.hidden));
  $('signups-toggle').textContent = table.hidden ? 'Show table' : 'Hide table';
});

// ----- players, a page at a time -----
const view = {
  filter: 'all',
  sort: 'recent',
  search: '',
  /** Cursors of the pages seen so far: [null] is the first page. */
  cursors: /** @type {(string | null)[]} */ ([null]),
  next: /** @type {string | null} */ (null),
  /** The account whose block form is open, if any. */
  blocking: /** @type {number | null} */ (null),
};

async function loadPlayers() {
  const params = new URLSearchParams({ sort: view.sort, filter: view.filter, limit: '25' });
  if (view.search) params.set('q', view.search);
  const cursor = view.cursors.at(-1);
  if (cursor) params.set('cursor', cursor);
  const page = await api(`/api/admin/players?${params}`);
  view.next = page.next;
  const rows = /** @type {HTMLElement} */ ($('players'));
  rows.replaceChildren(...page.players.flatMap(playerRows));
  $('players-empty').hidden = page.players.length > 0;
  const first = (view.cursors.length - 1) * 25;
  $('players-count').textContent =
    `${numbers.format(page.total)} ${page.total === 1 ? 'account' : 'accounts'}`;
  $('page-label').textContent = page.players.length
    ? `${numbers.format(first + 1)}–${numbers.format(first + page.players.length)} of ${numbers.format(page.total)}`
    : '';
  /** @type {HTMLButtonElement} */ ($('prev')).disabled = view.cursors.length === 1;
  /** @type {HTMLButtonElement} */ ($('next')).disabled = !view.next;
}

/** A player's row, and below it the block form when it is open. @param {any} p */
function playerRows(p) {
  const status = p.blocked
    ? h(
        'span',
        { class: 'pill blocked', title: p.blocked.reason ?? '' },
        h('span', { class: 'icon', 'aria-hidden': 'true' }, '⊘'),
        'Blocked',
      )
    : p.online
      ? h(
          'span',
          { class: 'pill online' },
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          `Online · ${p.online.world}`,
        )
      : h('span', { class: 'pill offline' }, 'Offline');
  const seen = p.online
    ? `for ${duration((Date.now() - p.online.since) / 1000)}`
    : p.blocked
      ? `${ago(p.blocked.at)} · ${p.blocked.reason ?? ''}`
      : `seen ${ago(p.lastSeenAt)}`;
  const action = p.blocked
    ? h('button', { type: 'button', class: 'ghost small', 'data-unblock': String(p.id) }, 'Unblock')
    : h(
        'button',
        {
          type: 'button',
          class: 'danger-ghost small',
          'data-block': String(p.id),
          'aria-expanded': String(view.blocking === p.id),
        },
        'Block',
      );
  const row = h(
    'tr',
    { class: p.blocked ? 'is-blocked' : '' },
    h(
      'td',
      {},
      h('span', { class: 'who' }, p.username ?? '(no username yet)'),
      h(
        'span',
        { class: 'sub' },
        [p.name, p.email].filter(Boolean).join(' · ') + (p.google ? ' · Google' : ''),
      ),
    ),
    h('td', {}, status, h('span', { class: 'sub' }, seen)),
    h('td', {}, country(p.country)),
    h('td', { class: 'num' }, duration(p.playSeconds)),
    h('td', { class: 'num' }, numbers.format(p.visits)),
    h('td', {}, dates.format(p.joinedAt)),
    h('td', { class: 'num' }, p.xp === null ? '—' : numbers.format(p.xp)),
    h('td', { class: 'num' }, p.cash === null ? '—' : money.format(p.cash)),
    h('td', { class: 'actions' }, action),
  );
  if (view.blocking !== p.id) return [row];
  const reason = h('input', {
    type: 'text',
    maxlength: '200',
    placeholder: 'Reason (shown to admins only)',
    'aria-label': `Why ${p.username ?? 'this account'} is blocked`,
    id: 'block-reason',
  });
  const form = h(
    'tr',
    { class: 'block-row' },
    h(
      'td',
      { colspan: '9' },
      h(
        'form',
        { class: 'block-form', 'data-id': String(p.id) },
        h(
          'p',
          {},
          h('strong', {}, `Block ${p.username ?? p.email}?`),
          ' They are signed out everywhere, taken out of the world at once, and cannot sign in again until unblocked.',
        ),
        reason,
        h('button', { type: 'submit', class: 'danger' }, 'Block account'),
        h('button', { type: 'button', class: 'ghost', 'data-cancel': '' }, 'Cancel'),
      ),
    ),
  );
  return [row, form];
}

$('players').addEventListener('click', async (event) => {
  const target = /** @type {HTMLElement} */ (event.target);
  const block = target.closest('[data-block]');
  const unblock = target.closest('[data-unblock]');
  if (block) {
    const id = Number(block.getAttribute('data-block'));
    view.blocking = view.blocking === id ? null : id;
    await loadPlayers();
    /** @type {HTMLInputElement | null} */ (document.getElementById('block-reason'))?.focus();
  } else if (target.closest('[data-cancel]')) {
    view.blocking = null;
    await loadPlayers();
  } else if (unblock) {
    /** @type {HTMLButtonElement} */ (unblock).disabled = true;
    await setBlocked(Number(unblock.getAttribute('data-unblock')), false, '');
  }
});
$('players').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = /** @type {HTMLFormElement} */ (event.target);
  const reason = /** @type {HTMLInputElement} */ (form.querySelector('input')).value;
  for (const button of form.querySelectorAll('button')) button.disabled = true;
  await setBlocked(Number(form.dataset.id), true, reason);
});
/** @param {number} id @param {boolean} blocked @param {string} reason */
async function setBlocked(id, blocked, reason) {
  try {
    await api('/api/admin/players/block', { id, blocked, reason });
  } catch (error) {
    alertLine(error instanceof Error ? error.message : 'Could not change that account.');
  }
  view.blocking = null;
  await Promise.all([loadPlayers(), loadStats()]);
}
/** A one-line message above the list, gone after a few seconds. @param {string} text */
function alertLine(text) {
  const line = $('players-message');
  line.textContent = text;
  setTimeout(() => {
    if (line.textContent === text) line.textContent = '';
  }, 6000);
}

/** Back to the first page whenever what is listed changes. */
function restart() {
  view.cursors = [null];
  view.blocking = null;
  void loadPlayers();
}
for (const button of document.querySelectorAll('.segmented button'))
  button.addEventListener('click', () => {
    view.filter = /** @type {HTMLElement} */ (button).dataset.filter ?? 'all';
    for (const other of document.querySelectorAll('.segmented button'))
      other.setAttribute('aria-pressed', String(other === button));
    restart();
  });
$('sort').addEventListener('change', () => {
  view.sort = /** @type {HTMLSelectElement} */ ($('sort')).value;
  restart();
});
let searchTimer = 0;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    view.search = /** @type {HTMLInputElement} */ ($('search')).value.trim();
    restart();
  }, 250);
});
$('next').addEventListener('click', () => {
  if (!view.next) return;
  view.cursors.push(view.next);
  view.blocking = null;
  void loadPlayers();
});
$('prev').addEventListener('click', () => {
  if (view.cursors.length === 1) return;
  view.cursors.pop();
  view.blocking = null;
  void loadPlayers();
});

// ----- the admin password -----
$('password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const current = /** @type {HTMLInputElement} */ ($('current-password'));
  const next = /** @type {HTMLInputElement} */ ($('new-password'));
  const repeat = /** @type {HTMLInputElement} */ ($('repeat-password'));
  const message = $('password-message');
  message.className = 'form-error';
  if (next.value.length < 12) {
    message.textContent = 'The new password needs at least 12 characters.';
    return next.focus();
  }
  if (next.value !== repeat.value) {
    message.textContent = 'The two new passwords are not the same.';
    return repeat.focus();
  }
  const button = /** @type {HTMLButtonElement} */ ($('password-button'));
  button.disabled = true;
  try {
    await api('/api/admin/password', { current: current.value, next: next.value });
    message.className = 'form-ok';
    message.textContent = 'Password changed. Other admin sign-ins have ended.';
    current.value = next.value = repeat.value = '';
    await loadMe();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : 'Could not change it.';
    if (error && /** @type {any} */ (error).field === 'current') current.select();
  }
  button.disabled = false;
});

async function loadMe() {
  const me = await api('/api/admin/me');
  $('seeded-banner').hidden = !me.seeded;
  $('password-age').textContent = me.seeded
    ? 'This is still the first password the server was set up with.'
    : `Last changed ${ago(me.passwordChangedAt)}.`;
}

$('sign-out').addEventListener('click', async () => {
  await api('/api/admin/logout', {}).catch(() => {});
  location.replace('/admin/login');
});

// ----- start, then keep it current -----
async function start() {
  try {
    await loadMe();
  } catch {
    return;
  }
  $('page').hidden = false;
  await Promise.all([loadStats(), loadPlayers()]);
  // Numbers every 15 s; the list too, unless a block form is open or a field has focus.
  setInterval(() => {
    if (document.hidden) return;
    void loadStats().catch(() => {});
    const busy = view.blocking !== null || document.activeElement?.closest('.players form');
    if (!busy) void loadPlayers().catch(() => {});
  }, 15_000);
  let width = $('signups-chart').clientWidth;
  window.addEventListener('resize', () => {
    if (Math.abs($('signups-chart').clientWidth - width) < 24) return;
    width = $('signups-chart').clientWidth;
    void loadStats().catch(() => {});
  });
}
void start();
