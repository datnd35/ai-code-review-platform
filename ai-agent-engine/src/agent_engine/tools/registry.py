from typing import Any

from agent_engine.tools.base import BaseTool
from agent_engine.tools.schema import validate_arguments


class ToolRegistry:
    def __init__(self) -> None:
        self._tools: dict[str, BaseTool] = {}

    def register(self, tool: BaseTool, *, replace: bool = False) -> None:
        name = tool.metadata.name
        if not name or (name in self._tools and not replace):
            raise ValueError(f"Tool '{name}' is invalid or already registered")
        self._tools[name] = tool

    def unregister(self, name: str) -> None:
        self._tools.pop(name, None)

    def get(self, name: str) -> BaseTool | None:
        return self._tools.get(name)

    def execute(self, name: str, payload: dict[str, Any]) -> dict[str, Any]:
        tool = self._tools.get(name)
        if tool is None:
            raise ValueError(f"Tool '{name}' is not registered")
        schema = tool.metadata.input_schema
        if schema:
            args, errors = validate_arguments(schema, payload)
            if errors:
                return {"ok": False, "error": {"code": "invalid_arguments", "message": "; ".join(errors)}}
            payload = args
        return tool.run(payload)

    def list_tools(self) -> list[str]:
        return sorted(self._tools.keys())

    def to_openai_tools(self) -> list[dict[str, Any]]:
        """Export the registered schemas in Chat Completions function-tool format."""
        return [
            {
                "type": "function",
                "function": {
                    "name": tool.metadata.name,
                    "description": tool.metadata.description,
                    "parameters": tool.metadata.input_schema or {"type": "object", "properties": {}},
                },
            }
            for _, tool in sorted(self._tools.items())
        ]
