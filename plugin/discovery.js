// Executed by Node via process.run. Resolve package entry points directly
// to avoid shell-specific wrappers.
export const probe = `const fs = require('node:fs'),
  path = require('node:path');
const home = require('node:os').homedir();
const win = process.platform === 'win32';
const bin = path.dirname(process.execPath);
const local = win
  ? path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm')
  : path.join(home, '.local');
const dirs = [
  ...new Set([
    bin,
    ...(process.env.PATH || '').split(path.delimiter).filter((p) => path.isAbsolute(p)),
  ]),
];
const root = (p) => path.join(p, win ? 'node_modules' : 'lib/node_modules');
const prefixes = dirs
  .filter((d) => win || path.basename(d) === 'bin')
  .map((d) => (win ? d : path.dirname(d)));
function entry(p, name, command) {
  const base = path.join(root(p), name);
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8'));
    const file = path.join(base, typeof meta.bin === 'string' ? meta.bin : meta.bin[command]);
    if (!file.startsWith(base + path.sep)) return;
    if (meta.name === name && fs.statSync(file).isFile()) return file;
  } catch {}
}
function npmPath() {
  for (const dir of dirs) {
    if (!win && path.basename(dir) !== 'bin') continue;
    const file = entry(win ? dir : path.dirname(dir), 'npm', 'npm');
    if (file) return file;
    // Distribution packages can link npm into /usr/bin from /usr/share.
    if (!win)
      try {
        const target = fs.realpathSync(path.join(dir, 'npm'));
        if (path.basename(target) === 'npm-cli.js') return target;
      } catch {}
  }
}
const npm = npmPath() || null;
let globalPrefix;
if (npm)
  try {
    const value = require('node:child_process')
      .execFileSync(process.execPath, [npm, 'prefix', '-g'], {
        encoding: 'utf8',
        timeout: 7000,
        windowsHide: true,
      })
      .trim();
    if (path.isAbsolute(value)) globalPrefix = value;
  } catch {}
function writable(dir) {
  while (!fs.existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
const canInstall = (p) => p && writable(root(p)) && writable(win ? p : path.join(p, 'bin'));
const candidates = [...new Set([local, globalPrefix, ...prefixes].filter(Boolean))];
let cli = null,
  prefix = canInstall(globalPrefix) ? globalPrefix : local;
for (const p of candidates) {
  const file = entry(p, '@qwencloud/qwencloud-cli', 'qwencloud');
  if (!file) continue;
  cli = file;
  prefix = canInstall(p) && writable(path.dirname(file)) ? p : local;
  break;
}
console.log(JSON.stringify({ prefix, npm, cli }));
`;
