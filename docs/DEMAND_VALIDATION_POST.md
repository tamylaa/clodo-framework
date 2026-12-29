# Demand validation post — draft for you to publish

**You post this, not me.** I have no credentials for any of these venues and
posting on your behalf was never authorised. Everything below is ready to paste.

**Why this exists.** As of 2026-12-29 the project has no traceable human users:
GitHub referrers over 14 days returned an empty list, npm downloads are spread
near-evenly across ~105 versions including deprecated ones (the signature of
registry mirrors and scanners, not installs), and in the 15 months the repo has
been public nobody outside the two accounts you control has opened an issue or a
pull request. More engineering does not change that. One post might.

**What the post is for.** Not to announce the package. To find out whether the
problem it now solves is a problem anyone has. If it is not, the right move is to
stop, and that is a result worth a day of effort.

---

## The decision rule — write this down before you post

Agreeing the rule in advance is the point; otherwise any response feels like
encouragement.

| Replies after ~7 days | Reading | What to do |
| --- | --- | --- |
| 3+ people describe running database-per-tenant on D1 **and** say how they migrate today | The problem is real and unserved | Build the parallel runner, the version table and the lock. That is the week of work in Tier 2 |
| 1–2 such replies | Thin, but a thread to pull | Reply to each individually. Ask to see their script. Do not build yet |
| Replies are all "just use one database with a tenant_id column" | The forced-migration premise is wrong | Stop. The package has no wedge, and that is worth knowing |
| No replies | The venue or the framing is wrong, or nobody is there | Try one more venue, then stop |

A reply saying "neat project" is not a signal. A reply pasting a shell loop over
`wrangler d1 migrations apply` is the strongest possible signal, because it means
someone already built the thing by hand.

---

## Version 1 — Cloudflare Developers Discord, #d1 channel

Shortest, most casual, highest chance of a real answer. Post it as a question in
the channel, not as a link drop.

> If you run a database per tenant on D1 — because of the 10 GB per-database cap
> — how are you applying a schema migration across all of them today?
>
> `wrangler d1 migrations apply` takes one database name, so as far as I can
> tell everyone writes their own loop. I am curious what that loop looks like in
> practice:
>
> - Do you run it from CI, or by hand?
> - Do you back each database up first, or accept the risk?
> - What happens when tenant 47 of 200 fails — stop, or carry on and reconcile?
> - Do you keep a version per tenant somewhere, or trust wrangler's per-database
>   bookkeeping?
>
> Asking because I have written one of these and I suspect I have got the
> failure handling wrong in a way that only shows up at scale I do not have.

## Version 2 — r/CloudFlare

Reddit penalises undisclosed self-promotion, so the disclosure line is not
optional. Keep it at the bottom where it does not lead.

> **Title:** How do you migrate a fleet of per-tenant D1 databases?
>
> D1 caps a single database at 10 GB on Workers Paid and
> [says it cannot be raised](https://developers.cloudflare.com/d1/platform/limits/),
> so the documented way to scale past it is a database per tenant. Cloudflare's
> own guidance points that way too.
>
> What I cannot find is how people then operate it. `wrangler d1 migrations
> apply` takes a single database name. With 200 tenants that is 200 invocations,
> each of which can fail independently, against databases holding live customer
> data.
>
> For anyone running this shape in production:
>
> 1. What runs the migration — a shell loop, a Worker, a CI job, something else?
> 2. Do you snapshot each database before migrating it?
> 3. When one tenant fails partway through a rollout, what is the recovery?
> 4. Has the 10 GB cap actually forced your hand, or did you pick
>    database-per-tenant for isolation reasons anyway?
>
> I have written a tool for this and I am trying to work out whether the problem
> I solved is the problem people actually have, or whether I have built for a
> situation I imagined. Genuinely interested in being told the premise is wrong.
>
> *(Disclosure: the tool is `@tamyla/clodo-framework`, mine, MIT. Not linking it
> in the body — happy to if anyone asks.)*

## Version 3 — Ask HN

Only worth doing if one of the above gets traction, and only once. HN rewards a
specific technical question and punishes anything that reads as a launch.

> **Title:** Ask HN: How do you run schema migrations across thousands of small databases?
>
> This started as a Cloudflare D1 question but I think it generalises. D1 caps
> one database at 10 GB and will not raise it, so services that outgrow a single
> database end up with one database per tenant. Turso, Neon branches and plain
> per-customer SQLite files land in the same place.
>
> At that point a migration is not one operation, it is N operations with N
> independent failure modes, against live customer data, and the vendor CLI
> takes one database at a time.
>
> The questions I cannot answer from documentation:
>
> - What is the failure model people actually use — stop the world on first
>   failure, or press on and reconcile a partial fleet afterwards?
> - Where does the per-tenant schema version live, and who writes it?
> - How do you stop two deploys migrating the same tenant at once?
> - At what tenant count did you stop doing this by hand?
>
> Supabase Storage documents on-request, progressive and full-fleet strategies
> with a per-tenant lock, which is the clearest prior art I have found. I would
> like to know what everyone else converged on.

---

## After you post

Read the replies, do not argue with them. A thread that says the premise is
wrong is the most valuable outcome available, because it is the only one that
stops a month of work on a tool nobody needs.

If someone asks for the tool, the honest pitch is one sentence:

> `clodo-service db migrate --config fleet.json --env production` — backs up each
> database first, records per-database success, carries on past a failing tenant
> with `--continue-on-error`. Sequential, no version table of its own, shells out
> to wrangler. MIT.

Say the limits out loud. The person who adopts it on an accurate description
stays; the one who adopts it on a claim stops at first contact, and that is how
this repository got where it is.
