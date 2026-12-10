"""Prompt construction: the scope line exists so the model never mistakes a
filtered excerpt for the whole log."""

from app.infrastructure.ai.prompts.templates import build_user_prompt


class _Ref:
    cluster = "prod"
    namespace = "default"
    name = "web-0"


def test_scope_line_is_included_when_present():
    p = build_user_prompt("why?", _Ref(), ["a", "b"], scope="level>=error trace=9f2c")
    assert "# Scope: level>=error trace=9f2c" in p
    # The scope belongs in the head, before the logs themselves.
    assert p.index("# Scope:") < p.index("## Logs")


def test_scope_line_is_omitted_when_empty():
    p = build_user_prompt("why?", _Ref(), ["a"], scope="")
    assert "# Scope:" not in p


def test_head_still_states_pod_cluster_and_count():
    p = build_user_prompt("why?", _Ref(), ["a", "b"], scope="level>=error")
    assert "# Pod: default/web-0" in p
    assert "# Cluster: prod" in p
    assert "# Log lines: 2 (most recent last)" in p
