"""Auth DTOs for the plugin-backed login flow (T7).

Login is driven by a pluggable provider (`token` / `teleport` / future
adapters). The frontend asks `/auth/status` for the active provider's
form fields, posts `{username, fields}` to `/auth/login`, picks a cluster
via `/auth/cluster`, and reads the kubeconfig the per-session pool wrote
under `session.dir/kubeconfig.yaml`.

Error mapping (see `routes/auth.py`):
  invalid_credentials → 401  {code, message}
  mfa_required        → 401  {code, message}
  bad_otp             → 401  {code, message}
  unavailable         → 503
  rate-limited        → 429
"""
from __future__ import annotations

from pydantic import BaseModel, Field


class LoginIn(BaseModel):
    """Login payload: username + dynamic form fields from the active provider."""

    username: str = Field(min_length=1, max_length=128)
    fields: dict[str, str] = Field(default_factory=dict)


class LoginOut(BaseModel):
    """Login response: success flag + kube clusters available after auth."""

    ok: bool
    kube_clusters: list[str] = []
    message: str = ""
    # Set when enumeration FAILED, as opposed to genuinely finding zero
    # clusters. The two must not be conflated: an empty list with no error
    # means "this account has no cluster", and the UI may proceed on the host
    # kubeconfig. An empty list *with* this set means "we could not ask" —
    # proceeding would silently show the server's own admin cluster to a user
    # who believes they are looking at their own.
    clusters_error: str | None = None


class ClusterSelectIn(BaseModel):
    """Pick a K8s cluster to log into.

    The name is whatever the active plugin lists. Teleport reports Kubernetes
    cluster names; the token plugin reports kubeconfig **context** names — and
    kubectl's default context name is `user@cluster`, EKS contexts are ARNs
    (`arn:aws:eks:…:cluster/name`). A whitelist of `A-Za-z0-9._-` rejected every
    one of those, so direct mode could log in and then never select a cluster:
    422 here, and every data route answering 409 「尚未选择集群」.

    What must still stay out: whitespace and control characters (the name is
    logged and handed to a subprocess as an argument), and a leading `-`,
    which `tsh kube login <name>` would read as an option.
    """

    cluster: str = Field(
        min_length=1,
        max_length=253,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._@:/-]*$",
    )


class ProviderFieldOut(BaseModel):
    """One form field the frontend should render."""

    name: str
    label: str
    type: str
    required: bool = True
    hint: str = ""


class ProviderInfoOut(BaseModel):
    """Active provider metadata for the login page."""

    id: str
    label: str
    fields: list[ProviderFieldOut]


class SessionInfoOut(BaseModel):
    """Per-session info returned in /auth/status when the caller is logged in."""

    username: str


class StatusOut(BaseModel):
    """Public status: tells the frontend whether/how to show a login form."""

    # True when an auth provider is registered (kept as a top-level bool for
    # the frontend's "configured?" check; the provider details live under
    # `provider`).
    configured: bool
    provider: ProviderInfoOut | None = None
    # True when the server demands authentication. False in open mode.
    auth_required: bool
    # True when THIS HTTP caller has a valid session (cookie or bearer).
    client_session: bool
    # Session info (only populated when client_session=True).
    session: SessionInfoOut | None = None
    # The caller's effective permission codes (only populated when
    # client_session=True). The frontend uses them to hide what the caller
    # may not do; the server enforces the same codes on every route.
    permissions: list[str] = []
