# Spotlight · Frontend

Vue 3 + Vite + Tailwind CSS + shadcn-vue. The design system is documented in
[`DESIGN.md`](../DESIGN.md); this file covers working on the code.

## Run

The package manager is **pnpm** — `package.json`'s own `build` script shells out
to `pnpm run`, and `pnpm-lock.yaml` is the lockfile under maintenance. `npm ci`
fails on that inner call.

```bash
pnpm install
```

The dev server proxies `/api` and `/healthz` to `VITE_API_PROXY`, which
defaults to `http://127.0.0.1:8000`. If you started the backend on another port,
set it **before** `pnpm dev` — a mismatch fails silently (the UI loads, every
request 404s):

```bash
# .env
VITE_API_PROXY=http://127.0.0.1:8002
```

```bash
pnpm run dev
```

`VITE_PORT` is optional. Left unset, Vite takes its default and walks up to the
next free port if that one is busy — read the URL it prints rather than
assuming `5173`.

## Build

```bash
pnpm run build
```

`build` runs `types:check` first, which fetches `/openapi.json` from a **live
backend** and fails if `src/api/types.gen.ts` has drifted from it. To build
without a backend running:

```bash
pnpm exec vite build
```

## Test

```bash
pnpm run test              # Vitest, unit
pnpm exec vitest run --coverage   # + the coverage thresholds in vitest.config.ts
pnpm exec playwright test        # e2e
```

E2E is two kinds of spec, and the difference is the point — see
[`e2e/README.md`](./e2e/README.md):

- Most specs mock `/api` with `page.route()` and only exercise the UI. A mock
  answers whatever it is asked for, which is how a `?context=` / `?cluster=`
  mismatch survived from the initial commit.
- `cluster-switch.spec.ts` and `functional-live.spec.ts` run the **real
  backend** against two fake apiservers. They need a backend interpreter at
  `../backend/.venv`; CI points at it with `SPOTLIGHT_BACKEND_PY`. A missing
  interpreter is an error, never a silent skip.

## Architecture

```
src/
├── components/
│   ├── ui/        # shadcn-vue primitives
│   ├── layout/    # AppLayout / AppHeader / AppSidebar / MobileDrawer
│   ├── common/    # StatusChip / ReasonChip / PhaseBar / RestartList / PageHeader / StatCard …
│   ├── pod/       # PodStatusPill
│   ├── log/       # LogViewer
│   └── ai/        # AIPanel / AIProviderForm / MarkdownAnswer
├── composables/   # usePodList · usePodLogs · useResource · keyboard · filters
├── domain/        # pure services — citations, log format, stream state, roving focus
├── i18n/          # en-US · zh-CN (interface follows the browser)
├── lib/           # verdict functions (container · restart · chip), k8sTerms, apiError
├── stores/        # Pinia — auth · cluster · ai
├── views/         # 10 pages
├── api/           # axios endpoints + generated OpenAPI types
└── styles/main.css  # design tokens + Tailwind
```

Two rules the code depends on:

**Verdict over fields.** Kubernetes' `phase` reports `Running` for a pod whose
container is in `CrashLoopBackOff`. Every place that shows a status goes through
the shared functions in `lib/container.ts` / `lib/restart.ts` — never the raw
field — so one row cannot say two different things. Appearance lives in
`lib/chip.ts`, which is styling, not judgement.

**No `v-html` on model output.** The AI answer is untrusted text, so
`MarkdownAnswer.vue` walks the parsed tree from `utils/markdown` and builds
elements. There is no HTML string anywhere in that path; injection is
structurally impossible rather than "probably fine".

## Keyboard

- `⌘K` / `Ctrl+K` — command palette
- `⌘J` / `Ctrl+J` — ask Spotlight, from any page
- `g d` / `g p` / `g n` / `g e` / `g f` — Overview · Pods · Nodes · Events · Favorites
- `?` — the shortcuts panel
- In the log panel: `f` `/` search · `e` only what needs attention · `p` pause ·
  `c` clear · `g` / `G` next / previous error · `j` / `k` line by line

IME composition is filtered before any shortcut fires, so typing `web` in the
search box does not trigger `e` (only-what-needs-attention).
