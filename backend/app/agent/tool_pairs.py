"""Tool-pairs sanitization — port of frontend/lib/agent/tool-pairs.ts.

Drops orphaned tool_use / tool_result messages and enforces role alternation
so the history sent to the LLM is always well-formed.
"""

from __future__ import annotations

from app.agent.context_compressor import AgentMessage


def _merge_consecutive_roles(messages: list[AgentMessage]) -> list[AgentMessage]:
    merged: list[AgentMessage] = []
    for msg in messages:
        if (merged
                and merged[-1]["role"] == msg["role"]
                and not merged[-1].get("calls") and not msg.get("calls")
                and not merged[-1].get("call_id") and not msg.get("call_id")
                and isinstance(merged[-1].get("content"), str)
                and isinstance(msg.get("content"), str)):
            merged[-1] = {**merged[-1], "content": merged[-1]["content"] + "\n\n" + (msg.get("content") or "")}  # type: ignore[assignment]
        else:
            merged.append(dict(msg))  # type: ignore[arg-type]
    return merged


INTERRUPTED = "ERROR: The run was interrupted before this tool finished. Run it again if you still need it."


def _pair_calls(messages: list[AgentMessage]) -> list[AgentMessage]:
    """Every tool call gets exactly one result right after it. Providers reject the whole history otherwise,
    which would leave a conversation unusable after the user pressed Stop while a tool was running."""
    paired: list[AgentMessage] = []
    waiting: dict[str, str] = {}  # call id -> tool name

    def close():
        paired.extend({"role": "tool", "content": INTERRUPTED, "call_id": call_id, "tool": tool} for call_id, tool in waiting.items())
        waiting.clear()

    for message in messages:
        if message.get("role") in ("tool", "tool_result") and message.get("call_id"):
            if waiting.pop(message["call_id"], None) is not None:  # A result without its call is dropped.
                paired.append(message)
            continue
        close()
        paired.append(message)
        if message.get("role") == "assistant":
            waiting.update({call["call_id"]: call["tool"] for call in message.get("calls") or []})
    close()
    return paired


def sanitize_tool_pairs(messages: list[AgentMessage]) -> list[AgentMessage]:
    """Repair tool call/result pairs, drop empty messages and merge consecutive same-role messages."""
    if not messages:
        return messages

    non_empty = [m for m in messages if (m.get("content") or "").strip() or m.get("calls") or m.get("call_id")]

    # Never start with tool_result
    while non_empty and non_empty[0].get("role") == "tool_result":
        non_empty.pop(0)

    return _merge_consecutive_roles(_pair_calls(non_empty))


def flatten_tool_results_for_api(messages: list[AgentMessage]) -> list[dict]:
    """Convert tool_result and tool_use messages to user/assistant roles
    for providers that don't support structured tool formats in history.
    """
    result = []
    for m in messages:
        role = m.get("role", "user")
        content = m.get("content") or ""
        if role in ("tool_result", "tool"):
            result.append({"role": "user", "content": f"[Tool {m.get('tool', 'result')}]: {content}"})
        elif role == "tool_use":
            result.append({"role": "assistant", "content": content})
        elif role == "system":
            pass  # system prompt handled separately
        elif content.strip():
            result.append({"role": role, "content": content})
    return result
