from typing import Any, Callable

from agent_engine.agents.review_agent import ReviewAgent
from agent_engine.harness.agent_loop import AgentLoop
from agent_engine.harness.agent_state import AgentState
from agent_engine.tools.repository import RepositoryAccess, RepositoryAccessError
from agent_engine.tools.repository_tools import build_repository_tools
from agent_engine.tools.executor import ToolExecutor
from agent_engine.tools.registry import ToolRegistry


class AgentRunner:
    """Top-level runner that wires tooling and review loop."""

    def __init__(
        self,
        tool_registry: ToolRegistry | None = None,
        max_iterations: int = 3,
        agent: ReviewAgent | None = None,
    ) -> None:
        self.tool_registry = tool_registry or ToolRegistry()
        self.tool_executor = ToolExecutor(self.tool_registry)
        self.agent = agent or ReviewAgent()
        self.agent.tool_registry = self.tool_registry
        self.agent.tool_executor = self.tool_executor
        self.loop = AgentLoop(agent=self.agent, max_iterations=max_iterations)
        self._repository_tool_names = {"get_file_content", "search_symbol", "find_related_tests"}

    def run_review(
        self,
        task: dict[str, Any],
        *,
        progress_callback: Callable[[dict[str, Any]], None] | None = None,
    ) -> dict[str, Any]:
        self.tool_executor.reset()
        state = AgentState(task=task)
        repo_root = task.get("repo_root")
        for name in self._repository_tool_names:
            self.tool_registry.unregister(name)
        if isinstance(repo_root, str) and repo_root.strip():
            try:
                repo = RepositoryAccess(repo_root)
                for tool in build_repository_tools(repo):
                    self.tool_registry.register(tool, replace=True)
            except RepositoryAccessError as exc:
                state.errors.append(f"Repository context unavailable: {exc.code}")
        self.agent.execution_callback = progress_callback
        try:
            final_state = self.loop.run(state)
        finally:
            self.agent.execution_callback = None
        if self.tool_registry.list_tools():
            final_state.metadata["tools"] = {
                "available": self.tool_registry.list_tools(),
                "calls": list(self.tool_executor.logs),
            }
        return {
            "status": final_state.status,
            "iterations": final_state.iterations,
            "findings": final_state.findings,
            "errors": final_state.errors,
            "context": final_state.context,
            "metadata": final_state.metadata,
            "run_id": final_state.run_id,
            "messages": final_state.messages,
        }
