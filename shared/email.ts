// Which email addresses may sign up, and the key that ties one mailbox to one account.
// Shared: the server enforces it, the sign-up form uses it to warn before submitting.

/**
 * Mailbox providers people actually sign up with. Throwaway inboxes (tempmail, yopmail,
 * 10minutemail and the thousands like them) are not on it, so they are refused without
 * having to chase every new disposable domain. EMAIL_DOMAINS adds more, such as a school.
 */
export const EMAIL_PROVIDERS: ReadonlySet<string> = new Set([
  // Google
  'gmail.com',
  'googlemail.com',
  // Microsoft
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'outlook.in',
  'hotmail.co.uk',
  'live.co.uk',
  'outlook.co.uk',
  'hotmail.fr',
  'live.fr',
  'hotmail.de',
  'hotmail.it',
  'hotmail.es',
  'live.in',
  // Yahoo and AOL
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.in',
  'yahoo.co.uk',
  'yahoo.fr',
  'yahoo.de',
  'yahoo.it',
  'yahoo.es',
  'yahoo.ca',
  'yahoo.com.au',
  'yahoo.co.jp',
  'ymail.com',
  'rocketmail.com',
  'aol.com',
  // Apple
  'icloud.com',
  'me.com',
  'mac.com',
  // Proton
  'proton.me',
  'protonmail.com',
  'protonmail.ch',
  'pm.me',
  // Other large providers
  'zoho.com',
  'zohomail.com',
  'zohomail.in',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'web.de',
  'mail.com',
  'fastmail.com',
  'tutanota.com',
  'tuta.com',
  'tuta.io',
  'hey.com',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'rediffmail.com',
  'naver.com',
  'daum.net',
  'qq.com',
  '163.com',
  '126.com',
]);

/** Domains that are one mailbox under several names. */
const SAME_MAILBOX: Record<string, string> = {
  'googlemail.com': 'gmail.com',
  'protonmail.com': 'proton.me',
  'protonmail.ch': 'proton.me',
  'pm.me': 'proton.me',
  'me.com': 'icloud.com',
  'mac.com': 'icloud.com',
};

export const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();

export function allowedProvider(email: string, extra: ReadonlySet<string> = new Set()) {
  const domain = domainOf(email);
  return EMAIL_PROVIDERS.has(domain) || extra.has(domain);
}

/**
 * The mailbox an address delivers to. Gmail ignores dots and everything after a `+`, so
 * `a.n.a+games@gmail.com` and `ana@googlemail.com` both reach `ana@gmail.com`; most other
 * providers deliver `name+tag@` to `name@` too. Accounts are unique on this key, so one
 * inbox cannot hold two accounts.
 */
export function emailKey(email: string) {
  const at = email.lastIndexOf('@');
  let local = email.slice(0, at).toLowerCase();
  const domain = SAME_MAILBOX[domainOf(email)] ?? domainOf(email);
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  if (domain === 'gmail.com') local = local.replaceAll('.', '');
  return `${local}@${domain}`;
}

/** `an***@gmail.com`: enough to recognise your own address, not enough to read someone else's. */
export function maskEmail(email: string) {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${shown}***${email.slice(at)}`;
}

export function parseDomains(value: string | undefined) {
  return new Set(
    (value ?? '')
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)),
  );
}
