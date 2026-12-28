import { ui } from 'octopus';

const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const pct = (n) => Math.round(n * 100) / 100 + '%';
export const tone = (n) => (n >= 90 ? 'danger' : n >= 75 ? 'warning' : undefined);
const pad = (n) => (n < 10 ? '0' + n : String(n));
export const clock = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
function resetText(d) {
  const month = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ][d.getMonth()];
  return 'Resets ' + month + ' ' + d.getDate() + ' at ' + clock(d);
}
export const note = (text) => ui.text(text, { variant: 'caption', color: 'muted' });
export function quotaRow(row) {
  const level = tone(row.used);
  return ui.column({ gap: 1 }, [
    ui.row({ align: 'center', gap: 1 }, [
      ui.text(row.label, { grow: 1, truncate: true }),
      ui.text(pct(row.used), { variant: 'heading', color: level || 'default' }),
    ]),
    ui.row({ align: 'center' }, [
      ui.progress({ value: row.used / 100, grow: 1, height: 8, level }),
    ]),
    ui.row({ align: 'center', gap: 1 }, [
      ui.text(pct(100 - row.used) + ' left', { grow: 1, variant: 'caption', color: 'secondary' }),
      note(row.reset),
    ]),
  ]);
}
export function limits(raw) {
  const data = raw?.data ?? raw;
  const rows = [];
  function add(label, w) {
    if (!w) return;
    const left = number(w.remainingPct);
    const used = number(w.usedPct) ?? (left === null ? null : 100 - left);
    if (used === null || used < 0 || used > 100) return;
    const date = new Date(w.resetTime || w.resetAt || '');
    const reset = Number.isFinite(date.getTime()) ? resetText(date) : '';
    rows.push({ label, used, reset });
  }
  const plan = data?.individual;
  add('Personal · Monthly usage', plan?.monthlyCredits);
  add('Personal · Weekly usage', plan?.weeklyCredits);
  if (!rows.length) {
    for (const tier of plan?.tiers ?? []) {
      const detail = [tier?.tier, tier?.windowType].filter(Boolean).join(' · ');
      add(detail ? 'Personal · ' + detail : 'Personal', tier);
    }
  }
  for (const seat of data?.team?.seatSummaries ?? [])
    add(seat?.seatType ? 'Team · ' + seat.seatType : 'Team', seat);
  return rows;
}
