"""AI use cases: provider CRUD + log analysis.

Business rules (single source of truth):
- A provider can be `enabled` only if no other provider is currently `enabled`.
  At most one active provider at any time.
- `is_default` is independent of `enabled` (so the UI can show a "default" hint
  even before the user activates it). At most one default.
- analyze_logs() rejects disabled or unknown providers; uses the provider row as
  configured (no fallback).
"""
from __future__ import annotations
from dataclasses import replace
from typing import AsyncIterator

from app.application.dto import AIAnalyzeOut
from app.application.ports.outbound import AIRepositoryPort
from app.domain.entities.ai import AIAnalysisRequest, AIProviderConfig
from app.domain.value_objects.primitives import ResourceRef


class SingleActiveProviderError(ValueError):
    """Raised when an operation would result in >1 enabled providers."""


def _is_placeholder_key(key: str) -> bool:
    """Whether the key means "the caller did not type one".

    The API only ever hands out a masked key, so an edit round-trip carries
    `sk-a***b3cd` — a truthy string that is not a key. A real key never
    contains the mask.
    """
    return not key or "***" in key


class AIUseCases:
    def __init__(self, repo: AIRepositoryPort, *, allow_insecure_api_base: bool = False):
        self._repo = repo
        # An operator's explicit opt-in for a model with no TLS listener. The
        # policy lives in the composition root, not here: the use case only
        # carries it to the entity, which owns the rule.
        self._allow_insecure_api_base = allow_insecure_api_base

    async def list_providers(self) -> list[AIProviderConfig]:
        """Return ALL providers (including disabled) so the UI can manage them."""
        return await self._repo.list_providers()

    async def list_enabled_providers(self) -> list[AIProviderConfig]:
        """Return only currently-active providers (used for log analysis)."""
        return [p for p in await self._repo.list_providers() if p.enabled]

    async def upsert_provider(self, cfg: AIProviderConfig) -> AIProviderConfig:
        if cfg.id is not None:
            # The API only ever hands out a MASKED key, so an edit round-trip
            # can never carry the plaintext one. An empty key in the payload
            # means "keep the stored key", not "erase it" — and the merge has
            # to happen before validate(), which would otherwise reject the
            # edit outright ("api_key required").
            stored = await self._repo.get_provider(cfg.id)
            # "Keep the stored key" is an EMPTY key or the MASKED one the
            # API handed out (sk-a***b3cd) — a client that round-trips the
            # masked value would otherwise overwrite the secret with the
            # mask. The provider type has to match too: an OpenAI key
            # re-attached to another provider would be sent to it.
            #
            # And so does the DESTINATION: the stored key belongs to the
            # stored api_base. Re-attaching it to another endpoint would
            # ship the operator's key to whoever chose that endpoint, and
            # anyone who can edit a provider can choose one.
            if stored is not None and _is_placeholder_key(cfg.api_key):
                if (cfg.api_base or "") != (stored.api_base or ""):
                    # Ollama has no key to protect, so a moved local
                    # endpoint is not a problem.
                    if cfg.provider != "ollama":
                        raise ValueError(
                            "api_base 已变更：请重新输入该端点的 API Key"
                        )
                elif stored.provider == cfg.provider:
                    cfg = replace(cfg, api_key=stored.api_key)
        cfg.validate(allow_insecure_api_base=self._allow_insecure_api_base)
        if cfg.enabled and not await self._can_enable(cfg.id):
            raise SingleActiveProviderError(
                "已有启用的 AI 模型，请先禁用后再切换（系统限制同时只可启用一个模型）。"
            )
        if cfg.id is None:
            return await self._repo.add_provider(cfg)
        return await self._repo.update_provider(cfg)

    async def delete_provider(self, provider_id: int) -> bool:
        return await self._repo.remove_provider(provider_id)

    async def set_default(self, provider_id: int) -> AIProviderConfig:
        return await self._repo.set_default(provider_id)

    async def analyze_logs(
        self, provider_id: int, ref: ResourceRef,
        log_lines: list[str], question: str, scope: str = "",
    ) -> AIAnalyzeOut:
        cfg = await self._repo.get_provider(provider_id)
        if cfg is None:
            raise ValueError(f"ai provider {provider_id} not found")
        if not cfg.enabled:
            raise ValueError(f"ai provider {cfg.name} is disabled")

        # The UI lets the reader choose how much to send (100 / 200 / 500
        # lines). This bound used to be 200 while the panel advertised 500 —
        # picking 500 silently sent 200, contradicting the product promise
        # that the reader decides what leaves their machine. Keep the largest
        # preset; the DTO's 2000-line ceiling still guards the transport.
        bounded = self._bounded(log_lines)
        req = AIAnalysisRequest(
            provider_id=provider_id, pod_ref=ref, log_lines=bounded,
            question=question, scope=scope,
        )
        result = await self._repo.analyze(cfg, req)
        return AIAnalyzeOut(
            answer=result.answer,
            model=result.model,
            latency_ms=result.latency_ms or 0,
            input_tokens=result.input_tokens,
            output_tokens=result.output_tokens,
        )

    @staticmethod
    def _bounded(log_lines: list[str]) -> list[str]:
        return log_lines[-500:]

    async def check_analyze(self, provider_id: int) -> AIProviderConfig:
        """Validate the provider BEFORE the stream starts (mirror of check_ask)."""
        return await self._require_enabled_provider(provider_id)

    async def analyze_stream(
        self, provider_id: int, ref: ResourceRef,
        log_lines: list[str], question: str, scope: str = "",
    ) -> AsyncIterator[str]:
        """The same analysis as `analyze_logs`, yielding text as it arrives.

        Streaming is not for the looks: a 500-line analysis regularly runs
        past the provider's hard timeout, and a whole-JSON answer means a
        timeout loses everything the model already wrote. Streamed, the
        reader keeps the written part.
        """
        cfg = await self._require_enabled_provider(provider_id)
        req = AIAnalysisRequest(
            provider_id=provider_id, pod_ref=ref, log_lines=self._bounded(log_lines),
            question=question, scope=scope,
        )
        async for text in self._repo.stream_analyze(cfg, req):
            yield text

    async def ask(
        self, provider_id: int, question: str, context: str,
    ) -> AIAnalyzeOut:
        """Answer a cluster-level question against a context snapshot."""
        cfg = await self._require_enabled_provider(provider_id)
        if not context.strip():
            raise ValueError("context is required to answer a cluster-level question")
        req = AIAnalysisRequest(
            provider_id=provider_id,
            pod_ref=ResourceRef(cluster="", namespace="", kind="Cluster", name=""),
            log_lines=[],
            question=question,
            context=context,
        )
        result = await self._repo.analyze(cfg, req)
        return AIAnalyzeOut(
            answer=result.answer,
            model=result.model,
            latency_ms=result.latency_ms or 0,
            input_tokens=result.input_tokens,
            output_tokens=result.output_tokens,
        )

    async def check_ask(self, provider_id: int, context: str) -> AIProviderConfig:
        """Validate a cluster-level ask BEFORE the response starts.

        The streaming route has to answer 400 for a missing or disabled
        provider, but it cannot wait for the first token to find out — by
        then the response has already begun and the only way to report a
        failure is a broken stream. This is the same check `ask` does,
        hoisted so the route can run it first.
        """
        if not context.strip():
            raise ValueError("context is required to answer a cluster-level question")
        return await self._require_enabled_provider(provider_id)

    async def ask_stream(
        self, provider_id: int, question: str, context: str,
    ) -> AsyncIterator[str]:
        """Answer a cluster-level question, yielding the text as it arrives.

        The wait is the problem this solves: a cluster-level question
        takes the model tens of seconds, and a spinner for that long
        looks exactly like a hang. Run `check_ask` first so a bad
        provider is a 400 rather than a stream that dies mid-flight.
        """
        cfg = await self._require_enabled_provider(provider_id)
        if not context.strip():
            raise ValueError("context is required to answer a cluster-level question")
        req = AIAnalysisRequest(
            provider_id=provider_id,
            pod_ref=ResourceRef(cluster="", namespace="", kind="Cluster", name=""),
            log_lines=[],
            question=question,
            context=context,
        )
        async for text in self._repo.stream_analyze(cfg, req):
            yield text

    async def _require_enabled_provider(self, provider_id: int) -> AIProviderConfig:
        cfg = await self._repo.get_provider(provider_id)
        if cfg is None:
            raise ValueError(f"ai provider {provider_id} not found")
        if not cfg.enabled:
            raise ValueError(f"ai provider {cfg.name} is disabled")
        return cfg

    async def _can_enable(self, exclude_id: int | None) -> bool:
        """True if enabling `exclude_id` (None for a new row) keeps active count ≤1."""
        for p in await self._repo.list_providers():
            if not p.enabled:
                continue
            if exclude_id is not None and p.id == exclude_id:
                continue
            return False
        return True