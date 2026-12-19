# AI Agent Engine

Engine độc lập phục vụ AI workflows cho AI Code Review Platform.

## Architecture (updated)

```text
src/agent_engine/
├── harness/
│   ├── agent_runner.py
│   ├── agent_loop.py
│   └── agent_state.py
├── agents/
│   └── review_agent.py
├── reviewers/
│   ├── logic_reviewer.py
│   ├── security_reviewer.py
│   └── quality_reviewer.py
├── context/
│   └── context_builder.py
├── tools/
│   ├── registry.py
│   └── executor.py
├── validators/
│   └── review_validator.py
└── workflows/
	└── review_workflow.py
```

## Execution flow

1. `ReviewWorkflow` gọi `AgentRunner`.
2. `AgentRunner` khởi tạo `AgentState` và chạy `AgentLoop`.
3. `ReviewAgent` build context, gọi các reviewer (`logic`, `security`, `quality`).
4. `ReviewValidator` lọc findings hợp lệ và trả kết quả cuối.

## Backward compatibility

- Module cũ `agent_engine.agent_loop.*` và `agent_engine.workflow.*` vẫn hoạt động qua compatibility wrappers.

## Phase A (Core AI) configuration

`ReviewAgent` có thể gọi LLM thật qua `OpenAIProvider` nếu set các biến môi trường sau:

- `OPENAI_API_KEY` (required để bật LLM mode)
- `AI_LLM_MODEL` (default: `gpt-4o-mini`)
- `AI_LLM_TIMEOUT_SECONDS` (default: `45`)
- `AI_LLM_MAX_RETRIES` (default: `1`)
- `AI_LLM_RETRY_ON_TIMEOUT` (default: `false`)

Nếu không có `OPENAI_API_KEY`, engine sẽ dùng fallback heuristic reviewers để vẫn chạy được local/dev.

## Langfuse tracing (optional)

Project đã tích hợp sẵn auto-instrumentation cho OpenAI calls qua `langfuse.openai`.

Chỉ cần set thêm:

- `LANGFUSE_PUBLIC_KEY`
- `LANGFUSE_SECRET_KEY`
- `LANGFUSE_HOST` (ví dụ: `https://jp.cloud.langfuse.com`)

`LANGFUSE_BASE_URL` vẫn được hỗ trợ để tương thích cũ (engine sẽ tự map sang `LANGFUSE_HOST` nếu chưa set).

Khi có đủ `LANGFUSE_PUBLIC_KEY` + `LANGFUSE_SECRET_KEY`, `OpenAIProvider` sẽ tự chuyển sang Langfuse wrapper để mọi lần gọi LLM xuất hiện trong mục Tracing của Langfuse.

## Phase B implementation (current)

- Unified diff parser provides old/new line mapping, added/deleted/renamed/binary metadata and strict/lenient malformed-diff handling.
- ContextBuilder parses the diff, keeps diff-first ordering, deduplicates and relevance-ranks supplemental context, and applies a character budget with truncation metadata.
- RepositoryAccess is a read-only security boundary with canonical root checks, traversal/absolute/symlink protection, denied secret/config paths, redaction, binary detection and bounded reads.
- MVP repository tools: `get_file_content`, `search_symbol`, and `find_related_tests`; tool schemas are validated and results include truncation metadata.
- ToolExecutor adds call IDs, call/time limits, repeat-call protection and structured errors; registry rejects duplicate names and validates arguments.
- ReviewAgent adds evidence-oriented prompts, confidence bounds, run/context metadata, and preserved conversation messages. When repository tools are registered and the provider supports it, the model can call tools over multiple rounds; tool results are returned with their call IDs. The AgentRunner registers repository tools when `repo_root` is supplied.
- Tool interaction is bounded to five model rounds per reviewer and twelve tool calls per run by default; repeated calls, invalid arguments, timeouts, and tool errors are returned as structured results.
- ReviewValidator verifies each finding's evidence quote against the exact added diff line and rejects ungrounded evidence; partial-line matches have confidence capped at 0.7.
- Regression + Phase B tests are under `tests/`; rerun `pytest -q` after the native tool-calling changes.

**Integration note:** native OpenAI Chat Completions tool calling is available in the engine. It is enabled only when tools are registered; the current backend worker still invokes `ReviewAgent` without a local `repo_root`, so the platform UI does not yet expose repository tools during a review.
