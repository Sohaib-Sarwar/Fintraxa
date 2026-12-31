/**
 * One forwarded price email → shared fund prices (index.ts has already checked that the owner's script sent it).
 * Order: known sender → really from that manager → its layout → recent dates → not an impossible jump → save.
 * Saves through market_refresh_save, like every refresh: held funds only, no duplicates, snapshots marked.
 * Plain JS, shared with the Node tests (scripts/psx/price-email.test.mjs).
 */
import { SENDERS, norm } from './parsers.js';
import { plausibleNav } from '../_shared/navRules.js';

const DAY = 86_400_000;
const PKT = 5 * 3_600_000;
const addressOf = (from) => (String(from ?? '').match(/<([^<>]+)>\s*$/)?.[1] ?? String(from ?? '')).trim().toLowerCase();

/**
 * Did Google itself confirm the manager's own DKIM signature (which survives forwarding)? Only the newest
 * Authentication-Results counts, the one the receiving Gmail wrote; older ones could be forged. Nothing else counts:
 * a From address is free text, SPF names the forwarder, and anyone can seal an ARC chain that claims another domain.
 * Quoted text and comments go first, so an address cannot smuggle in a "dkim=pass".
 */
export function authentic(header, domains) {
  const h = String(header ?? '').toLowerCase().replace(/"[^"]*"?/g, '').replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim();
  const [server, ...results] = h.split(';').map((x) => x.trim());
  if (server !== 'mx.google.com') return false;
  return results.some((r) => {
    const signer = r.match(/^dkim=pass (?:.* )?header\.i=([^ ]+)/)?.[1];
    const domain = signer?.slice(signer.lastIndexOf('@') + 1);
    return !!domain && domains.some((d) => domain === d || domain.endsWith(`.${d}`));
  });
}

export async function handleEmail({ mail, admin, now = () => Date.now(), dry = false }) {
  const from = addressOf(mail.from);
  const def = Object.hasOwn(SENDERS, from) ? SENDERS[from] : null;
  if (!def) return { status: 'ignored', reason: 'Not a price sender.' };
  const subject = String(mail.subject ?? '').trim();
  if (!def.subject.test(subject)) return { status: 'ignored', reason: 'Not a price email.' };
  if (!authentic(mail.auth, def.domains)) return { status: 'refused', amc: def.amc, reason: 'Google did not confirm the sender.' };

  let read;
  try { read = def.parse({ rows: mail.rows, subject, notes: mail.notes }); } catch (e) { return { status: 'layout', amc: def.amc, reason: e.message }; }
  if (read.length < def.min) return { status: 'layout', amc: def.amc, reason: `Only ${read.length} funds could be read.` };

  const { data: targets, error } = await admin.rpc('market_refresh_targets', { p_user: null });
  if (error) throw error;
  const held = (targets?.funds ?? []).filter((f) => f.amc_name === def.amc);
  const today = Date.parse(new Date(now() + PKT).toISOString().slice(0, 10));
  const report = []; const save = [];
  let stored = [];
  if (held.length) {
    const { data, error: hErr } = await admin.from('mf_nav_history').select('fund_id, price, nav_date').in('fund_id', held.map((f) => f.id))
      .is('user_id', null).gte('nav_date', new Date(today - 25 * DAY).toISOString().slice(0, 10)).order('nav_date', { ascending: false }).limit(1000);
    if (hErr) throw hErr;
    stored = data ?? [];
  }
  for (const f of held) {
    const hits = read.filter((r) => norm(r.name) === norm(f.name));
    const add = (result, r) => report.push({ fund: f.name, result, ...(r ? { nav_date: r.nav_date, price: r.price } : {}) });
    if (hits.length !== 1) { add(hits.length ? 'ambiguous' : 'missing'); continue; }
    const r = hits[0];
    const age = (today - Date.parse(r.nav_date)) / DAY;
    if (age > 10 || age < -5) { add('date', r); continue; }
    const mine = stored.filter((s) => s.fund_id === f.id);
    const same = mine.filter((s) => s.nav_date === r.nav_date);
    if (same.some((s) => Math.abs(Number(s.price) - r.price) < 0.00005)) { add('already', r); continue; }
    if (same.length) { add('differs', r); continue; }
    const prev = mine.find((s) => s.nav_date < r.nav_date);
    if (prev && Date.parse(r.nav_date) - Date.parse(prev.nav_date) <= 10 * DAY
      && !plausibleNav(r.price, r.nav_date, { price: Number(prev.price), date: prev.nav_date }, f.category, f.name)) { add('jump', r); continue; }
    add('saved', r);
    save.push({ fund_id: f.id, nav_date: r.nav_date, price: r.price, kind: r.kind, source: 'amc', slug: `email:${def.domains[0]}` });
  }
  if (save.length && !dry) {
    const { error: sErr } = await admin.rpc('market_refresh_save', { p_user: null, p_psx: [], p_funds: save });
    if (sErr) throw sErr;
  }
  const problems = report.filter((r) => !['saved', 'already'].includes(r.result));
  return { status: problems.length ? 'check' : 'ok', dry, amc: def.amc, read: read.length, funds: report };
}
