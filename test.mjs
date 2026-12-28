import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { probe } from './plugin/discovery.js';
const source = fs
  .readdirSync('plugin')
  .map((name) => fs.readFileSync('plugin/' + name, 'utf8'))
  .join('\n');
let verificationUrl = 'https://account.qwencloud.com/test';
let partial = false;
let version = '1.10.0',
  available = '1.10.0',
  checks = 0,
  updates = 0,
  updateFail = false;
let tick,
  options,
  empty = false,
  requests = 0,
  model,
  scheduled,
  installed = false,
  session = false,
  offline = false,
  fail = true,
  usage = 20.76,
  installs = 0;
const json = (obj, exitCode = 0) => ({ exitCode, stdout: JSON.stringify(obj) });
const runner = {
  async run(cmd, a) {
    assert.equal(cmd, 'node');
    if (a[0] === '-e') return json({ cli: installed ? 'cli' : null, npm: 'npm', prefix: 'test' });
    if (a[1] === '--version') return { exitCode: 0, stdout: version };
    if (a[1] === 'view') {
      checks++;
      return json(available);
    }
    if (a[1] === 'install' && installed) {
      assert.equal(a.at(-1), '@qwencloud/qwencloud-cli@latest');
      updates++;
      if (updateFail) return { exitCode: 1 };
      version = available;
      return { exitCode: 0 };
    }
    if (a[0] === 'npm') {
      assert.deepEqual(a.slice(1), [
        'install',
        '--global',
        '--prefix',
        'test',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--registry=https://registry.npmjs.org/',
        '--prefer-online',
        '@qwencloud/qwencloud-cli@latest',
      ]);
      installs++;
      installed = !fail;
      return json({}, fail ? 1 : 0);
    }
    if (a[2] === 'status') return json({ authenticated: session }, session ? 0 : 2);
    if (a[2] === 'login') {
      if (a[3] === '--init-only')
        return json({ events: [{ event: 'device_code', verification_url: verificationUrl }] });
      session = true;
      return json({ events: [{ authenticated: true, event: 'success' }] });
    }
    requests++;
    if (offline) throw Error();
    if (empty) return json({ individual: {}, team: {} });
    return session
      ? json({
          partial,
          individual: { monthlyCredits: { usedPct: usage, resetTime: '2027-01-06T16:00:00Z' } },
        })
      : json({}, 2);
  },
};
const item = {
  update(m) {
    model = m;
  },
};
const ui = new Proxy({}, { get: (_, type) => (props, children) => ({ type, props, children }) });
const manifest = JSON.parse(fs.readFileSync('plugin/plugin.json', 'utf8'));
globalThis.mockOctopus = {
  process: runner,
  indicators: {
    create(id) {
      assert.equal(id, manifest.contributes.indicators[0].id);
      return item;
    },
  },
  ui,
  shell: { open: async (u) => assert.equal(u, 'https://account.qwencloud.com/test') },
  scheduler: {
    every: (t, f, opts) => {
      tick = t;
      options = opts;
      scheduled = f;
    },
  },
};
const sdk = 'export const {process,indicators,ui,shell,scheduler}=globalThis.mockOctopus';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'octopus')
      return { url: 'data:text/javascript,' + encodeURIComponent(sdk), shortCircuit: true };
    return next(specifier, context);
  },
});
const { activate } = await import('./plugin/main.js');
const { limits } = await import('./plugin/usage.js');
const paths = JSON.parse(execFileSync(process.execPath, ['-e', probe]));
console.log('CLI found:', !!paths.cli, 'npm found:', !!paths.npm);
const button = () => item.popover.render().children.find((c) => c.type === 'button')?.props;
const render = () => JSON.stringify(item.popover.render());
activate({ subscriptions: [] });
await new Promise((r) => setImmediate(r));
assert.equal(installs, 0);
assert.match(button().label, /Install/);
await button().onClick();
assert.match(render(), /Could not install/);
fail = false;
const click = button().onClick;
await Promise.all([click(), click()]);
assert.equal(installs, 2);
assert.match(button().label, /Sign in/);
verificationUrl = 'https://account.qwencloud.com.example.org/login';
await button().onClick();
assert.match(render(), /Unrecognized sign-in/);
assert.equal(session, false);
verificationUrl = 'https://account.qwencloud.com/test';
await button().onClick();
assert.equal(button(), undefined);
assert.match(render(), /79.24/);
assert.match(render(), /0.2076/);
assert.match(render(), /Resets Jan [67] at/);
for (usage of [0, 75, 90, 100]) {
  await scheduled();
  assert.equal(model.value, usage / 100);
  assert.equal(model.level, usage >= 90 ? 'danger' : usage >= 75 ? 'warning' : 'default');
}
partial = true;
await scheduled();
assert.match(render(), /Some usage data/);
partial = false;
offline = true;
await scheduled();
assert.match(render(), /Last successful sync/);
assert.equal(button(), undefined);
offline = false;
await scheduled();
empty = true;
await scheduled();
console.log('Empty result shows previous usage:', render().includes('progress'));
assert.equal(render().includes('progress'), false);
assert.equal(model.value, null);
empty = false;
const before = requests;
await Promise.all([scheduled(), scheduled()]);
assert.equal(requests, before + 1);
let now = Date.now();
Date.now = () => now;
async function advance(h) {
  now += h * 3600000;
  await scheduled();
  await new Promise((r) => setImmediate(r));
}
await advance(11);
assert.equal(checks, 1);
assert.equal(button(), undefined);
assert.doesNotMatch(render(), /Check for updates|Checking version/);
assert.match(render(), /CLI 1.10.0/);
assert.equal(item.popover.render().children.at(-1).type, 'row');
available = '1.9.9';
await advance(2);
assert.equal(button(), undefined);
available = '2.0.0-beta.1';
await advance(13);
assert.equal(button(), undefined);
available = '1.11.0';
await advance(1.1);
assert.equal(button().label, 'Update CLI to 1.11.0');
assert.equal(updates, 0);
updateFail = true;
await button().onClick();
assert.equal(updates, 1);
assert.match(render(), /Could not verify/);
assert.match(render(), /progress/);
await advance(1.1);
updateFail = false;
const update = button().onClick;
await Promise.all([update(), update()]);
assert.equal(updates, 2);
assert.equal(version, '1.11.0');
assert.equal(button(), undefined);
available = '1.12.0';
await advance(13);
version = '1.13.0';
await button().onClick();
assert.equal(updates, 2);
assert.equal(button(), undefined);
session = false;
await scheduled();
assert.match(button().label, /Sign in/);
assert.doesNotMatch(render(), /progress/);

assert.equal(tick, 60000);
assert.deepEqual(options, { whenVisible: true, runOnWake: true });
assert.deepEqual(limits({ team: { seatSummaries: [{ seatType: 'Pro', remainingPct: 25 }] } }), [
  { label: 'Team · Pro', used: 75, reset: '' },
]);
assert.deepEqual(limits({ individual: { monthlyCredits: { usedPct: 120 } } }), []);
assert.deepEqual(
  limits({
    data: {
      individual: { weeklyCredits: { remainingPct: 0 } },
      team: { seatSummaries: [{ usedPct: 0 }] },
    },
  }).map((row) => row.used),
  [100, 0],
);
assert.equal(
  limits({ individual: { tiers: [{ tier: 'Plus', windowType: 'Monthly', usedPct: 50 }] } })[0]
    .label,
  'Personal · Plus · Monthly',
);
console.log('Plugin tests passed');
import path from 'node:path';
import vm from 'node:vm';
assert.doesNotMatch(source, /[а-яё]|\bWindows\b|PowerShell|1\.10\.0/iu);
function simulate(platform, base, globalPrefix, installedPrefix, locked = false, debian = false) {
  const win = platform === 'win32',
    p = win ? path.win32 : path.posix;
  const home = win ? 'C:\\Test User' : '/home/test user';
  const bin = win ? base : p.join(base, 'bin');
  const root = (d) => p.join(d, win ? 'node_modules' : 'lib/node_modules');
  const npm = debian
    ? '/usr/share/nodejs/npm/bin/npm-cli.js'
    : p.join(root(base), 'npm/bin/npm-cli.js');
  const cli = installedPrefix
    ? p.join(root(installedPrefix), '@qwencloud/qwencloud-cli/dist/bin/qwencloud.js')
    : null;
  const files = new Map();
  if (!debian)
    files.set(p.join(root(base), 'npm/package.json'), {
      name: 'npm',
      bin: { npm: 'bin/npm-cli.js' },
    });
  if (cli)
    files.set(p.join(root(installedPrefix), '@qwencloud/qwencloud-cli/package.json'), {
      name: '@qwencloud/qwencloud-cli',
      bin: { qwencloud: 'dist/bin/qwencloud.js' },
    });
  const mods = {
    'node:path': p,
    'node:os': { homedir: () => home },
    'node:child_process': { execFileSync: () => globalPrefix },
    'node:fs': {
      readFileSync: (f) => JSON.stringify(files.get(f)),
      existsSync: () => true,
      constants: { W_OK: 2 },
      accessSync: (f) => {
        if (locked && f.startsWith(globalPrefix)) throw Error();
      },
      realpathSync: (f) => {
        if (debian && f === '/usr/bin/npm') return npm;
        throw Error();
      },
      statSync: (f) => ({ isFile: () => [npm, cli].includes(f) }),
    },
  };
  let result;
  vm.runInNewContext(probe, {
    require: (k) => mods[k],
    process: { platform, env: { PATH: bin }, execPath: p.join(bin, 'node') },
    console: { log: (v) => (result = JSON.parse(v)) },
  });
  assert.deepEqual(result, {
    cli,
    npm,
    prefix: locked ? p.join(home, '.local') : installedPrefix || globalPrefix,
  });
}
simulate('win32', 'C:\\Program Files\\nodejs', 'D:\\Custom npm', 'D:\\Custom npm');
simulate('darwin', '/opt/homebrew', '/opt/homebrew', '/opt/homebrew');
simulate('darwin', '/usr/local', '/usr/local', null, true);
simulate('linux', '/usr', '/usr', '/home/test user/.local', true, true);
simulate('linux', '/usr', '/usr', '/usr', true, true);
simulate(
  'linux',
  '/home/test user/.nvm/versions/node/v22',
  '/home/test user/.npm-global',
  '/home/test user/.npm-global',
);
console.log('Platform simulations passed');
if (paths.cli)
  console.log(
    'Local CLI version',
    execFileSync(process.execPath, [paths.cli, '--version'], { encoding: 'utf8' }).trim(),
  );
