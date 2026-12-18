// Deploys SOLSTICE to AWS: one ARM server behind CloudFront (deploy/aws/solstice.yaml).
//
//   npm run deploy:infra [-- --instance-type t4g.medium]   create or update the stack
//   npm run deploy:infra -- --domain solstice.social         serve the game at a domain
//   npm run deploy                                           build and ship a release
//   npm run deploy:status                                    show the address and health
//   npm run deploy:mail                                      send SMTP settings to the server
//   npm run deploy:mail -- --ses                             send as noreply@ the domain (SES)
//   npm run deploy:admin                                     a new admin password, shown here
//
// Uses the AWS CLI with AWS_PROFILE (default "solstice", or the AWS_ACCESS_KEY_ID credentials
// when those are set, as in GitHub Actions) and SOLSTICE_REGION (default ap-south-1, Mumbai).
// Set GOOGLE_CLIENT_ID when deploying to turn on Google sign-in.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STACK = process.env.SOLSTICE_STACK ?? 'solstice';
const REGION = process.env.SOLSTICE_REGION ?? 'ap-south-1';
const PROFILE = process.env.AWS_PROFILE ?? (process.env.AWS_ACCESS_KEY_ID ? '' : 'solstice');
const TEMPLATE = 'deploy/aws/solstice.yaml';
const UBUNTU = '/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id';
// CloudFront only takes certificates from this region.
const CERT_REGION = 'us-east-1';

function aws(args, { json = true, quiet = false, stream = false, region = REGION } = {}) {
  const full = [...args, '--region', region, ...(PROFILE ? ['--profile', PROFILE] : [])];
  if (json) full.push('--output', 'json');
  const result = spawnSync('aws', full, {
    encoding: 'utf8',
    stdio: ['ignore', stream ? 'inherit' : 'pipe', quiet ? 'pipe' : 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const how = result.error
      ? result.error.message
      : result.signal
        ? `killed by ${result.signal}`
        : `exit code ${result.status}`;
    const error = new Error(`aws ${args.slice(0, 2).join(' ')} failed (${how})`);
    error.stderr = result.stderr;
    throw error;
  }
  return json && result.stdout.trim() ? JSON.parse(result.stdout) : result.stdout;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function stack() {
  try {
    const [found] = aws(['cloudformation', 'describe-stacks', '--stack-name', STACK], {
      quiet: true,
    }).Stacks;
    return found;
  } catch {
    return null;
  }
}

function outputs() {
  const found = stack();
  if (!found) throw new Error(`Stack "${STACK}" does not exist yet: run npm run deploy:infra.`);
  return Object.fromEntries((found.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue]));
}

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : undefined;
}

async function infra() {
  const existing = stack();
  const overrides = [];
  const type = option('instance-type');
  if (type) overrides.push(`InstanceType=${type}`);
  const domain = option('domain');
  if (domain) overrides.push(...(await prepareDomain(domain.toLowerCase().replace(/\.$/, ''))));
  if (!existing) {
    // First creation: pick the network and pin the current Ubuntu image.
    const attributes = aws(['ec2', 'describe-account-attributes']).AccountAttributes;
    const vpc = attributes.find((a) => a.AttributeName === 'default-vpc').AttributeValues[0]
      .AttributeValue;
    if (!vpc || vpc === 'none') throw new Error('This region has no default VPC.');
    const offered = new Set(
      aws([
        'ec2',
        'describe-instance-type-offerings',
        '--location-type',
        'availability-zone',
        '--filters',
        `Name=instance-type,Values=${type ?? 't4g.small'}`,
      ]).InstanceTypeOfferings.map((o) => o.Location),
    );
    const subnet = aws(['ec2', 'describe-subnets'])
      .Subnets.filter((s) => s.VpcId === vpc && s.DefaultForAz && offered.has(s.AvailabilityZone))
      .sort((a, b) => a.AvailabilityZone.localeCompare(b.AvailabilityZone))[0];
    if (!subnet) throw new Error('No default subnet offers that instance type.');
    const prefixList = aws(['ec2', 'describe-managed-prefix-lists']).PrefixLists.find(
      (p) => p.PrefixListName === 'com.amazonaws.global.cloudfront.origin-facing',
    ).PrefixListId;
    const image = aws(['ssm', 'get-parameter', '--name', UBUNTU]).Parameter.Value;
    overrides.push(
      `ImageId=${image}`,
      `VpcId=${vpc}`,
      `SubnetId=${subnet.SubnetId}`,
      `AvailabilityZone=${subnet.AvailabilityZone}`,
      `CloudFrontPrefixList=${prefixList}`,
    );
    console.log(`Creating stack ${STACK} in ${REGION} (${subnet.AvailabilityZone}, ${image}).`);
    console.log('CloudFront takes 5–15 minutes to set up.');
  } else console.log(`Updating stack ${STACK}.`);
  aws(
    [
      'cloudformation',
      'deploy',
      '--stack-name',
      STACK,
      '--template-file',
      TEMPLATE,
      '--capabilities',
      'CAPABILITY_IAM',
      '--tags',
      'Project=solstice',
      '--no-fail-on-empty-changeset',
      ...(overrides.length ? ['--parameter-overrides', ...overrides] : []),
    ],
    { json: false, stream: true },
  );
  status();
}

/**
 * Gets a domain ready for CloudFront: its Route 53 hosted zone (made here if missing, and kept
 * outside the stack so its nameservers never change) and an issued us-east-1 certificate for
 * it and www, requested and validated through that zone if needed. Returns the parameters.
 */
async function prepareDomain(domain) {
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain))
    throw new Error(`"${domain}" does not look like a domain name.`);
  const www = `www.${domain}`;
  let zone = aws(['route53', 'list-hosted-zones-by-name', '--dns-name', domain]).HostedZones.find(
    (z) => z.Name === `${domain}.` && !z.Config?.PrivateZone,
  );
  if (!zone) {
    const made = aws([
      'route53',
      'create-hosted-zone',
      '--name',
      domain,
      '--caller-reference',
      `solstice-${domain}-${Date.now()}`,
    ]);
    zone = made.HostedZone;
    console.log(
      `Made a Route 53 hosted zone for ${domain}. At your registrar, set its nameservers to:`,
    );
    for (const ns of made.DelegationSet.NameServers) console.log(`  ${ns}`);
  }
  const zoneId = zone.Id.replace('/hostedzone/', '');

  const covers = (summary) =>
    summary.DomainName === domain && (summary.SubjectAlternativeNameSummaries ?? []).includes(www);
  const listed = aws(
    [
      'acm',
      'list-certificates',
      '--certificate-statuses',
      'ISSUED',
      'PENDING_VALIDATION',
      '--includes',
      'keyTypes=RSA_2048',
    ],
    { region: CERT_REGION },
  ).CertificateSummaryList.filter(covers);
  let arn = (listed.find((c) => c.Status === 'ISSUED') ?? listed[0])?.CertificateArn;
  if (!arn) {
    console.log(`Requesting a certificate for ${domain} and ${www}…`);
    arn = aws(
      [
        'acm',
        'request-certificate',
        '--domain-name',
        domain,
        '--subject-alternative-names',
        www,
        '--validation-method',
        'DNS',
        '--tags',
        'Key=Project,Value=solstice',
      ],
      { region: CERT_REGION },
    ).CertificateArn;
  }

  const started = Date.now();
  for (let shown = false; ;) {
    const cert = aws(['acm', 'describe-certificate', '--certificate-arn', arn], {
      region: CERT_REGION,
    }).Certificate;
    if (cert.Status === 'ISSUED') break;
    if (cert.Status !== 'PENDING_VALIDATION')
      throw new Error(`The certificate for ${domain} is ${cert.Status}: ${arn}`);
    const records = new Map(
      cert.DomainValidationOptions.filter((o) => o.ResourceRecord).map((o) => [
        o.ResourceRecord.Name,
        o.ResourceRecord,
      ]),
    );
    // ACM fills these in a few seconds after the request.
    if (records.size && !shown) {
      aws([
        'route53',
        'change-resource-record-sets',
        '--hosted-zone-id',
        zoneId,
        '--change-batch',
        JSON.stringify({
          Comment: 'ACM validation',
          Changes: [...records.values()].map((r) => ({
            Action: 'UPSERT',
            ResourceRecordSet: {
              Name: r.Name,
              Type: r.Type,
              TTL: 300,
              ResourceRecords: [{ Value: r.Value }],
            },
          })),
        }),
      ]);
      console.log(
        `Waiting for the certificate for ${domain}. It is issued once the registrar's nameservers ` +
          'point at Route 53 (usually minutes, rarely up to two days).',
      );
      shown = true;
    }
    if (Date.now() - started > 20 * 60_000)
      throw new Error(
        `The certificate is still waiting for DNS. Check that ${domain} uses these nameservers, ` +
          `then run this again:\n  ${aws(['route53', 'get-hosted-zone', '--id', zoneId]).DelegationSet.NameServers.join('\n  ')}`,
      );
    await sleep(15_000);
  }
  console.log(`Certificate for ${domain} and ${www} is issued.`);
  return [`DomainName=${domain}`, `HostedZoneId=${zoneId}`, `CertificateArn=${arn}`];
}

async function release() {
  const out = outputs();
  console.log('Building…');
  execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });

  const id = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const work = mkdtempSync(join(tmpdir(), 'solstice-release-'));
  const bundle = join(work, `${id}.tgz`);
  execFileSync('tar', [
    '-czf',
    bundle,
    '--exclude=server/test',
    'dist',
    'server',
    'shared',
    'package.json',
    'deploy/aws/bootstrap.sh',
  ]);
  const sha256 = createHash('sha256').update(readFileSync(bundle)).digest('hex');
  const key = `releases/${id}.tgz`;
  console.log(`Uploading release ${id}…`);
  aws(['s3', 'cp', bundle, `s3://${out.ReleaseBucket}/${key}`, '--only-show-errors'], {
    json: false,
  });
  rmSync(work, { recursive: true, force: true });
  const url = aws(['s3', 'presign', `s3://${out.ReleaseBucket}/${key}`, '--expires-in', '900'], {
    json: false,
  }).trim();

  const dir = `/opt/solstice/releases/${id}`;
  const google = process.env.GOOGLE_CLIENT_ID ?? '';
  if (google && !/^[\w.-]+$/.test(google)) throw new Error('GOOGLE_CLIENT_ID looks wrong.');
  const commands = [
    // Systems Manager runs these with sh (dash on Ubuntu); bootstrap.sh itself is bash.
    'set -eu',
    `mkdir -p ${dir}`,
    `curl -fsSL '${url}' -o /tmp/solstice-${id}.tgz`,
    `echo '${sha256}  /tmp/solstice-${id}.tgz' | sha256sum -c --quiet -`,
    `tar -xzf /tmp/solstice-${id}.tgz -C ${dir} && rm /tmp/solstice-${id}.tgz`,
    `chown -R root:root ${dir} && chmod -R go-w ${dir}`,
    `bash ${dir}/deploy/aws/bootstrap.sh ${dir} ${out.PublicIp} ${out.Url} ${out.DataVolumeId} '${google}'`,
  ];
  console.log('Installing on the server…');
  await waitForAgent(out.InstanceId);
  const sent = aws([
    'ssm',
    'send-command',
    '--instance-ids',
    out.InstanceId,
    '--document-name',
    'AWS-RunShellScript',
    '--comment',
    `SOLSTICE release ${id}`,
    '--timeout-seconds',
    '900',
    '--parameters',
    JSON.stringify({ commands, executionTimeout: ['900'] }),
  ]).Command.CommandId;
  const result = await waitForCommand(sent, out.InstanceId);
  process.stdout.write(result.StandardOutputContent ?? '');
  if (result.Status !== 'Success') {
    process.stderr.write(result.StandardErrorContent ?? '');
    throw new Error(`Release failed on the server (${result.Status}).`);
  }

  aws([
    'cloudfront',
    'create-invalidation',
    '--distribution-id',
    out.DistributionId,
    '--paths',
    '/*',
  ]);
  console.log(`Released ${id}. CloudFront is refreshing its copies (about a minute).`);
  status();
}

async function waitForAgent(instance) {
  for (let i = 0; i < 60; i++) {
    const info = aws([
      'ssm',
      'describe-instance-information',
      '--filters',
      `Key=InstanceIds,Values=${instance}`,
    ]).InstanceInformationList;
    if (info[0]?.PingStatus === 'Online') return;
    if (i === 0) console.log('Waiting for the server to register with Systems Manager…');
    await sleep(10_000);
  }
  throw new Error('The server never came online in Systems Manager.');
}

async function waitForCommand(command, instance) {
  for (;;) {
    await sleep(5000);
    try {
      const result = aws(
        ['ssm', 'get-command-invocation', '--command-id', command, '--instance-id', instance],
        { quiet: true },
      );
      if (!['Pending', 'InProgress', 'Delayed'].includes(result.Status)) return result;
    } catch {
      // The invocation is not visible for a moment after sending.
    }
  }
}

function status() {
  const out = outputs();
  console.log(`\nGame:     ${out.Url}`);
  if (out.CloudFrontUrl && out.CloudFrontUrl !== out.Url)
    console.log(`Also at:  ${out.CloudFrontUrl}`);
  // The game's address for the GitHub deployment record.
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `url=${out.Url}\n`);
  console.log(`Server:   ${out.InstanceId} at ${out.PublicIp}`);
  try {
    const health = execFileSync('curl', ['-fsS', '--max-time', '10', `${out.Url}/health`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    console.log(`Health:   ${health.trim()}`);
  } catch {
    console.log('Health:   not answering yet (no release, or CloudFront still deploying)');
  }
}

/**
 * Puts the SMTP settings for sign-in codes on the server, written to /etc/solstice/mail.env
 * (readable by root and the game only). A systemd drop-in loads that file, so releases never
 * overwrite it. Run it again to change them.
 *
 * Plain: SMTP_* (and EMAIL_DOMAINS) from the environment or .env, e.g. a Gmail app password.
 * --ses: noreply@ the stack's domain through Amazon SES. Makes a new key for the stack's SMTP
 * user, turns it into the SES SMTP password here, checks it with SES's mailbox simulator,
 * sends it to the server and deletes the old keys. The key is never written to this machine.
 */
async function mail() {
  const out = outputs();
  const ses = process.argv.includes('--ses');
  let settings;
  let created = null;
  let stale = [];
  if (ses) {
    if (!out.SmtpUser)
      throw new Error(
        'The stack has no domain to send from: run npm run deploy:infra -- --domain NAME.',
      );
    const domain = out.MailFrom.split('@')[1];
    const identity = aws(['sesv2', 'get-email-identity', '--email-identity', domain]);
    if (!identity.VerifiedForSendingStatus)
      throw new Error(
        `SES has not verified ${domain} yet (DKIM ${identity.DkimAttributes?.Status ?? 'unknown'}). ` +
          'It checks the DNS records on its own within the hour; run this again then.',
      );
    stale = aws(['iam', 'list-access-keys', '--user-name', out.SmtpUser]).AccessKeyMetadata.sort(
      (a, b) => a.CreateDate.localeCompare(b.CreateDate),
    );
    // IAM allows two keys per user: make room for the new one.
    while (stale.length >= 2) {
      const oldest = stale.shift();
      aws([
        'iam',
        'delete-access-key',
        '--user-name',
        out.SmtpUser,
        '--access-key-id',
        oldest.AccessKeyId,
      ]);
    }
    created = aws(['iam', 'create-access-key', '--user-name', out.SmtpUser]).AccessKey;
    settings = {
      SMTP_HOST: `email-smtp.${REGION}.amazonaws.com`,
      SMTP_PORT: '587',
      SMTP_USER: created.AccessKeyId,
      SMTP_PASS: sesSmtpPassword(created.SecretAccessKey, REGION),
      SMTP_FROM: `SOLSTICE <${out.MailFrom}>`,
      EMAIL_DOMAINS: process.env.EMAIL_DOMAINS,
    };
  } else {
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'])
      if (!process.env[key]) throw new Error(`Set ${key} (in .env or the environment) first.`);
    settings = Object.fromEntries(
      [
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_SECURE',
        'SMTP_USER',
        'SMTP_PASS',
        'SMTP_FROM',
        'EMAIL_DOMAINS',
      ].map((key) => [key, process.env[key]]),
    );
  }

  try {
    if (ses) await checkSes(settings);
    await sendMailSettings(out, settings);
  } catch (error) {
    if (created)
      aws(
        [
          'iam',
          'delete-access-key',
          '--user-name',
          out.SmtpUser,
          '--access-key-id',
          created.AccessKeyId,
        ],
        {
          quiet: true,
        },
      );
    throw error;
  }
  for (const key of stale)
    aws([
      'iam',
      'delete-access-key',
      '--user-name',
      out.SmtpUser,
      '--access-key-id',
      key.AccessKeyId,
    ]);
  if (ses && !aws(['sesv2', 'get-account']).ProductionAccessEnabled)
    console.log(
      '\nSES is still in its sandbox: it only delivers to addresses verified in SES, 200 a day.\n' +
        'Ask AWS for production access (SES console → Account dashboard) so players get their codes.',
    );
}

/** The SES SMTP password for an IAM secret key (AWS's documented SigV4 derivation). */
function sesSmtpPassword(secret, region) {
  let key = Buffer.from(`AWS4${secret}`, 'utf8');
  for (const part of ['11111111', region, 'ses', 'aws4_request', 'SendRawEmail'])
    key = createHmac('sha256', key).update(part).digest();
  return Buffer.concat([Buffer.from([0x04]), key]).toString('base64');
}

/** Sends one message to SES's mailbox simulator, which accepts mail even in the sandbox. */
async function checkSes(settings) {
  const { mailerFromEnv } = await import('../server/mail.ts');
  const mailer = mailerFromEnv(settings);
  console.log(`Checking the new SES key with ${settings.SMTP_FROM}…`);
  // A new IAM key takes a few seconds to reach SES.
  for (let attempt = 1; ; attempt++) {
    try {
      await mailer.send({
        to: 'success@simulator.amazonses.com',
        subject: 'SOLSTICE mail check',
        text: 'deploy:mail checking the SES settings.',
        html: '<p>deploy:mail checking the SES settings.</p>',
      });
      return;
    } catch (error) {
      if (attempt >= 12 || error?.code !== 535) throw error;
      await sleep(5000);
    }
  }
}

async function sendMailSettings(out, settings) {
  const lines = Object.entries(settings)
    .filter(([, value]) => value)
    .map(([key, value]) => {
      if (/[\r\n]/.test(value)) throw new Error(`${key} cannot contain a line break.`);
      // systemd EnvironmentFile: double quotes keep spaces; escape what is special inside them.
      return `${key}="${value.replace(/[\\"$`]/g, '\\$&')}"`;
    });
  const file = Buffer.from(lines.join('\n') + '\n').toString('base64');
  const dropIn = Buffer.from('[Service]\nEnvironmentFile=-/etc/solstice/mail.env\n').toString(
    'base64',
  );
  const commands = [
    'set -eu',
    'umask 077',
    `echo '${file}' | base64 -d >/tmp/solstice-mail.env`,
    'install -m 640 -o root -g solstice /tmp/solstice-mail.env /etc/solstice/mail.env',
    'rm -f /tmp/solstice-mail.env',
    'mkdir -p /etc/systemd/system/solstice.service.d',
    `echo '${dropIn}' | base64 -d >/etc/systemd/system/solstice.service.d/mail.conf`,
    'chmod 644 /etc/systemd/system/solstice.service.d/mail.conf',
    'systemctl daemon-reload',
    'systemctl restart solstice',
    'for i in $(seq 30); do curl -fsS http://127.0.0.1:8787/health >/dev/null 2>&1 && break; sleep 1; done',
    "journalctl -u solstice -n 20 --no-pager | grep -E 'Sign-in codes|SMTP' | tail -1",
  ];
  console.log(`Sending mail settings for ${settings.SMTP_USER} via ${settings.SMTP_HOST}…`);
  await waitForAgent(out.InstanceId);
  const sent = aws([
    'ssm',
    'send-command',
    '--instance-ids',
    out.InstanceId,
    '--document-name',
    'AWS-RunShellScript',
    '--comment',
    'SOLSTICE mail settings',
    '--parameters',
    JSON.stringify({ commands }),
  ]).Command.CommandId;
  const result = await waitForCommand(sent, out.InstanceId);
  process.stdout.write(result.StandardOutputContent ?? '');
  if (result.Status !== 'Success') {
    process.stderr.write(result.StandardErrorContent ?? '');
    throw new Error(`Could not set the mail settings (${result.Status}).`);
  }
  console.log('Mail settings are on the server, and the game server has restarted.');
}

/**
 * Gives the live server's admin side a new password and prints it here, for the first sign-in
 * or a lost password. The password is made and hashed on this machine: only its hash goes
 * through Systems Manager to the server. Every admin sign-in ends.
 */
async function admin() {
  // A CI log would show the password to anyone who can read the run.
  if (process.env.CI || process.env.GITHUB_ACTIONS)
    throw new Error('Run `npm run deploy:admin` from your own machine, not in CI.');
  const out = outputs();
  const { hashPassword } = await import('../server/auth.ts');
  const { generatedPassword } = await import('../server/admin.ts');
  const password = generatedPassword();
  const hash = await hashPassword(password);
  const commands = [
    'set -eu',
    'cd /opt/solstice/current',
    "test -f server/admin-password.ts || { echo 'The live release has no admin side yet: run npm run deploy first.' >&2; exit 1; }",
    "DATABASE=$(sed -n 's/^DATABASE=//p' /etc/solstice/solstice.env)",
    `runuser -u solstice -- env DATABASE="$DATABASE" ADMIN_HASH='${hash}' /opt/node/bin/node server/admin-password.ts`,
  ];
  console.log('Setting a new admin password on the server…');
  await waitForAgent(out.InstanceId);
  const sent = aws([
    'ssm',
    'send-command',
    '--instance-ids',
    out.InstanceId,
    '--document-name',
    'AWS-RunShellScript',
    '--comment',
    'SOLSTICE admin password',
    '--parameters',
    JSON.stringify({ commands }),
  ]).Command.CommandId;
  const result = await waitForCommand(sent, out.InstanceId);
  process.stdout.write(result.StandardOutputContent ?? '');
  if (result.Status !== 'Success') {
    process.stderr.write(result.StandardErrorContent ?? '');
    throw new Error(`Could not set the admin password (${result.Status}).`);
  }
  console.log(`\nAdmin password: ${password}`);
  console.log(`Sign in at ${out.Url}/admin/login and choose your own.`);
}

const command = process.argv[2];
const run = { infra, release, status, mail, admin }[command];
if (!run) {
  console.error('Usage: node scripts/deploy-aws.mjs infra|release|status|mail|admin');
  process.exit(1);
}
try {
  await run();
} catch (error) {
  console.error(`\n${error.message}`);
  if (error.stderr) console.error(error.stderr);
  process.exit(1);
}
