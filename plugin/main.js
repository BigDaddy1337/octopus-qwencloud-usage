import { indicators, process as runner, scheduler, shell, ui } from 'octopus';

import { probe } from './discovery.js';
import { limits, quotaRow, clock, note, pct, tone } from './usage.js';

const pkg = '@qwencloud/qwencloud-cli@latest';
const run = (args, timeoutMs = 45000) => runner.run('node', args, { timeoutMs });
const stable = (s) =>
  typeof s === 'string' && /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/.test(s);
function newer(a, b) {
  if (!stable(a) || !stable(b)) return false;
  const x = a.split('.'),
    y = b.split('.');
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return Number(x[i]) > Number(y[i]);
  return false;
}
const registry = '--registry=https://registry.npmjs.org/';
const readVersion = async (cli) => {
  const r = await run([cli, '--version'], 15000);
  const version = r.stdout.trim().replace(/^v/, '');
  if (r.exitCode || !stable(version)) throw new Error('version');
  return version;
};

export function activate(ctx) {
  const item = indicators.create('bigdaddy1337.qwencloud-usage.quota');
  let partial = false;
  let rows = [],
    error = '',
    busy = false,
    time = '';
  let phase = '',
    step = 'check',
    cli,
    npm,
    prefix;
  const allowedHosts = [
    't.qwencloud.com',
    'home.qwencloud.com',
    'www.qwencloud.com',
    'account.qwencloud.com',
    'auth.qwencloud.com',
    'qwencloud.com',
  ];
  const fallback = 'Run qwencloud auth login in a terminal, then click Refresh.';
  async function auth(flag) {
    const extra = flag === '--complete' ? ['--timeout', '120'] : [];
    const r = await run(
      [cli, 'auth', 'login', flag, ...extra, '--format', 'json'],
      flag === '--complete' ? 160000 : 60000,
    );
    if (!r.stdout?.trim()) throw new Error('CLI');
    const events = JSON.parse(r.stdout).events;
    if (!Array.isArray(events) || !events.length) throw new Error('CLI');
    return events[events.length - 1];
  }
  async function login() {
    if (busy || step !== 'login') return;
    busy = true;
    phase = 'Getting sign-in link…';
    error = '';
    draw();
    let ok = false;
    try {
      let event = await auth('--init-only');
      if (event.event === 'device_code') {
        const url = event.verification_url;
        const match = typeof url === 'string' && /^https:\/\/([a-z0-9.-]+)\//i.exec(url);
        if (!match || !allowedHosts.includes(match[1].toLowerCase())) {
          error = 'Unrecognized sign-in address. ' + fallback;
          return;
        }
        try {
          await shell.open(url);
        } catch {
          error = 'Could not open your browser. ' + fallback;
          return;
        }
        phase = 'Use your browser to confirm sign-in within two minutes.';
        draw();
        event = await auth('--complete');
      }
      ok =
        event.authenticated === true && ['already_authenticated', 'success'].includes(event.event);
      if (!ok) error = 'Sign-in was not confirmed. Try again. ' + fallback;
      else {
        rows = [];
        time = '';
        step = 'ready';
      }
    } catch {
      error = 'Sign-in failed. Check your Node.js and QwenCloud CLI installations. ' + fallback;
    } finally {
      busy = false;
      phase = '';
      if (ok) await refresh();
      else draw();
    }
  }
  function draw() {
    const top = rows.slice().sort((a, b) => b.used - a.used)[0];
    let text = 'Q';
    if (step !== 'install' && step !== 'login') {
      if (error) text = 'Q !';
      else if (top) text = 'Q ' + pct(top.used);
      else text = 'Q …';
    }
    const label = top ? top.label + ' · ' + pct(top.used) : 'No data';
    item.update({
      visible: true,
      text,
      tooltip:
        'QwenCloud · ' +
        (phase ||
          error ||
          (step === 'install' ? 'Install CLI' : step === 'login' ? 'Sign in' : label)),
      value: error || !top ? null : top.used / 100,
      level: error ? 'warning' : tone(top?.used) || 'default',
    });
  }

  let current = '',
    latest = '',
    checking = false,
    updating = false,
    message = '',
    nextCheck = 0;
  async function checkVersion() {
    if (!cli || busy || checking || updating || Date.now() < nextCheck) return;
    checking = true;
    message = '';
    latest = '';
    draw();
    try {
      current = await readVersion(cli);
      if (!npm) {
        nextCheck = Date.now() + 12 * 3600000;
        return;
      }
      const r = await run(
        [
          npm,
          'view',
          pkg,
          'version',
          '--json',
          registry,
          '--fetch-retries=0',
          '--fetch-timeout=12000',
          '--prefer-online',
          '--no-update-notifier',
        ],
        20000,
      );
      const result = JSON.parse(r.stdout);
      if (r.exitCode || !stable(result)) throw new Error('registry');
      latest = result;
      nextCheck = Date.now() + 12 * 3600000;
    } catch {
      nextCheck = Date.now() + 3600000;
    } finally {
      checking = false;
      draw();
    }
  }
  async function updateCli() {
    if (busy || checking || updating || !npm || !cli || !newer(latest, current)) return;
    const target = latest;
    updating = busy = true;
    message = '';
    draw();
    try {
      current = await readVersion(cli);
      if (newer(target, current)) {
        await installLatest();
        current = await readVersion(cli);
        if (current !== target && !newer(current, target)) throw new Error('verify');
      }
    } catch {
      message = 'Could not verify the update. Checking again in an hour.';
      latest = '';
      nextCheck = Date.now() + 3600000;
    } finally {
      updating = busy = false;
      await refresh();
    }
  }
  async function locate() {
    const r = await run(['-e', probe], 10000);
    if (r.exitCode !== 0) throw new Error('node');
    const paths = JSON.parse(r.stdout);
    cli = paths.cli;
    npm = paths.npm;
    prefix = paths.prefix;
    if (!cli) {
      current = latest = message = '';
      nextCheck = 0;
      step = 'install';
      rows = [];
      time = '';
    }
    return !!cli;
  }
  async function installLatest() {
    const r = await run(
      [
        npm,
        'install',
        '--global',
        '--prefix',
        prefix,
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        registry,
        '--prefer-online',
        pkg,
      ],
      180000,
    );
    if (r.exitCode || !(await locate())) throw new Error('install');
  }
  async function install() {
    if (busy || step !== 'install' || !npm) return;
    busy = true;
    phase = 'Installing QwenCloud CLI…';
    error = '';
    draw();
    let ok = false;
    try {
      if (!(await locate()) && npm) {
        await installLatest();
      }
      ok = !!cli;
    } catch {
      error = 'Could not install the CLI. Check your connection or try the command below.';
    } finally {
      phase = '';
      busy = false;
      if (ok) {
        step = 'check';
        await refresh();
      } else draw();
    }
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    error = '';
    draw();
    try {
      if (!cli && !(await locate())) return;
      if (step === 'install') step = 'check';
      const r = await run([cli, 'subscription', 'tokenplan', 'status', '--format', 'json']);
      const response = r.exitCode === 0 ? JSON.parse(r.stdout) : null;
      const data = response?.data ?? response;
      const next = limits(data);
      if (!next.length) {
        // A successful empty response may belong to a different account.
        if (r.exitCode === 0) {
          rows = [];
          time = '';
        }
        if (/MODULE_NOT_FOUND/.test(r.stderr || '') && !(await locate())) return;
        const status = await run([cli, 'auth', 'status', '--format', 'json']);
        let info = {};
        try {
          info = JSON.parse(status.stdout || '{}');
        } catch {
          /* CLI may write only stderr. */
        }
        const valid =
          info?.authenticated ?? info?.data?.authenticated ?? info?.events?.[0]?.authenticated;
        if (
          valid === false ||
          (valid !== true && status.exitCode === 2) ||
          (valid !== true &&
            /AUTH_REQUIRED|NOT_AUTHENTICATED|not authenticated|auth login/i.test(
              [r.stdout, r.stderr, status.stderr].join(' '),
            ))
        ) {
          step = 'login';
          rows = [];
          time = '';
          return;
        }
        if (valid === true) step = 'ready';
        error =
          r.exitCode === 0
            ? 'No usage data. Check your subscription.'
            : 'Could not load usage. Try again.';
        return;
      }
      step = 'ready';
      partial = [data, data.individual, data.team].some(
        (section) =>
          section?.partial === true ||
          section?.completeness === 'partial' ||
          section?.diagnostics?.length > 0,
      );
      rows = next;
      time = clock(new Date());
    } catch {
      error = cli
        ? 'The CLI did not respond. Check your connection and try again.'
        : 'Install Node.js with npm and restart Octopus.';
    } finally {
      busy = false;
      draw();
      void checkVersion();
    }
  }
  item.popover = {
    render: () => {
      const head = [ui.text('QwenCloud · Token Plan', { variant: 'heading', grow: 1 })];
      if (!busy)
        head.push(
          ui.iconButton({ icon: 'lucide:refresh-cw', tooltip: 'Refresh', onClick: refresh }),
        );
      const body = [ui.row({ align: 'center', gap: 1 }, head)];
      if (error) body.push(ui.text(error, { color: 'warning', variant: 'caption' }));
      if (phase) body.push(note(phase));
      else if (busy && !updating && !rows.length) body.push(note('Checking usage…'));
      else if (!busy && step === 'install') {
        body.push(ui.text('Step 1 of 2 · Install QwenCloud CLI'));
        body.push(note('QwenCloud CLI is required to sign in and check usage.'));
        if (!npm) body.push(note('Install Node.js with npm and restart Octopus.'));
        else {
          body.push(
            ui.button({
              label: 'Install latest QwenCloud CLI',
              onClick: install,
              variant: 'secondary',
            }),
          );
          body.push(note('Or run this in a terminal, then click Refresh'));
          body.push(ui.text('npm install -g ' + pkg, { variant: 'caption' }));
        }
      } else if (!busy && step === 'login') {
        body.push(ui.text('Step 2 of 2 · Sign in to QwenCloud'));
        body.push(
          note('The CLI is installed. Sign in through your browser to see your usage here.'),
        );
        body.push(
          ui.button({ label: 'Sign in to QwenCloud', onClick: login, variant: 'secondary' }),
        );
      }
      if (partial && rows.length) body.push(note('Some usage data is unavailable.'));
      for (const row of rows) body.push(ui.divider(), quotaRow(row));
      if (time) {
        const stamp = (error ? 'Last successful sync · ' : 'Updated at ') + time;
        const footer = [
          ui.text(stamp, { variant: 'caption', color: 'muted', grow: 1, tooltip: 'Local time' }),
        ];
        if (current)
          footer.push(
            ui.text('CLI ' + current, {
              variant: 'caption',
              color: 'muted',
              tooltip: 'QwenCloud CLI version',
            }),
          );
        body.push(ui.divider(), ui.row({ align: 'center', gap: 1 }, footer));
      }
      if (cli && npm && !phase) {
        if (updating) body.push(note('Updating CLI…'));
        else if (!busy && !checking && newer(latest, current)) {
          body.push(
            ui.button({
              label: 'Update CLI to ' + latest,
              variant: 'secondary',
              size: 'sm',
              onClick: updateCli,
            }),
          );
        }
        if (message) body.push(note(message));
      }
      return ui.column({ width: 380, gap: 2 }, body);
    },
  };
  ctx.subscriptions.push(
    item,
    scheduler.every(60000, refresh, { whenVisible: true, runOnWake: true }),
  );
  void refresh();
}
