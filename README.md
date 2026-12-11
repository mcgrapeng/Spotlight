<div align="center">

<img src="assets/banner.svg" alt="Culprit — A Kubernetes dashboard that names the culprit." width="100%" />

<p>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Quick_start-0B0E13?style=for-the-badge&logoColor=white&labelColor=0B0E13&color=5996F7" alt="Quick start" /></a>
  <a href="https://github.com/mcgrapeng/Culprit/issues"><img src="https://img.shields.io/badge/Issues-0B0E13?style=for-the-badge&logoColor=white&labelColor=0B0E13&color=151A22" alt="Issues" /></a>
  <a href="./README.zh-CN.md"><img src="https://img.shields.io/badge/简体中文-0B0E13?style=for-the-badge&logoColor=white&labelColor=0B0E13&color=151A22" alt="简体中文" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/license-Apache_2.0-0B0E13?style=flat-square&labelColor=0B0E13" alt="Apache 2.0" />
  <img src="https://img.shields.io/badge/python-3.11%2B-326CE5?style=flat-square&logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/node-%E2%89%A520-42b883?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 20+" />
  <img src="https://img.shields.io/badge/kubernetes-1.29%2B-326CE5?style=flat-square&logo=kubernetes&logoColor=white" alt="Kubernetes 1.29+" />
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Vue-3-42b883?style=flat-square&logo=vuedotjs&logoColor=white" alt="Vue 3" />
</p>

**English** · [简体中文](./README.zh-CN.md)

</div>

---

`kubectl` tells you **what** is happening.
Kubernetes Dashboard tells you **where** it is.
Culprit names ***who*** — and tells you *why*.

> A pod was crash-looping. `kubectl logs` showed 21,320 restarts. The Dashboard
> cheerfully reported it as `Running`. Neither said why — the `OOMKilled` line
> was buried at position 88 of a 200-line dump. That gap, *dashboard without
> diagnosis*, is what Culprit closes.

It runs on your laptop, against your kubeconfig — nothing deployed into the
cluster, no desktop client to install. Self-hosted: no SaaS, no telemetry, no
account. Your cluster, your data, your model.

<br/>

## What it looks like

<img src="assets/screenshots/diagnosis-dark.jpeg" alt="The Pod detail page in dark theme: the log stage on the left with severity chips and a JSON field filter, the AI log analysis panel docked on the right — the excerpt to be sent, a root-cause answer citing lines L3, L4 and L5, and a suggested fix." width="100%" />

<sub>Logs, the model's answer and its evidence on one screen. Every quoted line is a
citation badge (L3 · L4 · L5) that jumps the log panel to that line.</sub>

**The Overview page** answers one question — what to look at first — instead of
listing everything at once.

<img src="assets/screenshots/dashboard-dark.jpeg" alt="Culprit's Overview page: a triage board that names the three pods restarting most, the warning count, and the pod phase distribution — on one screen." width="100%" />

Every context in your kubeconfig, switchable live. No restart, no rebuild.

<details>
<summary>More screens</summary>

**The log stage, with AI docked beside it.** Reading logs and asking about them
are the same task, so the panel does not cover the logs.

<img src="assets/screenshots/analyze-dark.jpeg" alt="The Pod detail page: a full-viewport log viewer with severity chips, JSON field filters and a severity strip on the right edge, with the AI panel docked beside it showing the exact log excerpt that will be sent." width="100%" />

**An answer you can check.** Every log line the model quotes verbatim becomes a
`L42`-style badge; click it and the log panel jumps to that line.

<img src="assets/screenshots/answer-dark.jpeg" alt="The AI panel showing a root-cause answer with L3, L4 and L5 citation badges next to the quoted log lines." width="100%" />

**Keyboard-first.** `⌘K` for anything, `g d/p/n/e/f` to jump between pages.

<img src="assets/screenshots/palette-dark.jpeg" alt="The command palette open over the Overview page, listing navigation targets and actions." width="100%" />

**Light theme is a first-class citizen, not an inversion.**

<img src="assets/screenshots/dashboard-light.jpeg" alt="The same Overview page in the light theme." width="100%" />

</details>

## Why it exists

Kubernetes' own fields lie. `phase` reports `Running` for a pod whose container
is in `CrashLoopBackOff`. So a dashboard that prints fields is a dashboard that
prints the wrong answer for the exact case you opened it for.

Culprit computes a **verdict** from the container states, events and restart
counts, and shows the verdict — not the field — everywhere. When the data says
nothing is wrong, it says nothing. When you lack permission to read something,
it says *you cannot read this* rather than *this cluster has no nodes*, because
the second is a false fact about a cluster.

It is also **read-only on purpose**. No restart, no scale, no delete. It never
writes to your cluster; the only thing it writes is its own favourites. That is
a product boundary, not a missing feature — it is what makes this safe to point
at production at 3 a.m.

## Features

**Diagnosis**

- **Verdict over fields** — one shared function decides whether a pod is healthy, needs a look, or is broken. The same verdict appears everywhere, so a row never says two things at once.
- **AI log analysis, any model** — OpenAI · Anthropic · Azure · Gemini · Ollama · DeepSeek, or any OpenAI-compatible endpoint, via LiteLLM. Cluster-level questions ("which pod is restarting in a loop?") and pod-level log analysis in one panel.
- **Citations you can click** — a quoted log line becomes a badge that jumps the log panel to that line. An AI answer is the one surface that used to be unverifiable.
- **It tells you where the data goes** — before you send anything, the panel names the model and whether its endpoint is inside your network.
- **40 Kubernetes terms explained** — `CrashLoopBackOff`, `OOMKilled`, `ImagePullBackOff` and friends can be clicked for a plain-language explanation, in English or Chinese. Handing a read-only account to an application developer should not require a Kubernetes vocabulary test.

**Reading the cluster**

- **Multi-cluster, one UI** — every context in your kubeconfig, switchable live.
- **Real-time log stream** — SSE, all containers of a pod including init containers, ANSI colour preserved, deduplicated across reconnects, downloadable.
- **Query language for the filter box** — `level:err container:app -healthz "connection refused"`: level as threshold, container exact, trace precise, `-` excludes, quotes for phrases, all AND-ed. Regex (`.*`) and match-case (`Aa`) switches; invalid regex falls back to literal and says so.
- **Walk the hits** — a running n/N counter next to the search box; `n`/`N` jump through matches with wraparound, opening folded runs on the exact line.
- **Time window** — all / 5m / 15m / 1h / 6h / 24h. Changing the window re-backfills through the same path as loadEarlier, never duplicating the replay.
- **Trace panel** — one row per request in the window: id, line count, error count, first→last activity, same colour as the row stripes. Click to filter to that trace.
- **Severity strip** — a minimap of the whole stream on the right edge; click or arrow-key to the next error.
- **Events that fold** — the same sentence on six pods is one row, not six.
- **Three table densities** — because a table you use for eight hours should fit the day you are having.
- **Full dark theme, token-level** — not inverted CSS. 3 a.m. is when this gets opened.

**Running it**

- **Pluggable auth** — open mode · shared token · Teleport `tsh` · bring-your-own-kubeconfig · bastion via SSH tunnel · your own plugin in one file.
- **Three built-in roles** — `admin` / `user` / `viewer`. `viewer` deliberately has no `pods.logs`: log content is the sensitive half of a cluster read.
- **Type-safe end to end** — Pydantic v2 → OpenAPI → `openapi-typescript`. A route change without regenerated types fails CI.
- **Accessible by gate, not by intention** — axe-core scans 7 pages × light/dark × desktop/mobile; any `critical` or `serious` violation fails the build.
- **No CDN, no telemetry** — fonts are self-hosted and nothing phones home. It runs in a room with no internet; the only outbound request it ever makes is to the model you configure.

## Quick start

**Development** (two processes):

```bash
git clone https://github.com/mcgrapeng/Culprit.git && cd Culprit
bash scripts/start.sh
```

**Production** (one process, after a frontend build):

```bash
bash scripts/start.sh --prod
# Open http://127.0.0.1:8002
```

Or by hand — backend first, frontend second:

```bash
# 1 · backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.server --reload --port 8002
```

```bash
# 2 · frontend, in a second terminal
cd frontend
pnpm install
```

The default proxy target matches the backend's default port (`8002`). If you
changed the backend port, tell the frontend in `frontend/.env`:

```bash
# frontend/.env
VITE_API_PROXY=http://127.0.0.1:8002
```

```bash
pnpm dev
```

Open the URL Vite prints. It picks a free port rather than failing on a busy
one, so do not assume `5173`.

<details>
<summary>macOS: the backend needs <code>no_proxy</code></summary>

The Kubernetes Python SDK seeds its HTTP client from your **system** proxy
settings, so a request to a local cluster at `127.0.0.1` goes out through the
proxy and comes back as a 500 with an SSL EOF. A local apiserver address is not
in the system's exception list — and k3d writes `0.0.0.0` as the server, which
is not either.

```bash
no_proxy=127.0.0.1,localhost,0.0.0.0 python -m app.server --reload --port 8002
```

The symptom is a 500 on `/api/v1/pods` while `/api/v1/clusters` still answers
200: the cluster list comes from the kubeconfig on disk, everything else goes
over the network.

</details>

<details>
<summary>Behind a reverse proxy? Set <code>TRUSTED_PROXY_IPS</code></summary>

Without it, the login rate limiter sees only the proxy's IP, so every user
shares one bucket and the 11th login in five minutes gets a 429 no matter who
they are.

```bash
# backend/.env
TRUSTED_PROXY_IPS=10.0.0.0/8,192.168.0.0/16
```

It is a uvicorn setting, so it only takes effect through the bundled entrypoint
(`python -m app.server`). The bare `uvicorn app.main:app` form ignores it.

Never use `*` or an internet-facing range: any client could then forge
`X-Forwarded-For` and walk past the rate limiter.

</details>

### Authentication

Pick one. All five are real and supported.

| Mode | Set | What it means |
|---|---|---|
| **Open** | nothing | Reads `$KUBECONFIG` on the server. No login. For a laptop or a single-team tool. |
| **Shared token** | `API_TOKEN` | Callers send `Authorization: Bearer <token>`. Decides who may enter, not what they may see. |
| **Teleport** | `TELEPORT_PROXY` + `TELEPORT_AUTH` + `AUTH_PROVIDER=teleport` | Each browser session gets its own `tsh login` state and kubeconfig. Real per-user RBAC. |
| **Bring your own** | `AUTH_PROVIDER=credentials` | The user pastes a kubeconfig, or an API server plus a token or account/password. Per-session, never logged, never falls back to the operator's own kubeconfig. |
| **Bastion / SSH tunnel** | `AUTH_PROVIDER=ssh_tunnel` | The user logs into your jump host over SSH (key or password, any SSH server — JumpServer included); the target API server is forwarded to a local port per session and the kubeconfig points there. Host keys are verified unless the user explicitly opts out. |

Modes 1 and 2 share one Kubernetes identity. If you need each engineer to see
only their own RBAC scope, use Teleport or the credentials plugin.

Cloud-cluster kubeconfigs with exec credential plugins (EKS / GKE / AKS /
Teleport) work through the credentials plugin; the plugin binaries must be on
the machine that runs Culprit. See `docs/exec-plugins.md` for copy-paste
snippets and the login-time preflight.

<details>
<summary>Bastion mode, in detail</summary>

Built on [asyncssh](https://github.com/ronf/asyncssh): one SSH local port
forward per browser session, torn down when the session dies (expiry,
logout, restart). The form takes the bastion host/user plus a key **or**
password, a `known_hosts` line (`ssh-keyscan <host>` prints one) — or an
explicit "skip host key check" checkbox, because an unverified bastion is
an unverified cluster — and the target API server with its bearer token.

The tunnel opens the network path only; Kubernetes authentication is still
yours (the bearer token). TLS to the API server stays verified against the
target's real hostname (`tls-server-name`); downgrading that is a separate
opt-in, since the SSH tunnel already encrypts the hop.

</details>

<details>
<summary>Writing your own auth plugin</summary>

Implement `AuthPlugin` in `backend/app/infrastructure/auth/plugins/`, register
it in that package's `REGISTRY`, and set `AUTH_PROVIDER=<your-plugin-id>`. The
login form adapts to the plugin's `form_fields()`. `acquire()` returns the
kubeconfig to write into the session's private directory — per-session
isolation, client pooling and cleanup are already handled.

Or ship it as a pip package without touching this repo: declare an entry point
in group `culprit.auth` and the plugin is discovered automatically. See
`docs/plugin-auth.md` for the contract, error-code table and a worked
example (`backend/examples/auth_plugin_example.py`).

</details>

## AI, end to end

Configure a model in **Settings → AI**. There is no `AI_PROVIDER` environment
variable: switching models is a UI action, no restart, no rebuild. The API key
is encrypted at rest; the key lives in `SECRET_KEY` or a generated
`data/.secret_key`.

Open the panel with `⌘J` from anywhere, or the bot button on a pod. Two modes,
one panel:

- **Ask** — a cluster-level question, answered from a compact snapshot of the cluster. The panel shows you the snapshot before it sends it.
- **Analyze** — a pod's last 100 / 200 / 500 log lines. You choose how much to send; the panel says how many lines and characters that is, and where they are going.

**You decide what the analysis sees.** By default it is the filtered view you opened
it with; as you refine filters (level / container / trace / time window) the excerpt
follows. Select lines and it is only those lines. Leave the question empty for the
default root-cause pass, or ask about a time window, one error, one trace.

The events tab has its own **Ask AI about these events** entry: the event stream
(reason / message / count / time) is sent as context, never mixed with the cluster
snapshot.

Analysis streams: the answer appears as it is written, and what was already written
survives a timeout or a dropped connection.

```
▸ AI · claude-3-5-sonnet · 1.42s · tokens 412 in / 286 out

  Root cause
    The container is being OOMKilled. RSS reached the 512 MiB limit at
    17:42:08, the kernel sent SIGKILL (exit 137), and Kubernetes restarted
    it 21,320 times in the last five minutes. The pod still reports
    Running because that is the phase of the last container state.

  Evidence
    connection refused  L3
    retry failed        L4
    giving up           L5

  Suggested fix
    1. Raise memory.limit to 768 MiB in the Helm values, or
    2. Drop WAL retention from 24h to 6h in the ingester config, or
    3. Shard the tenant across 3 replicas.
```

Every badge is a real jump target. The match is exact — a quoted line either is
in the excerpt you sent or it is not a badge — because a citation that points at
the wrong line is worse than no citation.

## How it compares

| | `kubectl` | Dashboard | Lens | k9s | **Culprit** |
|---|:---:|:---:|:---:|:---:|:---:|
| Live multi-cluster switch | via `kubectx` | manual | yes | yes | **yes** |
| Real-time log stream | `-f` | yes | yes | yes | **yes, deduplicated** |
| AI diagnosis with citations | — | — | — | — | **yes, any LLM** |
| Verdict instead of raw `phase` | — | — | — | — | **yes** |
| Pluggable auth | — | — | partial | — | **yes, one file** |
| Type-safe API → UI | — | — | — | — | **yes, Pydantic → TS** |
| Usable on a cluster you cannot deploy to | yes | no | yes | yes | **yes** |
| Install into the cluster | — | required, once per cluster | none | none | **none** |
| Where it runs | your terminal | inside the cluster | desktop app | your terminal | **your laptop, in a browser** |
| Self-hosted, no account | yes | yes | yes | yes | **yes** |

Culprit does not replace `kubectl` — it sits on top of it, and hands you the
diagnosis. k9s is the fastest thing in a terminal; Lens is a full IDE. Culprit
is the web dashboard with diagnosis in the middle.

The deployment row is the one that decides where you can point it. The official
Dashboard must be deployed into every cluster it shows — on a cluster someone
else administers, seeing one log line starts with a change request. KubeSphere
installs into each cluster; Rancher runs a management server and drops an agent
into every cluster it manages. Lens and k9s also ask nothing of the cluster, but
one is a desktop app and the other is a terminal. Culprit is the third shape:
a browser UI on your laptop that reads the same kubeconfig `kubectl` does — no
install into the cluster, no install on your machine beyond this repo.

## Architecture

Hexagonal. The domain and application layers know nothing about Kubernetes,
HTTP or LLMs; infrastructure adapters do.

```mermaid
flowchart TB
  classDef ui    fill:#151A22,stroke:#5996F7,stroke-width:1.5px,color:#EEF1F5
  classDef api   fill:#151A22,stroke:#5996F7,stroke-width:1.5px,color:#EEF1F5
  classDef app   fill:#151A22,stroke:#F5B13D,stroke-width:1.5px,color:#EEF1F5
  classDef port  fill:#0B0E13,stroke:#2B323D,stroke-width:1px,color:#A6ADB9
  classDef dom   fill:#0B0E13,stroke:#2B323D,stroke-width:1px,color:#A6ADB9
  classDef infra fill:#0B0E13,stroke:#2B323D,stroke-width:1px,color:#A6ADB9
  classDef store fill:#0B0E13,stroke:#F5B13D,stroke-width:1px,color:#F5B13D

  subgraph Browser["Browser · Vue 3"]
    UI["shadcn-vue · Pinia · Router · Sonner"]:::ui
  end

  subgraph Edge["Interface · HTTP + SSE"]
    API["FastAPI routers · deps · CORS"]:::api
    SSE["SSE routes · log streaming"]:::api
  end

  subgraph App["Application · use cases"]
    UC["commands · queries · handlers"]:::app
    PK["port: K8s"]:::port
    PL["port: LLM"]:::port
  end

  subgraph Dom["Domain · pure"]
    ENT["entities · value objects · services"]:::dom
  end

  subgraph Infra["Infrastructure · adapters"]
    K8S["multi-context k8s pool"]:::infra
    LLM["LiteLLM — any provider"]:::infra
    DB[("SQLite")]:::store
  end

  UI <-->|"axios + OpenAPI · type-safe"| API
  UI <-->|SSE| SSE
  API --> UC
  SSE --> UC
  UC --> ENT
  UC --> PK & PL
  PK -. implemented by .-> K8S
  PL -. implemented by .-> LLM
  K8S --> DB
  LLM --> DB
```

**One rule:** `domain/` and `application/` never import `kubernetes` or
`litellm`. Everything crosses a port declared in `application/ports/`. To add
an auth provider, an LLM or a log source, implement the matching adapter in
`infrastructure/` and register it. Nothing else moves.

**Stack** — backend: FastAPI · Pydantic v2 · kubernetes-python · LiteLLM ·
SQLAlchemy (async + aiosqlite) · structlog. Frontend: Vue 3 · Vite · Tailwind
CSS · shadcn-vue · Pinia · axios. Tests: pytest · Vitest · Playwright · axe-core.

## Keyboard

| Keys | Does |
|---|---|
| `⌘K` / `Ctrl+K` | Command palette — pages, pods, actions |
| `⌘J` / `Ctrl+J` | Ask Culprit, from any page |
| `g d` `g p` `g n` `g e` `g f` | Overview · Pods · Nodes · Events · Favorites |
| `?` | The shortcuts panel |
| `f` `/` | Focus the log search |
| `e` | Only what needs attention |
| `g` / `G` | Next / previous error |
| `j` / `k` | Line by line |
| `p` `c` | Pause the stream · clear it |

## Roadmap

- [x] **v2.0** — multi-cluster kubeconfig, SSE log streaming, LiteLLM, hexagonal backend
- [x] **v2.1** — bring-your-own cluster credentials · severity map on the log stream
- [x] **v2.2** — log filters and search share one row · permissions and roles
- [x] **v2.3** — events that fold
- [x] **v2.4** — cited AI answers · a docked panel that survives a click · text that follows the reader's font size · a way back that keeps your filters
- [ ] **v2.5** — Helm chart · single-binary mode · SQLite → Postgres
- [x] **v3.0** — plugin SDK (bearer / session / Teleport `tsh` / exec-credential / SSH tunnel)
- [ ] authenticated read-only share links

Open an issue if something matters to you — the roadmap follows what people
actually use.

## FAQ

<details>
<summary><b>Is it production-ready?</b></summary>

Yes for everything except the AI analyser, which depends entirely on the model
you point it at. The rest — hexagonal backend, typed API contracts, SSE log
streaming, an axe-core accessibility gate, and tests that drive real
subprocesses, real HTTP servers and the real Kubernetes SDK — runs entirely
offline.

</details>

<details>
<summary><b>Can I use my own model endpoint?</b></summary>

Yes. **Settings → AI → Add provider**, then pick a provider and paste the base
URL of any OpenAI-compatible endpoint — Ollama, vLLM, LM Studio. The panel
tells you whether that address is inside your network before you send anything.
Saved to SQLite, used on the next call, no restart.

</details>

<details>
<summary><b>Does it store my cluster credentials?</b></summary>

No. Culprit reads `KUBECONFIG` at runtime and never persists cluster
credentials. With the credentials plugin, your kubeconfig lives in a
per-session `0700` directory and is deleted on logout or when the process
reaps orphans. `API_TOKEN` sits in `backend/.env`, which is gitignored.

</details>

<details>
<summary><b>Does it write to my cluster?</b></summary>

Never. There is no code path in the backend that calls a mutating Kubernetes
API. Favourites are written to Culprit's own database.

</details>

<details>
<summary><b>Is there a Docker image?</b></summary>

Not yet — Helm chart and single-binary mode are next on the roadmap. Run the
single process directly after a frontend build: `bash scripts/start.sh --prod`
(or `python -m app.server` once `frontend/dist` exists). See [Quick start](#quick-start).

</details>

<details>
<summary><b>Why does the UI keep Kubernetes terms in English?</b></summary>

Because you need to be able to copy `CrashLoopBackOff` and paste it into a
search or a `kubectl` command. Culprit's own judgements — "needs a look",
"broken" — are translated; Kubernetes' vocabulary is not. The interface follows
your browser language (English or Chinese) and explains 40 of those terms
inline.

</details>

## Contributing

Any-size contribution is welcome — bugs, docs, code, provider adapters.

[`CONTRIBUTING.md`](./CONTRIBUTING.md) is the full guide: setup, the checks CI
runs, and the rules the code depends on (verdict over fields, read-only, a pure
`domain/` and `application/`, untrusted text stays untrusted, both locales). For
anything security related, see [`SECURITY.md`](./SECURITY.md) instead of an
issue.

Per-package guides: [`backend/README.md`](./backend/README.md) ·
[`frontend/README.md`](./frontend/README.md) · [`frontend/e2e/README.md`](./frontend/e2e/README.md)

<details>
<summary>Project layout</summary>

```text
Culprit/
├── backend/                   FastAPI · hexagonal architecture
│   ├── app/
│   │   ├── application/       use cases + ports
│   │   ├── domain/            entities · value objects · services
│   │   ├── infrastructure/    adapters: ai, auth, cache, config, crypto, k8s, logging, persistence
│   │   ├── interface/         api/v1/ (routers · DTOs · deps)
│   │   └── main.py
│   ├── tests/                 pytest — unit + integration
│   └── requirements.txt
├── frontend/                  Vue 3 + Vite + Tailwind + shadcn-vue
│   ├── src/
│   │   ├── components/        ui/, layout/, common/, pod/, log/, ai/
│   │   ├── views/             10 pages
│   │   ├── stores/            Pinia
│   │   ├── domain/            pure services: log folding, citations, formatting
│   │   ├── i18n/              en-US · zh-CN
│   │   └── styles/            design tokens
│   ├── e2e/                   Playwright — mocked UI specs + live-backend specs
│   └── package.json
├── assets/                    brand SVGs (generated) + README screenshots
├── scripts/gen-brand-assets.py
├── DESIGN.md · PRODUCT.md     design system and product position
├── LICENSE                    Apache-2.0
└── README.md · README.zh-CN.md
```

</details>

## Star history

<div align="center">

<a href="https://star-history.com/#mcgrapeng/Culprit&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=mcgrapeng/Culprit&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=mcgrapeng/Culprit&type=Date" />
    <img alt="Star history for mcgrapeng/Culprit" src="https://api.star-history.com/svg?repos=mcgrapeng/Culprit&type=Date" width="100%" />
  </picture>
</a>

</div>

---

<div align="center">

[Apache License 2.0](./LICENSE) © Culprit contributors

<br/>

[Issues](https://github.com/mcgrapeng/Culprit/issues) ·
[Releases](https://github.com/mcgrapeng/Culprit/releases) ·
[简体中文](./README.zh-CN.md)

</div>
