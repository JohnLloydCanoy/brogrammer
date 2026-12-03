# `agy` `stream-json` Protocol Spec

Captured from live `agy` runs on this host. Raw sanitized fixtures live in `shared/schemas/fixtures/`:
- `agy-sample-basic.ndjson` — single text turn (`exit 0`)
- `agy-sample-tool-resume.ndjson` — `--resume` turn with `read_file` tool call (`exit 0`)
- `agy-sample-error.ndjson` — malformed `stdin` JSON (`exit 1`)

## Subprocess Invocation

```text
agy --input-format stream-json --output-format stream-json --mode accept-edits --print-timeout 5m
```

- **Do NOT pass `-p`:** `-p` expects a prompt argument and will consume `--input-format` (exits `2`). `--input-format stream-json` already runs headless and reads prompts from `stdin`.
- **Full-Auto Mode:** replace `--mode accept-edits` with `--dangerously-skip-permissions --sandbox`.
- **Resume:** append `--resume <conversation_id>`.
- **Shutdown:** close `stdin` to exit cleanly with code `0` after the active turn finishes.

## `stdin` Format (Host -> `agy`)

One JSON object per line (`\n`-terminated, flushed immediately). Wait for a `result` event before writing the next turn.

```json
{"event":"user","message":{"content":"Your prompt here"}}
```

- Missing `"event"` or invalid JSON emits a `result` with `"status":"ERROR"` and exits `1`.
- CLI slash commands (e.g., `/model`, `/usage`) emit `"status":"ERROR"` and exit `2`.

## `stdout` Events (`agy` -> Host)

Every line has an `"event"` discriminator (`init`, `step_update`, or `result`). Diagnostics go to `stderr`.

### 1. `init` (once at process start)
```json
{
  "event": "init",
  "conversation_id": "<uuid>",
  "init": {
    "cwd": "/workspace/brogrammer",
    "tools": ["..."],
    "permission_mode": "request-review"
  }
}
```
- Persist `conversation_id` immediately into `~/.brogrammer/`.
- `permission_mode` is `"request-review"` under `--mode accept-edits`, `"always-proceed"` under `--dangerously-skip-permissions`.

### 2. `step_update` (0..N per turn)
```json
{
  "event": "step_update",
  "step_update": {
    "conversation_id": "<uuid>",
    "step_index": 5,
    "state": "ACTIVE | DONE",
    "step_type": "user_input | system_message | agent_response | tool | checkpoint",
    "text_delta": "optional incremental text",
    "tool_name": "optional tool name",
    "tool_info": { "name": "...", "parameters": {}, "output": "...", "error": {} },
    "duration_seconds": 0.22,
    "usage": { "input_tokens": 0, "output_tokens": 0, "thinking_tokens": 0, "cache_read_tokens": 0, "total_tokens": 0 }
  }
}
```
- `step_index` continues across `--resume` sessions (e.g., `0, 1` in turn 1 -> `2..6` in turn 2).
- `agent_response` steps may have no `text_delta` when the model only emits a tool call (see `step_index: 4` in `agy-sample-tool-resume.ndjson`).

### 3. `result` (once per turn)
```json
{
  "event": "result",
  "result": {
    "conversation_id": "<uuid>",
    "status": "SUCCESS | ERROR | CANCELED | INTERRUPTED | INVALID | WAITING | RUNNING",
    "response": "Final turn text\n",
    "error": "present only on failure",
    "finished_reason": "error (on failure)",
    "duration_seconds": 3.75,
    "num_turns": 1,
    "usage": { "input_tokens": 0, "output_tokens": 0, "thinking_tokens": 0, "cache_read_tokens": 0, "total_tokens": 0 }
  }
}
```
- `response` is **per-turn**; `num_turns`, `duration_seconds`, and `usage` are **cumulative** across the session.

## Mapping to Brogrammer WebSocket Frames

| `agy` Event | Condition | Brogrammer WS Frame |
| --- | --- | --- |
| `init` | Always | Save `conversation_id` locally (no WS frame required) |
| `step_update` | `step_type == "agent_response"` and `text_delta` non-empty | `output_chunk` (`stream: "agent"`, `data: text_delta`) |
| `step_update` | `step_type == "tool"` and `state == "ACTIVE"` | Optional `output_chunk` (`stream: "agent"`, status line e.g. `[tool] read_file`) |
| `result` | `status == "SUCCESS"` | Compute diff vs pre-turn `git status` -> emit `edit_summary`, then `done` (`exit_code: 0`) |
| `result` | `status != "SUCCESS"` | `error` (`message: result.error or result.status`) |
