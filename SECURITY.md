# Security policy

Spotlight is a read-only console that holds credentials: the kubeconfig on the
server, per-session kubeconfigs for users who bring their own, and the API key
of the model configured in Settings. A vulnerability here can expose a cluster.
Please report it privately so it can be fixed before it is disclosed.

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

Use GitHub's private vulnerability reporting for this repository — the
**Security** tab, then **Report a vulnerability**. That opens a thread with the
maintainer only, keeps the details out of the public tracker until they are
fixed, and is the preferred route.

If that link is not visible to you, the feature is not enabled for you yet. In
that case open a normal issue with a title like "security" and **no details in
the body** — just a way to reach you. The maintainer will move the conversation
somewhere private and close the placeholder.

Please include what you found, how to reproduce it, and which commit or version
it affects. Say what you need for your own disclosure schedule and we will work
with it; a fix is what matters, and it is announced in the release notes.

No particular response time is promised — this is a self-hosted project with one
maintainer — but a report that reaches the right channel will be read.

## What counts

Of most interest, because it crosses a trust boundary the product promises to
hold:

- **Reading or writing outside the reader's own permissions.** Spotlight
  enforces its own permission codes (`pods.logs`, `ai.use`, …) and says a refusal
  is a refusal — a path that returns data the caller's role excludes, or that
  reports a permission denial as "this cluster has none", is a bug of this kind.
- **Reaching a cluster the reader was not given.** Per-session credentials live
  in a `0700` directory and must never fall back to the server's own kubeconfig.
  Anything that lets one session read another's cluster, or makes the operator's
  kubeconfig answer for a user who brought their own, is in scope.
- **Credential or key disclosure.** Cluster credentials never reach the
  database, the logs, or an API response. The model's API key is encrypted at
  rest and only ever returned masked. A leak through any of those is in scope.
- **Server-side request forgery through the credentials plugin.** A user
  supplies an API server address and the backend connects to it. The address is
  validated — `http`/`https` only, link-local and cloud metadata targets
  refused, plaintext `http` behind an explicit operator opt-in. A bypass is in
  scope.
- **Injection through untrusted content.** Log lines and AI answers are untrusted
  text, and the two render differently, so the property to attack differs with
  them. Log lines go through `v-html` on purpose — ANSI colour is the product —
  and are safe only because the text is entity-escaped and the class names around
  it come from a fixed map, never from the input. AI answers are parsed into a
  node tree and built as elements; there is no HTML string on that path. A way to
  get script to execute through either one is in scope.
- **Rate-limiter bypass.** The login limiter identifies callers by client IP and
  trusts `X-Forwarded-For` only from `TRUSTED_PROXY_IPS`. A way to evade it, or
  to forge a forwarded address, is in scope.

## Deliberately out of scope

- **Anything that requires operator misconfiguration**, such as `TRUSTED_PROXY_IPS=*`,
  `CREDENTIALS_ALLOW_HTTP=true`, `AI_ALLOW_INSECURE_API_BASE=true`, or running in
  open mode on a reachable network. These are documented trade-offs. Two of them
  warn loudly at startup — open mode logs `auth.open_mode`, an unset
  `TRUSTED_PROXY_IPS` logs `proxy.headers.disabled` — while
  `CREDENTIALS_ALLOW_HTTP` and `AI_ALLOW_INSECURE_API_BASE` are documented only
  in `backend/.env.example` and start quietly. If a setting's warning is missing
  when it should be there, or the setting does something other than its
  documentation says, that part is in scope.
- **A reader using Spotlight to do what their own Kubernetes RBAC already
  allows.** The console is read-only: it has no code path that calls a mutating
  Kubernetes API, and the cluster's own RBAC governs what each credential can
  read.
- **Self-hosted deployment hardening** (TLS termination, network policy, host
  access). The README and `backend/README.md` cover the settings Spotlight
  exposes; the rest belongs to the deployment.
- **Vulnerabilities in dependencies.** Report those upstream. If a dependency
  upgrade needs a change in this codebase to be safe, a regular issue or PR is
  the right place for it.

## Supported versions

Security fixes go to `master` and the next release. Only the most recent
release receives backports; older releases are not patched. Until the project
ships a first release from this repository, `master` is the only supported
version.
