// The visitor count at the top right of the sign-in and menu screens: every browser that
// has opened the game, each counted once. A cookie that only says "counted" remembers it,
// so nothing that identifies a visitor is stored, and visits that are not a person's
// browser (crawlers, link previews, test browsers, scripts) are left out.

export const VISITOR_COOKIE = 'solstice_visited';
/** 400 days, the longest a browser keeps a cookie; every visit renews it. */
export const VISITOR_COOKIE_AGE = 400 * 86_400;

/**
 * Every browser's user agent starts with "Mozilla/5.0 (", and scripts' do not. Crawlers
 * that run pages, such as Googlebot, still name themselves: "bot" as a word (but not the
 * CUBOT phones), or a link to a page about the bot.
 */
export function automated(userAgent: string | undefined) {
  if (!userAgent?.startsWith('Mozilla/5.0 (')) return true;
  return /headless|lighthouse|inspectiontool|(?<!cu)bot\b|crawl|spider|slurp|\+https?:\/\//i.test(
    userAgent,
  );
}
