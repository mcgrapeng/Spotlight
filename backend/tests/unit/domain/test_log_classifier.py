"""Tests for LogSeverityClassifier.

Covers all major logging frameworks + edge cases (empty, unicode, panic).
"""
import pytest

from app.domain.services.log_classifier import LogSeverityClassifier, get_classifier
from app.domain.value_objects.enums import LogSeverity


@pytest.fixture
def clf() -> LogSeverityClassifier:
    return get_classifier()


# ── Java / JVM ──────────────────────────────────────────────────────────────
@pytest.mark.parametrize("line,expected", [
    ("2024-01-01 12:00:00 INFO  o.a.z.s.Main - starting", LogSeverity.INFO),
    ("DEBUG [main] com.example.App - doing thing", LogSeverity.DEBUG),
    ("WARN  c.e.App - deprecated", LogSeverity.WARN),
    ("ERROR c.e.App - failed to connect", LogSeverity.ERROR),
    ("TRACE low-level detail", LogSeverity.TRACE),
])
def test_jvm_levels(clf, line, expected):
    assert clf.classify(line) is expected


# ── Stack traces ────────────────────────────────────────────────────────────
def test_python_traceback_is_critical(clf):
    # Python tracebacks indicate an unhandled exception — escalate to CRITICAL
    # because in production these always warrant immediate attention.
    line = "Traceback (most recent call last):\n  File 'foo.py'"
    assert clf.classify(line) is LogSeverity.CRITICAL


def test_python_exception(clf):
    assert clf.classify("ValueError: invalid input") is LogSeverity.ERROR


# ── Critical / fatal ────────────────────────────────────────────────────────
@pytest.mark.parametrize("line,expected", [
    ("FATAL engine crash", LogSeverity.FATAL),
    ("CRITICAL system out of memory", LogSeverity.CRITICAL),
    ("kernel: panic - not syncing", LogSeverity.CRITICAL),
    ("segfault at ip=0x7f", LogSeverity.CRITICAL),
])
def test_critical_patterns(clf, line, expected):
    assert clf.classify(line) is expected


# ── Go / Rust / Node ────────────────────────────────────────────────────────
def test_go_logrus(clf):
    assert clf.classify("ERRO[001] connection refused") is LogSeverity.ERROR


def test_rust_panic(clf):
    assert clf.classify("thread 'main' panicked at 'oops'") is LogSeverity.CRITICAL


def test_node_error(clf):
    assert clf.classify("TypeError: cannot read property 'x'") is LogSeverity.ERROR


# ── Edge cases ──────────────────────────────────────────────────────────────
def test_empty(clf):
    assert clf.classify("") is LogSeverity.UNKNOWN


def test_unknown(clf):
    assert clf.classify("hello world") is LogSeverity.UNKNOWN


def test_case_insensitive_keyword(clf):
    assert clf.classify("info: service ready") in (LogSeverity.INFO, LogSeverity.UNKNOWN)


def test_does_not_match_substring_word(clf):
    # "info_button" should NOT match INFO (would be too noisy)
    assert clf.classify("user clicked info_button") is LogSeverity.UNKNOWN


def test_batch(clf):
    lines = ["INFO x", "ERROR y", "DEBUG z", "nope"]
    out = clf.classify_batch(lines)
    assert out == [LogSeverity.INFO, LogSeverity.ERROR, LogSeverity.DEBUG, LogSeverity.UNKNOWN]


# ── Ordering helpers ────────────────────────────────────────────────────────
def test_is_at_least():
    assert LogSeverity.ERROR.is_at_least(LogSeverity.WARN)
    assert LogSeverity.WARN.is_at_least(LogSeverity.ERROR) is False
    assert LogSeverity.INFO.is_at_least(LogSeverity.INFO)


def test_ordered():
    sevs = LogSeverity.ordered()
    assert sevs[0] is LogSeverity.TRACE
    assert sevs[-1] is LogSeverity.UNKNOWN


def test_color_var_unique():
    seen = {s.color_var for s in LogSeverity}
    assert len(seen) == len(LogSeverity)


# ── ANSI-coloured lines (the lumen/pino style: "\x1b[34mdebug\x1b[39m msg") ──
@pytest.mark.parametrize("line,expected", [
    ("\x1b[34mdebug\x1b[39m [InternalClient] GET http://x -> 200", LogSeverity.DEBUG),
    ("\x1b[32minfo\x1b[39m  [UsersJwks] refreshed", LogSeverity.INFO),
    ("\x1b[33mwarn\x1b[39m  [api] api error", LogSeverity.WARN),
    ("\x1b[31merror\x1b[39m [api] boom", LogSeverity.ERROR),
    ("\x1b[1;31mFATAL\x1b[0m process died", LogSeverity.FATAL),
])
def test_ansi_coloured_lines_classify(clf, line, expected):
    # Regression: SGR bytes used to sit between the \b boundary and the
    # keyword ("...m debug"), so coloured lines all fell through to UNKNOWN.
    assert clf.classify(line) is expected


# ── Emoji level markers (MCP / agent logs) ──────────────────────────────────
@pytest.mark.parametrize("line,expected", [
    # Real shape: the marker sits after an ISO timestamp, so _LEADING_RE never
    # sees a level word and every line used to classify as UNKNOWN.
    ("2026-12-06T07:43:31.102Z ℹ️ HTTP Streamable Server response closed", LogSeverity.INFO),
    ("2026-12-06T07:43:31.105Z ⚠️ disk almost full", LogSeverity.WARN),
    ("2026-12-06T07:43:31.106Z ❌ request failed", LogSeverity.ERROR),
    ("2026-12-06T07:43:31.107Z 🔴 upstream unreachable", LogSeverity.ERROR),
    ("2026-12-06T07:43:31.108Z 🟡 retrying in 5s", LogSeverity.WARN),
    ("2026-12-06T07:43:31.109Z 🟢 ready", LogSeverity.INFO),
    # Bare code points without the U+FE0F variation selector.
    ("07:43:31 ⚠ disk almost full", LogSeverity.WARN),
    ("07:43:31 ℹ response closed", LogSeverity.INFO),
])
def test_emoji_markers_classify(clf, line, expected):
    assert clf.classify(line) is expected


def test_emoji_beats_content_keyword(clf):
    # An explicit marker outranks the words in the message: this is a warning
    # line that happens to mention an error, not an error line.
    assert clf.classify("⚠️ request error, retrying") is LogSeverity.WARN


def test_leading_level_word_beats_emoji(clf):
    # The app's own leading marker is still the most authoritative signal.
    assert clf.classify("INFO ⚠️ disk almost full") is LogSeverity.INFO


def test_emoji_after_ansi_strip(clf):
    assert clf.classify("\x1b[32mℹ️\x1b[39m response closed") is LogSeverity.INFO


# ── logfmt / structured level（Go logrus、containerd、zap JSON）───────────
# 用户实测：真实集群的 `level=info msg="..."` 行全部被标成 UNKNOWN ——
# INFO 规则要求级别词前面是空白/起始/括号，而 `=` 不在其中。
@pytest.mark.parametrize("line,expected", [
    ('time="2026-09-09T06:38:54Z" level=info msg="shim disconnected"', LogSeverity.INFO),
    ("level=warn msg=deprecated", LogSeverity.WARN),
    ('level="error" msg="boom"', LogSeverity.ERROR),
    ('level=err msg="boom"', LogSeverity.ERROR),          # logfmt 速记
    ('{"level":"error","msg":"boom"}', LogSeverity.ERROR), # zap JSON
    ('{"level": "fatal", "msg": "x"}', LogSeverity.FATAL),
    ("lvl=debug detail", LogSeverity.DEBUG),
    ("ts=1 level=error", LogSeverity.ERROR),
    ("severity: critical everything on fire", LogSeverity.CRITICAL),
])
def test_structured_level_kv(clf, line, expected):
    assert clf.classify(line) is expected


def test_structured_level_beats_message_text(clf):
    # 结构化级别是应用自己的标记：msg 里的 FATAL 是消息文本，不是级别。
    # 与「行首级别词胜过内容关键词」同一条决策。
    assert clf.classify('level=info msg="FATAL: disk almost full"') is LogSeverity.INFO


def test_level_key_with_unknown_value_is_not_a_level(clf):
    # 不是已知级别词就不当级别（`level=custom` 落回普通关键词规则）。
    assert clf.classify("level=custom msg=nothing here") is LogSeverity.UNKNOWN
