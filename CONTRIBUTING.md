# Contributing to Spotlight

Thank you for taking a look. Any size of contribution is welcome: a bug report,
a doc fix, a test that covers something uncovered, a provider adapter, a feature.

The project is self-hosted and read-only by design. Those two facts shape most
of what a change can and cannot do, so they are worth keeping in mind as you
read the code.

## Getting set up

You need a Python (CI tests 3.13 and 3.14), Node 22 and pnpm 9.

```bash
git clone https://github.com/mcgrapeng/Spotlight.git && cd Spotlight

cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest -q

cd ../frontend
pnpm install
pnpm test
```

`backend/data/` is created on first start. Run the two processes to see the app:

```bash
# terminal 1
cd backend && python -m app.server --reload --port 8002

# terminal 2
cd frontend
echo 'VITE_API_PROXY=http://127.0.0.1:8002' > .env
pnpm dev
```

## What CI runs

Every push runs three jobs. Get these green locally before you open anything:

| Job | Command | Gate |
|---|---|---|
| backend tests | `pytest -q --cov=app` | Python 3.13 and 3.14 |
| frontend unit | `pnpm exec vitest run --coverage` | coverage thresholds (68/71/57/55) |
| frontend types | `pnpm exec vue-tsc --noEmit` | clean |
| e2e | `pnpm exec playwright test` | Chromium against a live backend |

`pnpm run test` does **not** enforce the coverage thresholds — CI uses
`vitest run --coverage`, so run that one.

E2E needs a backend interpreter. It looks for `../backend/.venv`, and CI points
it elsewhere with `SPOTLIGHT_BACKEND_PY`. Without one, CI fails at startup and
locally the two live-backend specs fail rather than silently passing. The
mocked specs alone are not enough to call a run green.

`pnpm types:check` fetches `/openapi.json` from a **running** backend and fails
if `src/api/types.gen.ts` has drifted from the live routes. Start a backend
first. That same check gates the e2e job, so a route change without its
generated types cannot merge.

## Rules the code depends on

These are enforced by convention and by review, and a change that breaks one
needs a better reason than convenience. Each has a longer explanation in
`DESIGN.md` (visual system), `PRODUCT.md` (product position) or the package
READMEs.

- **Verdict over fields.** Kubernetes' `phase` reports `Running` for a pod whose
  container is in `CrashLoopBackOff`. Anything that shows a status goes through
  the shared verdict functions in `frontend/src/lib/container.ts` and
  `restart.ts`, never the raw field — otherwise one row ends up saying two
  different things. `lib/chip.ts` is appearance, not judgement.
- **A refusal says it is a refusal.** "Empty", "not permitted" and "read failed"
  are three different things. Reporting a permission denial as "this cluster has
  none" is a false fact about a cluster, which is worse than an error. Use the
  existing `PermissionDenied` / `ErrorState` paths.
- **Read-only.** No code path calls a mutating Kubernetes API — no restart, no
  scale, no delete. This is a product boundary, not a missing feature. If you
  find yourself adding one, the design has gone somewhere it should not.
- **`domain/` and `application/` stay pure.** Neither imports `kubernetes` or
  `litellm`. Everything crosses a port in `application/ports/`. Adding an auth
  provider, an LLM or a log source means implementing an adapter in
  `infrastructure/` and registering it — nothing else should move.
- **Untrusted text is untrusted.** AI answers are built from a parsed node tree
  with no HTML string anywhere on the path; keep it that way. Log lines are the
  one place that uses `v-html`, because ANSI colour is the product, and it is
  safe only because the text is entity-escaped and the class names come from a
  fixed map. If you change that path, escape first and never take a class name
  from input.
- **Say where the data went.** Anything that sends cluster content or log text
  to a model says so in the UI, and names the endpoint, before the reader sends
  it. The endpoint may be on-prem or a public API, so the wording follows the
  configuration rather than assuming either.
- **Both locales.** `en-US` and `zh-CN` are equal, not a translation of each
  other. The interface follows the browser. New user-facing text goes in both,
  and Kubernetes vocabulary (`CrashLoopBackOff`, `OOMKilled`) stays in English in
  both — readers copy those strings into `kubectl`. Terms get an inline
  explanation via `lib/k8sTerms.ts` and the `term.explain.*` i18n keys.

## Tests

Good tests here are the ones that would have caught a real bug, and the suite
deliberately includes tests that are not mocks: `test_teleport_real_binary.py`
drives a real executable through a real PTY, `test_client_ip_real.py` starts a
real uvicorn behind a real proxy, `test_stale_context_live.py` serves over a
real socket. They need no cluster and no network beyond `127.0.0.1`.

The same idea shapes the e2e split, and the difference is the point:

- Mocked UI specs answer whatever they are asked, which is how a `?context=` /
  `?cluster=` mismatch survived from the initial commit.
- `cluster-switch.spec.ts` and `functional-live.spec.ts` run the real backend
  against two fake apiservers and assert the UI agrees with the API.

If a bug lived at a seam between two things that each tested fine, the fix
belongs with a test at the seam.

See `frontend/e2e/README.md` for the layout, and `backend/README.md` for the
permissions model.

## Style

Commits follow Conventional Commits, with an English subject in the imperative
and a body that explains **why**. The history is the record of the reasoning, so
a body that says "improve logging" is a wasted commit. Look at the last few
commits for the register — they tend to name what was measured and what it
looked like before.

Keep the whole thing reviewable: one logical change per commit, tests that pass
at that commit, no debug output or commented-out blocks.

## Reporting a security problem

Do not open a public issue. See [`SECURITY.md`](./SECURITY.md).

## Before you submit

- [ ] `pytest -q` is green in `backend/`
- [ ] `pnpm exec vitest run --coverage` is green in `frontend/`
- [ ] `pnpm exec vue-tsc --noEmit` is clean
- [ ] New user-facing text is in both locales
- [ ] If you touched routes, `pnpm types:check` passes against a running backend
- [ ] If you changed a rule above, you have said why in the commit body

If a check is failing for a reason unrelated to your change, say so — a red
build is easier to review than a surprising green one.
