// POST /.netlify/functions/crm  (owner) — Apollo is the CRM. Every Field Scout lead lands there.
// Uses APOLLO_API_KEY from Netlify env (must be a MASTER key: accounts/contacts/labels endpoints need it).
//
// ops:
//   push  {leads:[...]}  → find-or-create the Apollo account, then create/update the contact
//                          with Field Scout lists. Returns {results:[{id, ok, account_id, contact_id, err}]}.
//                          Keep batches small (≤3) — Netlify functions time out at ~10s.
//   sync  {}             → contacts on the "FS - Email Found" list (the nightly agent puts them there
//                          after it finds a verified owner email). App pulls them back into Ready to send.
//   ping  {}             → checks the key works. Returns {ok, labels}.
//
// Lists used (Apollo creates a list the first time a name is used):
//   "Field Scout"            every lead from the app
//   "FS - Needs Email"       no email yet — the nightly agent works these
//   "FS - Low Fit"           chains/large/solo — agent skips these
//   "FS - Email Found"       agent found a verified owner email — app syncs it back
//   "FS - Sent"              opener approved and sent from the app
//   "FS - Partner (Erin)"   referral source (CPA, bank, attorney, advisor, insurance agency, payroll/HR consultant) — Referral Partner Hunter works these
//   "FS - Recruit (Brett)"   PEO rep or would-be producer — Talent Recruiter (CHRO) works these
import { OWNER_PASSCODE, json } from './_lib.mjs';

const BASE = 'https://api.apollo.io/api/v1';
const norm = (s) => (s || '').toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9]/g, '');
const clean = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();
const domainOf = (w) => clean(w).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '').toLowerCase();

async function call(H, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch (e) { j = { raw: txt }; }
  if (!r.ok) {
    const msg = (j && (j.error || j.message)) || txt;
    throw new Error('Apollo ' + r.status + ': ' + String(msg).slice(0, 160));
  }
  return j;
}

async function findOrCreateAccount(H, l) {
  const name = clean(l.company);
  const domain = domainOf(l.website);
  try {
    const s = await call(H, 'POST', '/accounts/search', { q_organization_name: name, per_page: 10 });
    const hit = (s.accounts || []).find(a =>
      (domain && domainOf(a.domain) === domain) || norm(a.name) === norm(name));
    if (hit) return hit.id;
  } catch (e) { /* search failing shouldn't block create */ }
  const body = { name };
  if (domain && !/facebook|instagram|google|yelp|linkedin/.test(domain)) body.domain = domain;
  if (l.phone) body.phone = clean(l.phone);
  if (l.area) body.raw_address = clean(l.area);
  const c = await call(H, 'POST', '/accounts', body);
  return (c.account || c).id;
}

// v5.3 lanes: referral sources go to Erin (CRO Partnerships), would-be producers to Brett (CHRO).
// These never join the employer email hunt or the PEO opener flow.
const LANE_LIST = { partner: 'FS - Partner (Erin)', recruit: 'FS - Recruit (Brett)' };

function listsFor(l) {
  const lists = ['Field Scout'];
  const lane = String(l.lane || '').toLowerCase();
  if (LANE_LIST[lane]) { lists.push(LANE_LIST[lane]); return lists; }
  if (l.stage === 'sent') lists.push('FS - Sent');
  else if (['low', 'none'].includes((l.peo_fit || '').toLowerCase())) lists.push('FS - Low Fit');
  else if (!l.email) lists.push('FS - Needs Email');
  return lists;
}

async function pushOne(H, l) {
  if (!l || !l.company) return { id: l && l.id, ok: false, err: 'no company' };
  let account_id = '';
  try { return await pushInner(H, l, (id) => { account_id = id; }); }
  catch (e) { return { id: l.id, ok: false, err: e.message, account_id }; }
}

async function pushInner(H, l, onAccount) {
  const account_id = l.crm_account_id || await findOrCreateAccount(H, l);
  onAccount(account_id);
  const nm = clean(l.contact_name).split(/\s+/).filter(Boolean);
  const body = {
    organization_name: clean(l.company),
    account_id,
    title: clean(l.contact_title) || 'Owner',
    label_names: listsFor(l),
    run_dedupe: true,
  };
  if (nm.length) { body.first_name = nm[0]; if (nm.length > 1) body.last_name = nm.slice(1).join(' '); }
  if (l.email && /.+@.+\..+/.test(l.email)) body.email = clean(l.email);
  if (l.website) body.website_url = /^https?:/i.test(l.website) ? clean(l.website) : 'https://' + clean(l.website);
  if (l.phone) body.corporate_phone = clean(l.phone);
  if (l.area) body.present_raw_address = clean(l.area);

  let contact;
  if (l.crm_contact_id) {
    contact = await call(H, 'PUT', '/contacts/' + l.crm_contact_id, body);
  } else {
    try {
      contact = await call(H, 'POST', '/contacts', body);
    } catch (e) {
      // Apollo can refuse a contact with no name and no email — file it under the role instead.
      if (!body.first_name && !body.email && /\b4\d\d\b/.test(e.message)) {
        contact = await call(H, 'POST', '/contacts', { ...body, first_name: 'Owner', last_name: '(' + clean(l.company).slice(0, 40) + ')' });
      } else throw e;
    }
  }
  const c = contact.contact || contact;
  return { id: l.id, ok: true, account_id, contact_id: c.id };
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let b;
  try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const pass = b.pass || req.headers.get('x-owner-pass') || '';
  if (OWNER_PASSCODE && pass !== OWNER_PASSCODE) return json({ error: 'unauthorized' }, 401);
  const KEY = process.env.APOLLO_API_KEY;
  if (!KEY) return json({ error: 'Server is missing APOLLO_API_KEY (Netlify env).' }, 500);
  const H = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'X-Api-Key': KEY };
  const op = b.op || 'push';

  try {
    if (op === 'ping') {
      const labels = await call(H, 'GET', '/labels');
      return json({ ok: true, labels: (Array.isArray(labels) ? labels : labels.labels || []).length });
    }

    if (op === 'push') {
      const leads = (Array.isArray(b.leads) ? b.leads : []).slice(0, 3);
      const results = [];
      for (const l of leads) {
        const res = await pushOne(H, l);
        results.push(res);
        if (!res.ok && /\b429\b/.test(res.err || '')) {   // rate-limited: hand the rest back untouched
          for (const rest of leads.slice(leads.indexOf(l) + 1)) results.push({ id: rest.id, ok: false, err: 'Apollo 429: rate limited' });
          break;
        }
      }
      return json({ ok: true, results });
    }

    if (op === 'sync') {
      const lj = await call(H, 'GET', '/labels');
      const labels = Array.isArray(lj) ? lj : (lj.labels || []);
      const found = labels.find(x => x.name === 'FS - Email Found' && (!x.modality || x.modality === 'contacts'));
      if (!found) return json({ ok: true, contacts: [] });
      const out = [];
      for (let page = 1; page <= 5; page++) {
        const s = await call(H, 'POST', '/contacts/search', { contact_label_ids: [found.id], per_page: 100, page });
        const cs = s.contacts || [];
        for (const c of cs) {
          if (!c.email) continue;
          out.push({
            contact_id: c.id, account_id: c.account_id || '',
            email: c.email, first_name: c.first_name || '', last_name: c.last_name || '',
            title: c.title || '', company: c.organization_name || '',
          });
        }
        const pg = s.pagination || {};
        if (!cs.length || !pg.total_pages || page >= pg.total_pages) break;
      }
      return json({ ok: true, contacts: out });
    }

    return json({ error: 'unknown op' }, 400);
  } catch (e) {
    return json({ error: e.message }, 502);
  }
};
