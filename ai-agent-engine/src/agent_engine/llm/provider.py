from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(slots=True)
class LLMUsage:
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None


@dataclass(slots=True)
class LLMResponse:
    payload: dict[str, Any]
    model: str
    latency_ms: int
    usage: LLMUsage


@dataclass(slots=True)
class LLMToolCall:
    id: str
    name: str
    arguments: str


@dataclass(slots=True)
class LLMToolResponse:
    content: str | None
    tool_calls: list[LLMToolCall]
    model: str
    latency_ms: int
    usage: LLMUsage


class LLMProvider(Protocol):
    """Protocol for providers that can return structured JSON payloads."""

    def generate_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
    ) -> LLMResponse: ...


__all__ = ["LLMProvider", "LLMResponse", "LLMToolCall", "LLMToolResponse", "LLMUsage"]
