# Spotlight · Backend

FastAPI service that powers Spotlight's UI.
Hexagonal architecture — `application/` (use cases) on top of `domain/` (pure),
with adapters in `infrastructure/` and `interface/`.

## Run

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.server --reload --port 8002
```

`data/` is created on first start (it is gitignored), so a fresh clone boots
without any setup.

OpenAPI: <http://127.0.0.1:8002/docs> · JSON spec: `/openapi.json` · health: `/healthz`.

`python -m app.server` rather than `uvicorn app.main:app`: `TRUSTED_PROXY_IPS` is
a **uvicorn** setting (`forwarded_allow_ips`), so only the bundled entrypoint can
apply it. Behind a reverse proxy, the bare uvicorn form silently ignores it and
the login rate limiter buckets every user into one.

## Test

```bash
pytest -q                       # all unit + integration
pytest --cov=app --cov-report=term-missing
```

Some tests are not mocks: `test_teleport_real_binary.py` builds an executable
and drives it through a real PTY, `test_client_ip_real.py` starts a real uvicorn
behind a real proxy, and `test_stale_context_live.py` serves over a real socket.
They need no cluster and no network beyond `127.0.0.1`.

## Permissions

Spotlight gates its own features with a small RBAC model: a **permission** is
a code (`pods.read`, `pods.logs`, `ai.use`, `users.manage`, …), a
**role** is a named set of codes, and a **user** is an auth-plugin username
plus the roles granted to it. The codes are about *Spotlight*, not about the
cluster behind it — the K8s side is already limited by each session's own
kubeconfig credentials.

- Catalog: `app/domain/value_objects/permissions.py` — the 12 codes that exist.
- Built-in roles: `admin` (everything), `user` (everything but the admin
  surface), `viewer` (read-only, deliberately **without** `pods.logs` — log
  content is the sensitive half of a cluster read). Seeded on startup; `admin`
  is immutable.
- A username nobody assigned a role to keeps today's behaviour: the `user`
  role. Locking somebody out is an explicit act (`disabled`).
- `ADMIN_USERS=alice,bob` in `.env` grants the admin role to those
  usernames — the bootstrap, since otherwise the first deployment would have
  nobody able to grant the admin role to anybody.

`/ai/analyze` requires **both** `ai.use` and `pods.logs`: it sends log content
to a model, so anyone who may use it could already read the logs. Enforced in
code, not left to the built-in roles — a custom role can be built any way an
operator likes.

| Endpoint (under `/api/v1`) | Needs |
|---|---|
| `GET /permissions/me` | any signed-in caller — the codes the UI should honour |
| `GET /permissions/catalog` | any signed-in caller |
| `GET`/`POST` `/permissions/roles`, `PUT`/`DELETE` `/permissions/roles/{id}` | `roles.manage` |
| `GET /permissions/users`, `PUT /permissions/users/{username}` | `users.manage` |

`GET /auth/status` also carries the caller's `permissions`, so the frontend
needs one call on boot instead of two. The server enforces the same codes on
the routes that already existed (`/clusters`, `/pods`, `/pods/{ns}/{name}/logs`,
`/nodes`, `/events`, `/favorites`, `/ai/*`); the frontend only uses them
to hide what the caller cannot do.

## Auth plugins

Three plugins ship in `app/infrastructure/auth/plugins/`: `token` (shared
`API_TOKEN`), `teleport` (per-session `tsh login`) and `credentials` (the user
pastes their own kubeconfig, or an API server plus a token / account +
password). An empty `AUTH_PROVIDER` is open mode — no login, and a startup
warning says so. Add a plugin by implementing `AuthPlugin` and registering it in
that package's `REGISTRY`.

Per-session credentials live in a `0700` directory under `data/sessions/`,
are never written to the database or the logs, and are removed on logout.
Orphan directories from a crashed run are reaped at startup.

## CI

`.github/workflows/ci.yml` runs three jobs: backend tests (Python 3.13 and
3.14), frontend unit + typecheck, and e2e (real Chromium against a live backend
and two fake apiservers, see `frontend/e2e/README.md`).

## Layout

```
app/
├── application/      commands · queries · handlers · ports (inbound / outbound)
├── domain/           entities · value objects · domain services
├── infrastructure/   adapters: ai, auth, cache, config, crypto, k8s, logging, persistence
├── interface/api/    FastAPI routers, DTOs, deps, middleware
└── main.py           app factory + lifespan
```

> **Architectural rule:** `domain/` and `application/` never import `kubernetes`
> or `litellm`. Everything crosses a port declared in `application/ports/`. To
> add a new auth provider, LLM, or log source — implement the matching adapter
> and register it.

> **Read-only rule:** no code path calls a mutating Kubernetes API. Spotlight
> never writes to your cluster; the only thing it writes is its own database.
