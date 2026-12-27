from __future__ import annotations

import json
import os
import time
from datetime import UTC, datetime
from typing import Any, Callable

from agent_engine.context.context_builder import ContextBuilder
from agent_engine.harness.agent_state import AgentState
from agent_engine.llm.openai_provider import OpenAIProvider
from agent_engine.llm.provider import LLMProvider
from agent_engine.tools.executor import ToolExecutor
from agent_engine.tools.registry import ToolRegistry
from agent_engine.reviewers.logic_reviewer import LogicReviewer
from agent_engine.reviewers.prompts import build_user_prompt, reviewer_prompts
from agent_engine.reviewers.quality_reviewer import QualityReviewer
from agent_engine.reviewers.security_reviewer import SecurityReviewer
from agent_engine.validators.review_validator import ReviewValidator


class ReviewAgent:
    """Domain agent that performs one full pull-request review."""

    def __init__(
        self,
        context_builder: ContextBuilder | None = None,
        llm_provider: LLMProvider | None = None,
        validator: ReviewValidator | None = None,
        model_name: str | None = None,
        tool_registry: ToolRegistry | None = None,
        tool_executor: ToolExecutor | None = None,
        max_tool_iterations: int = 5,
        execution_callback: Callable[[dict[str, Any]], None] | None = None,
    ) -> None:
        self.context_builder = context_builder or ContextBuilder()
        self.llm_provider = llm_provider or self._provider_from_env(model_name=model_name)
        self.validator = validator or ReviewValidator()
        self.tool_registry = tool_registry or ToolRegistry()
        self.tool_executor = tool_executor
        self.max_tool_iterations = max(1, max_tool_iterations)
        self.execution_callback = execution_callback
        self.fallback_reviewers = [LogicReviewer(), SecurityReviewer(), QualityReviewer()]

    def step(self, state: AgentState) -> AgentState:
        if state.status in {"completed", "partial", "failed"}:
            return state

        self._emit_execution("node_started", "context-builder", "Building review context.")
        context_started = time.monotonic()
        try:
            state.context = self.context_builder.build(state.task)
        except Exception as exc:  # noqa: BLE001
            self._emit_execution("node_failed", "context-builder", "Context building failed.",
                                 status="failed", error_message=str(exc)[:2000])
            raise
        self._emit_execution(
            "node_completed", "context-builder", "Review context built.", status="completed",
            summary="Diff-first context constructed.",
            metadata={"context_chars": state.context.get("context_chars", 0),
                      "context_budget": state.context.get("context_budget", 0),
                      "duration_ms": int((time.monotonic() - context_started) * 1000)},
        )
        state.metadata.setdefault("run_id", state.run_id)
        state.metadata.setdefault("context", {
            "chars": state.context.get("context_chars", 0),
            "budget": state.context.get("context_budget", 0),
            "truncated": state.context.get("context_truncated", False),
            "diff_parse_errors": len(state.context.get("parsed_diff", {}).get("errors", [])),
        })
        state.messages.append({"role": "system", "content": "Review run initialized", "run_id": state.run_id})
        raw_findings: list[dict[str, Any]] = []
        llm_metadata: dict[str, Any] = {
            "model": None, "total_latency_ms": 0, "total_prompt_tokens": 0,
            "total_completion_tokens": 0, "total_tokens": 0, "usage_available": self.llm_provider is not None,
        }
        successful_reviewers = 0
        failed_reviewers: list[str] = []
        self._tool_node_active = False
        tool_node_failed = False
        reviewers_started = time.monotonic()
        self._emit_execution("node_started", "review-agents", "Starting sequential reviewers.")

        if self.llm_provider is not None:
            for prompt_config in reviewer_prompts():
                reviewer_started = time.monotonic()
                reviewer_name = prompt_config["name"]
                user_prompt = build_user_prompt(state.context, reviewer_name=reviewer_name, focus=prompt_config["focus"])
                state.messages.append({"role": "assistant", "name": reviewer_name, "content": user_prompt})
                try:
                    tool_schemas = self.tool_registry.to_openai_tools()
                    if tool_schemas and callable(getattr(self.llm_provider, "generate_with_tools", None)):
                        payload, response_metadata, conversation = self._generate_with_tools(
                            system_prompt=prompt_config["system_prompt"], user_prompt=user_prompt, tools=tool_schemas,
                        )
                        state.messages.extend({**message, "name": reviewer_name} for message in conversation)
                        response_model = response_metadata["model"]
                        response_latency = response_metadata["latency_ms"]
                        response_prompt_tokens = response_metadata["prompt_tokens"]
                        response_completion_tokens = response_metadata["completion_tokens"]
                        response_total_tokens = response_metadata["total_tokens"]
                    else:
                        response = self.llm_provider.generate_structured(
                            system_prompt=prompt_config["system_prompt"], user_prompt=user_prompt,
                        )
                        payload = response.payload
                        response_model = response.model
                        response_latency = response.latency_ms
                        response_prompt_tokens = response.usage.prompt_tokens
                        response_completion_tokens = response.usage.completion_tokens
                        response_total_tokens = response.usage.total_tokens
                except Exception as exc:  # noqa: BLE001
                    failed_reviewers.append(reviewer_name)
                    state.errors.append(f"LLM reviewer '{reviewer_name}' failed: {exc}")
                    if self._tool_node_active and not tool_node_failed:
                        tool_node_failed = True
                    self._emit_execution(
                        "log", "review-agents", f"{reviewer_name} reviewer failed.", level="error",
                        metadata={"reviewer": reviewer_name, "phase": "failed",
                                  "duration_ms": int((time.monotonic() - reviewer_started) * 1000),
                                  "error": str(exc)[:1000]},
                    )
                    continue

                llm_metadata["model"] = response_model
                successful_reviewers += 1
                llm_metadata["total_latency_ms"] += response_latency
                for key, response_tokens in (
                    ("total_prompt_tokens", response_prompt_tokens),
                    ("total_completion_tokens", response_completion_tokens),
                    ("total_tokens", response_total_tokens),
                ):
                    if response_tokens is None:
                        llm_metadata["usage_available"] = False
                    elif llm_metadata["usage_available"]:
                        llm_metadata[key] += response_tokens
                self._emit_execution(
                    "log", "review-agents", f"{reviewer_name} reviewer completed.", level="success",
                    metadata={"reviewer": reviewer_name, "phase": "completed",
                              "duration_ms": response_latency, "token_usage": response_total_tokens},
                )
                state.messages.append({"role": "assistant", "name": reviewer_name, "content": payload})
                findings = payload.get("findings", [])
                if isinstance(findings, list):
                    for finding in findings:
                        if isinstance(finding, dict):
                            finding.setdefault("reviewer", reviewer_name)
                            raw_findings.append(finding)
            if failed_reviewers:
                llm_metadata["usage_available"] = False
            if not llm_metadata["usage_available"]:
                llm_metadata["total_prompt_tokens"] = None
                llm_metadata["total_completion_tokens"] = None
                llm_metadata["total_tokens"] = None
            del llm_metadata["usage_available"]
            state.metadata["llm"] = llm_metadata
        else:
            # Rule-based fallback reviewers do not report provider usage.
            llm_metadata["total_prompt_tokens"] = None
            llm_metadata["total_completion_tokens"] = None
            llm_metadata["total_tokens"] = None
            for reviewer in self.fallback_reviewers:
                review_method = getattr(reviewer, "review", None)
                if callable(review_method):
                    raw_findings.extend(review_method(state.context))

        if self._tool_node_active:
            tool_status = "failed" if tool_node_failed else "completed"
            self._emit_execution(
                "node_failed" if tool_node_failed else "node_completed", "repository-tools",
                "Repository tool loop failed." if tool_node_failed else "Repository tool loop completed.",
                status=tool_status,
                summary=f"{len(getattr(self.tool_executor, 'logs', []))} repository tool call(s).",
                error_message="A reviewer tool interaction failed." if tool_node_failed else None,
                metadata={"tool_calls": len(getattr(self.tool_executor, "logs", []))},
            )
        else:
            self._emit_execution(
                "node_not_applicable", "repository-tools", "No repository tool call was needed.",
                status="not_applicable", not_applicable_reason="No model-requested repository tool call occurred.",
            )

        if self.llm_provider is not None:
            reviewer_status = "failed" if successful_reviewers == 0 else ("partial" if failed_reviewers else "completed")
        else:
            reviewer_status = "completed"
        self._emit_execution(
            {"completed": "node_completed", "partial": "node_partial", "failed": "node_failed"}[reviewer_status],
            "review-agents", "Reviewer group finished.", status=reviewer_status,
            summary=f"{successful_reviewers} reviewer(s) completed; {len(failed_reviewers)} failed.",
            error_message="; ".join(state.errors)[:2000] if failed_reviewers else None,
            token_usage=llm_metadata["total_tokens"],
            metadata={"successful_reviewers": successful_reviewers, "failed_reviewers": failed_reviewers,
                      "duration_ms": int((time.monotonic() - reviewers_started) * 1000)},
        )

        self._emit_execution("node_started", "validate-findings", "Validating review findings.")
        validation_started = time.monotonic()
        try:
            state.findings = self.validator.validate(raw_findings, context=state.context)
        except Exception as exc:  # noqa: BLE001
            self._emit_execution("node_failed", "validate-findings", "Finding validation failed.",
                                 status="failed", error_message=str(exc)[:2000])
            raise
        self._emit_execution(
            "node_completed", "validate-findings", "Findings validated.", status="completed",
            summary=f"{len(state.findings)} valid finding(s).",
            metadata={"finding_count": len(state.findings),
                      "duration_ms": int((time.monotonic() - validation_started) * 1000)},
        )
        state.metadata["review"] = {"finding_count": len(state.findings), "failed_reviewers": len(failed_reviewers)}
        state.status = reviewer_status
        state.messages.append({"role": "assistant", "content": {"status": state.status, "findings": len(state.findings)}})
        return state

    def _emit_execution(
        self,
        event_type: str,
        node_id: str,
        message: str,
        *,
        status: str | None = None,
        level: str | None = None,
        summary: str | None = None,
        error_message: str | None = None,
        token_usage: int | None = None,
        not_applicable_reason: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        if self.execution_callback is None:
            return
        self.execution_callback({
            "event_type": event_type, "node_id": node_id, "message": message,
            "occurred_at": datetime.now(UTC).isoformat(), "status": status, "level": level,
            "summary": summary, "error_message": error_message, "token_usage": token_usage,
            "not_applicable_reason": not_applicable_reason, "metadata": metadata or {},
        })

    def _generate_with_tools(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        tools: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
        generate = getattr(self.llm_provider, "generate_with_tools")
        conversation: list[dict[str, Any]] = [
            {"role": "system", "content": system_prompt + " Use the available repository tools when you need source or test evidence; do not guess file contents."},
            {"role": "user", "content": user_prompt},
        ]
        usage: dict[str, Any] = {
            "model": None,
            "latency_ms": 0,
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "total_tokens": 0,
            "usage_available": True,
        }

        for _ in range(self.max_tool_iterations):
            response = generate(messages=conversation, tools=tools)
            usage["model"] = response.model
            usage["latency_ms"] += response.latency_ms
            for key, response_tokens in (
                ("prompt_tokens", response.usage.prompt_tokens),
                ("completion_tokens", response.usage.completion_tokens),
                ("total_tokens", response.usage.total_tokens),
            ):
                if response_tokens is None:
                    usage["usage_available"] = False
                elif usage["usage_available"]:
                    usage[key] += response_tokens
            if not usage["usage_available"]:
                usage["prompt_tokens"] = None
                usage["completion_tokens"] = None
                usage["total_tokens"] = None

            if not response.tool_calls:
                content = response.content
                if not isinstance(content, str) or not content.strip():
                    raise ValueError("Model returned neither tool calls nor a final review")
                try:
                    payload = json.loads(content)
                except (TypeError, json.JSONDecodeError) as exc:
                    raise ValueError("Model returned invalid JSON after tool use") from exc
                if not isinstance(payload, dict):
                    raise ValueError("Model final response must be a JSON object")
                if not isinstance(payload.get("findings"), list):
                    raise ValueError("Model final response must contain a findings array")
                conversation.append({"role": "assistant", "content": content})
                usage.pop("usage_available", None)
                return payload, usage, conversation[2:]

            assistant_calls = [
                {
                    "id": call.id,
                    "type": "function",
                    "function": {"name": call.name, "arguments": call.arguments},
                }
                for call in response.tool_calls
            ]
            conversation.append({"role": "assistant", "content": response.content, "tool_calls": assistant_calls})
            if self.tool_executor is None:
                raise RuntimeError("Model requested tools but no ToolExecutor is configured")

            for call in response.tool_calls:
                if not self._tool_node_active:
                    self._tool_node_active = True
                    self._emit_execution("node_started", "repository-tools", "Model requested a repository tool.")
                try:
                    args = json.loads(call.arguments)
                    if not isinstance(args, dict):
                        raise ValueError("Tool arguments must be a JSON object")
                    result = self.tool_executor.execute(call.name, args, call_id=call.id)
                except (TypeError, ValueError, json.JSONDecodeError) as exc:
                    result = self.tool_executor.execute(call.name, {}, call_id=call.id)
                    tool_result = result.get("result", {})
                    error = tool_result.get("error") if isinstance(tool_result, dict) else None
                    if isinstance(error, dict) and error.get("code") == "invalid_arguments":
                        error["message"] = str(exc)
                tool_result = result.get("result", {})
                tool_ok = bool(tool_result.get("ok", True)) if isinstance(tool_result, dict) else False
                self._emit_execution(
                    "tool_call", "repository-tools", f"Tool {call.name} {'completed' if tool_ok else 'failed'}.",
                    level="success" if tool_ok else "warning",
                    metadata={"tool": call.name, "call_id": call.id,
                              "duration_ms": result.get("duration_ms"), "ok": tool_ok},
                )
                conversation.append({
                    "role": "tool",
                    "tool_call_id": call.id,
                    "content": json.dumps(result["result"], ensure_ascii=False, default=str),
                })

        raise RuntimeError(f"Tool interaction exceeded {self.max_tool_iterations} model rounds")

    def _provider_from_env(self, model_name: str | None = None) -> LLMProvider | None:
        api_key = os.getenv("OPENAI_API_KEY")
        if not api_key:
            return None

        timeout_raw = os.getenv("AI_LLM_TIMEOUT_SECONDS", "45")
        retries_raw = os.getenv("AI_LLM_MAX_RETRIES", "1")
        retry_on_timeout_raw = os.getenv("AI_LLM_RETRY_ON_TIMEOUT", "false")

        timeout_seconds = _safe_float(timeout_raw, default=45.0)
        max_retries = _safe_int(retries_raw, default=1)
        retry_on_timeout = _safe_bool(retry_on_timeout_raw, default=False)

        return OpenAIProvider(
            api_key=api_key,
            model=model_name or os.getenv("AI_LLM_MODEL", "gpt-4o-mini"),
            timeout_seconds=timeout_seconds,
            max_retries=max_retries,
            retry_on_timeout=retry_on_timeout,
        )


def _safe_int(raw_value: str, default: int) -> int:
    try:
        return int(raw_value)
    except (TypeError, ValueError):
        return default


def _safe_float(raw_value: str, default: float) -> float:
    try:
        return float(raw_value)
    except (TypeError, ValueError):
        return default


def _safe_bool(raw_value: str, default: bool) -> bool:
    normalized = str(raw_value).strip().lower()
    if normalized in {"1", "true", "yes", "y", "on"}:
        return True
    if normalized in {"0", "false", "no", "n", "off"}:
        return False
    return default
