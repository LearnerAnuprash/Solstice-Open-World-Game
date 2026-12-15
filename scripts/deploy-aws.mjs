// Deploys SOLSTICE to AWS: one ARM server behind CloudFront (deploy/aws/solstice.yaml).
//
//   npm run deploy:infra [-- --instance-type t4g.medium]   create or update the stack
//   npm run deploy                                           build and ship a release
//   npm run deploy:status                                    show the address and health
//
// Uses the AWS CLI with AWS_PROFILE (default "solstice", or the AWS_ACCESS_KEY_ID credentials
// when those are set, as in GitHub Actions) and SOLSTICE_REGION (default ap-southeast-2).
// Set GOOGLE_CLIENT_ID when deploying to turn on Google sign-in.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STACK = process.env.SOLSTICE_STACK ?? 'solstice';
const REGION = process.env.SOLSTICE_REGION ?? 'ap-southeast-2';
const PROFILE = process.env.AWS_PROFILE ?? (process.env.AWS_ACCESS_KEY_ID ? '' : 'solstice');
const TEMPLATE = 'deploy/aws/solstice.yaml';
const UBUNTU = '/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id';

function aws(args, { json = true, quiet = false, stream = false } = {}) {
  const full = [...args, '--region', REGION, ...(PROFILE ? ['--profile', PROFILE] : [])];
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

const command = process.argv[2];
const run = { infra, release, status }[command];
if (!run) {
  console.error('Usage: node scripts/deploy-aws.mjs infra|release|status');
  process.exit(1);
}
try {
  await run();
} catch (error) {
  console.error(`\n${error.message}`);
  if (error.stderr) console.error(error.stderr);
  process.exit(1);
}
