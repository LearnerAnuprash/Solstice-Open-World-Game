// Sends the sign-in code emails: a small SMTP client (STARTTLS or implicit TLS, AUTH PLAIN
// or LOGIN) and the message itself. Works with Gmail, Outlook, Amazon SES, Zoho and any
// other provider that hands out SMTP credentials.
import { connect as connectTcp, type Socket } from 'node:net';
import { connect as connectTls, type TLSSocket } from 'node:tls';
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export interface Mailer {
  /** `smtp` delivers mail; `log` prints it to the server log, for development. */
  readonly kind: 'smtp' | 'log';
  send(message: MailMessage): Promise<void>;
}

export interface SmtpOptions {
  host: string;
  port: number;
  /** TLS from the first byte (port 465). Otherwise the connection is upgraded with STARTTLS. */
  secure: boolean;
  user: string;
  pass: string;
  /** `SOLSTICE <you@gmail.com>` or a bare address. Gmail requires the signed-in address. */
  from: string;
  /** Test servers only: allow a self-signed certificate. */
  rejectUnauthorized?: boolean;
  timeout?: number;
}

export class SmtpError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const CRLF = '\r\n';

/** Reads SMTP replies: `250-first`, `250-second`, `250 last` is one reply. */
class Replies {
  private buffer = '';
  private lines: string[] = [];
  private readonly ready: { code: number; text: string }[] = [];
  private waiter: ((reply: { code: number; text: string }) => void) | null = null;
  private failure: Error | null = null;
  private failWaiter: ((error: Error) => void) | null = null;
  push(chunk: string) {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '');
      this.buffer = this.buffer.slice(index + 1);
      this.lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = {
          code: Number(line.slice(0, 3)),
          text: this.lines.map((l) => l.slice(4)).join('\n'),
        };
        this.lines = [];
        if (this.waiter) {
          const waiter = this.waiter;
          this.waiter = this.failWaiter = null;
          waiter(reply);
        } else this.ready.push(reply);
      }
    }
  }
  fail(error: Error) {
    this.failure ??= error;
    if (this.failWaiter) {
      const fail = this.failWaiter;
      this.waiter = this.failWaiter = null;
      fail(error);
    }
  }
  next() {
    const ready = this.ready.shift();
    if (ready) return Promise.resolve(ready);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<{ code: number; text: string }>((resolve, reject) => {
      this.waiter = resolve;
      this.failWaiter = reject;
    });
  }
}

function addressOf(from: string) {
  return /<([^<>\s]+)>/.exec(from)?.[1] ?? from.trim();
}

const b64 = (value: string) => Buffer.from(value, 'utf8').toString('base64');
/** Base64 in 76-character lines, as MIME asks. */
const wrapped = (value: string) => b64(value).replace(/.{76}/g, `$&${CRLF}`);
const header = (value: string) =>
  /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`;

export function buildMessage(from: string, message: MailMessage, now = new Date()) {
  const boundary = `solstice-${randomBytes(12).toString('hex')}`;
  const domain = addressOf(from).split('@')[1] ?? 'solstice.local';
  const name = /^(.*?)\s*</.exec(from)?.[1]?.replace(/^"|"$/g, '').trim();
  const fromHeader = name ? `${header(name)} <${addressOf(from)}>` : addressOf(from);
  return [
    `From: ${fromHeader}`,
    `To: <${message.to}>`,
    `Subject: ${header(message.subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapped(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapped(message.html),
    `--${boundary}--`,
    '',
  ].join(CRLF);
}

export class SmtpMailer implements Mailer {
  readonly kind = 'smtp' as const;
  private readonly options: SmtpOptions;
  constructor(options: SmtpOptions) {
    for (const value of [options.from, options.user])
      if (/[\r\n]/.test(value)) throw new Error('SMTP settings cannot contain line breaks.');
    this.options = options;
  }

  async send(message: MailMessage) {
    if (/[\r\n<>]/.test(message.to)) throw new Error('Bad recipient.');
    const { host, port, secure, user, pass, from } = this.options;
    const timeout = this.options.timeout ?? 20_000;
    const tls = { servername: host, rejectUnauthorized: this.options.rejectUnauthorized ?? true };
    let socket: Socket | TLSSocket = secure
      ? connectTls({ host, port, ...tls })
      : connectTcp({ host, port });
    let replies = new Replies();
    const listen = (target: Socket | TLSSocket, into: Replies) => {
      target.setTimeout(timeout, () => target.destroy(new Error('SMTP server timed out.')));
      target.on('data', (chunk: Buffer) => into.push(chunk.toString('utf8')));
      target.on('error', (error) => into.fail(error));
      target.on('close', () => into.fail(new Error('SMTP connection closed.')));
    };
    listen(socket, replies);
    const expect = async (codes: number[], step: string) => {
      const reply = await replies.next();
      if (!codes.includes(reply.code))
        throw new SmtpError(reply.code, `SMTP ${step} failed: ${reply.code} ${reply.text}`);
      return reply;
    };
    const command = (line: string, codes: number[], step = line.split(' ')[0]) => {
      socket.write(line + CRLF);
      return expect(codes, step);
    };
    const local = hostname().replace(/[^\w.-]/g, '') || 'localhost';
    try {
      await expect([220], 'greeting');
      let hello = await command(`EHLO ${local}`, [250]);
      // A mail catcher on this machine (Mailpit, MailHog) may speak plain SMTP; nothing else may.
      const loopback = ['localhost', '127.0.0.1', '::1'].includes(host);
      const starttls = /^STARTTLS\b/im.test(hello.text);
      if (!secure && !starttls && !loopback)
        throw new Error(
          'The SMTP server does not offer STARTTLS; refusing to send a password in the clear.',
        );
      if (!secure && starttls) {
        await command('STARTTLS', [220]);
        const plain = socket;
        plain.setTimeout(0);
        plain.removeAllListeners('data');
        plain.removeAllListeners('close');
        plain.removeAllListeners('error');
        plain.on('error', () => undefined);
        socket = connectTls({ socket: plain, ...tls });
        replies = new Replies();
        listen(socket, replies);
        await new Promise<void>((resolve, reject) => {
          socket.once('secureConnect', () => resolve());
          socket.once('error', reject);
        });
        hello = await command(`EHLO ${local}`, [250]);
      }
      const auth = /^AUTH[ =](.*)$/im.exec(hello.text)?.[1].toUpperCase().split(/\s+/) ?? [];
      if (!user) {
        // No credentials: a local catcher, or a relay that trusts this machine.
      } else if (auth.includes('PLAIN') || !auth.includes('LOGIN')) {
        await command(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, [235], 'AUTH');
      } else {
        await command('AUTH LOGIN', [334], 'AUTH');
        await command(b64(user), [334], 'AUTH');
        await command(b64(pass), [235], 'AUTH');
      }
      await command(`MAIL FROM:<${addressOf(from)}>`, [250]);
      await command(`RCPT TO:<${message.to}>`, [250, 251]);
      await command('DATA', [354]);
      const body = buildMessage(from, message).replace(/^\./gm, '..');
      socket.write(body + '.' + CRLF);
      await expect([250], 'DATA');
      socket.write('QUIT' + CRLF);
    } finally {
      socket.end();
      setTimeout(() => socket.destroy(), 1000).unref();
    }
  }
}

/** Development without SMTP settings: the code goes to the server log instead of an inbox. */
export class LogMailer implements Mailer {
  readonly kind = 'log' as const;
  async send(message: MailMessage) {
    console.log(`\n[mail] To: ${message.to}\n[mail] Subject: ${message.subject}\n`);
  }
}

export function mailerFromEnv(env: NodeJS.ProcessEnv): Mailer {
  const host = env.SMTP_HOST?.trim();
  if (!host) return new LogMailer();
  const port = Number(env.SMTP_PORT || 587);
  const user = env.SMTP_USER?.trim() ?? '';
  return new SmtpMailer({
    host,
    port,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === '1' : port === 465,
    user,
    // Google shows app passwords in groups of four; the spaces are not part of it.
    pass: host.endsWith('gmail.com')
      ? (env.SMTP_PASS ?? '').replace(/\s+/g, '')
      : (env.SMTP_PASS ?? ''),
    from: env.SMTP_FROM?.trim() || `SOLSTICE <${user}>`,
  });
}

// ----- The code email -------------------------------------------------------------------

export type CodePurpose = 'register' | 'login';

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export function codeEmail(options: {
  to: string;
  code: string;
  purpose: CodePurpose;
  name: string | null;
  minutes: number;
}): MailMessage {
  const { code, purpose, minutes } = options;
  const name = options.name?.trim() || null;
  const greeting = name ? `Hi ${name},` : 'Hi,';
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  const register = purpose === 'register';
  const subject = register
    ? `${code} is your SOLSTICE confirmation code`
    : `${code} is your SOLSTICE sign-in code`;
  const heading = register ? 'Confirm your email' : 'Your sign-in code';
  const lead = register
    ? 'Enter this code on the sign-up screen to finish creating your account.'
    : 'Enter this code on the sign-in screen to finish signing in.';
  const note = register
    ? 'If you did not sign up for SOLSTICE, ignore this email. No account is created without the code.'
    : 'If this was not you, ignore this email. Nobody gets in without the code, but someone may know your password.';

  const text = [
    greeting,
    '',
    lead,
    '',
    `    ${spaced}`,
    '',
    `The code works once and expires in ${minutes} minutes.`,
    '',
    note,
    '',
    'SOLSTICE, Bay City',
  ].join('\n');

  const font = "'Jost','Helvetica Neue',Helvetica,Arial,sans-serif";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escape(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#e9f2d6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#e9f2d6;">Your code is ${code}. It expires in ${minutes} minutes.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#e9f2d6;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:480px;">
<tr><td style="padding:0 4px 18px;font-family:${font};font-size:18px;font-weight:700;letter-spacing:4px;color:#2f4410;">SOLSTICE</td></tr>
<tr><td style="background:#ffffff;border-radius:14px;padding:36px 32px 32px;border:1px solid #d6e5b8;">
<h1 style="margin:0 0 18px;font-family:${font};font-size:24px;line-height:30px;font-weight:700;color:#1f2d0b;">${escape(heading)}</h1>
<p style="margin:0 0 8px;font-family:${font};font-size:15px;line-height:23px;color:#3b4a2a;">${escape(greeting)}</p>
<p style="margin:0 0 24px;font-family:${font};font-size:15px;line-height:23px;color:#3b4a2a;">${escape(lead)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" style="background:#f1f7e4;border:1px solid #cfe2a8;border-radius:10px;padding:20px 12px;font-family:'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:#1f2d0b;">${spaced}</td></tr>
</table>
<p style="margin:20px 0 0;font-family:${font};font-size:14px;line-height:21px;color:#5b6a48;">The code works once and expires in ${minutes} minutes.</p>
<hr style="border:0;border-top:1px solid #e3ecd0;margin:28px 0 20px;">
<p style="margin:0;font-family:${font};font-size:13px;line-height:20px;color:#7a8669;">${escape(note)}</p>
</td></tr>
<tr><td style="padding:18px 4px 0;font-family:${font};font-size:12px;line-height:18px;color:#7a8669;">SOLSTICE, an open world in Bay City. You got this email because this address was entered on the SOLSTICE ${register ? 'sign-up' : 'sign-in'} screen.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { to: options.to, subject, text, html };
}
