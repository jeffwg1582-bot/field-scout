# Field Scout Network — deploy guide

This is the **shareable** version: scouts (wife, kids, rep) just snap + note — no keys, no setup. Everything lands in **your** inbox to approve. Your AI key lives only on **your** phone; the server never sees it.

Because it has a backend (functions + a dependency), it can't be drag-dropped like the single file. It deploys from **GitHub** (one-time, ~20 min, guided). Your current single-file app (`jeffg-fieldscout.netlify.app`) stays live as your trip fallback the whole time.

## What's in `network-app/`
- `index.html` — the app (Scout mode + Owner mode)
- `netlify/functions/` — `process` (scout upload), `pending` (owner inbox), `approve`/`discard` (clear)
- `package.json`, `netlify.toml` — build config

## One-time deploy
1. **GitHub:** create a free account at github.com → **New repository** (name it `field-scout`, Public or Private).
2. **Upload:** in the repo, **Add file → Upload files** → drag in everything inside `network-app/` (keep the `netlify/functions/` folder structure). Commit.
3. **Netlify:** app.netlify.com → **Add new site → Import an existing project → GitHub** → authorize → pick `field-scout`. Leave build settings default → **Deploy**. Netlify installs the dependency and publishes the functions automatically.
4. **Set the passcode:** Netlify site → **Site configuration → Environment variables → Add** → key `OWNER_PASSCODE`, value = a password you choose (protects your inbox). Redeploy once.
5. You get a URL like `field-scout.netlify.app`. Rename it (Site settings → Change site name) to something clean.

## First run
- **You (owner):** open the URL → "I'm the owner" → Setup → enter your **passcode** (same as the Netlify env var), your **Anthropic key**, and sender info → Save.
- **A scout (wife/kid/rep):** open the same URL → "I'm scouting" → type their name once → snap + note + Send. That's their whole world.

## Daily flow
Scouts snap+note all day → you open **Snap → Pull team inbox** → it reads + researches + drafts on your device → **Review** → edit/approve → it sends via OT, credited to the scout (the `scout`/`source` field) for commission.

## To use the scout's source for commission in OT
The lead already carries `scout` / `source`. To tag/attribute it in OT, add one step to your "Field Scout Intake" workflow later (e.g., Add Tag `src-{{inboundWebhookRequest.scout}}` or map it to a field). Small add — current workflow still works without it.

## v5.0 update (July 2026) — 🎤 field notes + 💡 ideas
- New file: `netlify/functions/note.mjs` (voice/text notes + idea storage). No new env vars — reuses `OWNER_PASSCODE`.
- Redeploy = re-upload `index.html` + `netlify/functions/note.mjs` to the GitHub repo (Add file → Upload files) → Netlify auto-redeploys.
- Then set up the Siri Shortcut: see `FIELD-NOTE-SHORTCUT.md`.

## v5.2 update (Dec 2026) — Apollo is the CRM
- New file: `netlify/functions/crm.mjs`. Every processed lead is filed in Apollo (account + contact, list **Field Scout**).
- Leads with no email move to **🛰️ In Apollo · email hunt** instead of sitting in "Awaiting email". The nightly Field Scout agent (Claude scheduled task) finds verified owner emails in Apollo and puts those contacts on the list **FS - Email Found**; the app pulls them back into **Ready to send** when Review opens (or tap 🔄 Check Apollo now).
- Apollo lists: `Field Scout`, `FS - Needs Email`, `FS - Low Fit`, `FS - Email Found`, `FS - Sent`.
- Env: reuses `APOLLO_API_KEY` — it must be a **master** API key (Apollo → Settings → Integrations → API). Test it from Setup → 🔌 Apollo CRM → Test connection.
- OT still sends the approved opener for now; Apollo gets updated alongside (list `FS - Sent`).

## v5.3 update (Dec 2026) — every capture goes to the right agent
- Each photo or voice note is sorted into a lane:
  - **Employer** (a business that could buy a PEO) → Jordan's lane (CRO, Sales). Same flow as before: Apollo, email hunt, opener, send.
  - **Referral partner** (CPA, bookkeeper, bank, attorney, financial advisor, insurance agency, payroll or HR consultant) → Erin's lane (CRO, Partnerships). Filed in Apollo on **FS - Partner (Erin)**. The Thursday Referral Partner Hunter works these first.
  - **Recruit** (PEO office or rep, or anyone you note could sell PEO with you) → Brett's lane (CHRO). Filed in Apollo on **FS - Recruit (Brett)**. The Tuesday Talent Recruiter screens these, off-limits PEOs excluded.
- Partner and recruit captures never get a PEO sales pitch, never go to OT and never join the employer email hunt.
- Your note wins: say "partner", "CPA", "banker" or "attorney" for Erin; "recruit" or "producer" for Brett; "prospect" for Jordan. Every card has Move buttons to fix a wrong lane.
- Redeploy: only `index.html` and `netlify/functions/crm.mjs` changed. No new env vars.
