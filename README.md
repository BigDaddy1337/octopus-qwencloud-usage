# QwenCloud Usage

An unofficial [Octopus](https://github.com/AIDotNet/Octopus) desktop plugin for checking QwenCloud Token Plan usage through the official [QwenCloud CLI](https://github.com/QwenCloud/qwencloud-cli). The **Q** indicator shows the highest percentage used across the available windows. Open it for progress bars, remaining percentages, and local reset times when available.

## Setup

1. Install a current Node.js LTS release with npm. Octopus must be able to find `node` on PATH. Restart Octopus if you just installed Node.js.
2. In **Settings → Plugins → Install from file**, select the `.octoplugin` package. This build requires Octopus Plugin Engine 2.7.0 or later.
3. Open **Q**. If needed, click **Install latest QwenCloud CLI**. To install manually, run `npm install -g @qwencloud/qwencloud-cli@latest` and click **Refresh**.
4. Click **Sign in to QwenCloud** and finish in your browser within two minutes. The plugin reuses any existing CLI session.

## What runs on your machine

- **Run Node.js** lets the plugin detect npm and the CLI, run CLI commands, and manage the npm package. This is a powerful permission. Review the source and use a trusted Node.js environment.
- **Open browser links** lets the plugin open HTTPS sign-in URLs on the QwenCloud hosts listed in plugin.json. The CLI manages credentials. The plugin does not persist credentials or usage history.
- When active, the plugin runs `qwencloud subscription tokenplan status --format json` through Node.js. Octopus schedules checks at one-minute intervals while visible and on wake. Use **Refresh** for an immediate check.
- The plugin checks the public npm registry for CLI updates on activation with an installed CLI and approximately every 12 hours thereafter. Failed version checks retry after an hour. Installation and updates require a click. Both request the npm latest tag and disable package lifecycle scripts.
- Installation can change the global CLI used by other applications. If the global location is read-only, the plugin tries a per-user location. That location may be outside your terminal's PATH.

## Troubleshooting

If sign-in fails, run `qwencloud auth login` in a terminal where the CLI is available and click **Refresh**. If usage is missing, check the active account and plan with `qwencloud auth status` and `qwencloud subscription tokenplan status`. Do not post private account information in bug reports.

Disabling or removing this plugin leaves the CLI and its session in place. Running `qwencloud auth logout` signs out the shared CLI session for other tools as well.

## Development

Run `node test.mjs` from the repository root with Node.js 22.15+ or 24+. The tests load the plugin with a mock Octopus SDK and simulated responses. Local discovery checks npm's prefix and the CLI version if installed. The tests do not install packages or sign in.

For live development, set `OCTOPUS_DEV_PLUGINS` to the absolute path of the `plugin` directory before starting Octopus. To package the plugin, zip the contents of that directory with `plugin.json` at the archive root and rename the ZIP to `bigdaddy1337.qwencloud-usage-0.7.0.octoplugin`.

## Preview status

The original setup flow was tested on Windows. macOS and Linux package discovery and team quota parsing have automated tests with simulated data. End-to-end testing on those platforms and with a real team subscription is pending.
