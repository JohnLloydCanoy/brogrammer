from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

SHELL_MAX_CHARS = 16000
AGENT_MAX_CHARS = 16000
CLIENT_LOG_MAX_CHARS = 500
TERMINAL_INPUT_MAX_CHARS = 16000
CONVERSATION_ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$"
CONVERSATION_ID_RE = re.compile(CONVERSATION_ID_PATTERN)
ATTACHMENT_ID_PATTERN = r"^[a-f0-9]{16,32}$"
ATTACHMENT_ID_RE = re.compile(ATTACHMENT_ID_PATTERN)
MAX_ATTACHMENTS_PER_PROMPT = 5

EffortLevel = Literal["none", "low", "medium", "high", "xhigh", "max"]
ClientLogLevel = Literal["info", "warn", "error"]
ClientLogSource = Literal["stt", "llm", "voice", "model", "ui", "network", "storage"]
TerminalProvider = Literal["shell", "agy", "claude", "codex"]


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OrchestratorConfig(_StrictModel):
    planner: str | None = Field(default=None, min_length=1, max_length=128)
    executor: str | None = Field(default=None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def _require_at_least_one(self) -> OrchestratorConfig:
        if self.planner is None and self.executor is None:
            raise ValueError("orchestrator must specify planner and/or executor")
        return self


class CommandMessage(_StrictModel):
    type: Literal["command"]
    task_id: str = Field(min_length=1)
    mode: Literal["shell", "agent"]
    agent_mode: Literal["safe", "auto"]
    text: str = Field(max_length=AGENT_MAX_CHARS)
    attachment_ids: list[str] | None = Field(
        default=None, min_length=1, max_length=MAX_ATTACHMENTS_PER_PROMPT
    )
    conversation_id: str | None = Field(
        default=None, min_length=1, max_length=128, pattern=CONVERSATION_ID_PATTERN
    )
    tab_id: str | None = Field(default=None, min_length=1, max_length=64)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    effort: EffortLevel | None = None
    orchestrator: OrchestratorConfig | None = None

    @model_validator(mode="after")
    def _validate_command(self) -> CommandMessage:
        if self.attachment_ids:
            for aid in self.attachment_ids:
                if ATTACHMENT_ID_RE.match(aid) is None:
                    raise ValueError(f"invalid attachment id: {aid!r}")
        if not self.text and not self.attachment_ids:
            raise ValueError("text or attachment_ids is required")
        if self.mode == "shell" and len(self.text) > SHELL_MAX_CHARS:
            raise ValueError(f"shell commands are limited to {SHELL_MAX_CHARS} characters")
        return self


class ConfirmResponseMessage(_StrictModel):
    type: Literal["confirm_response"]
    action_id: str = Field(min_length=1)
    approved: bool


class RevertChangesMessage(_StrictModel):
    type: Literal["revert_changes"]
    task_id: str = Field(min_length=1)


class CancelMessage(_StrictModel):
    type: Literal["cancel"]
    task_id: str = Field(min_length=1)
    tab_id: str | None = Field(default=None, min_length=1, max_length=64)


class EndSessionMessage(_StrictModel):
    type: Literal["end_session"]


class ResumeStreamMessage(_StrictModel):
    type: Literal["resume_stream"]
    last_seq: int = Field(ge=0)
    tab_id: str | None = Field(default=None, min_length=1, max_length=64)


class ClientLogMessage(_StrictModel):
    type: Literal["client_log"]
    level: ClientLogLevel
    source: ClientLogSource
    message: str = Field(min_length=1, max_length=CLIENT_LOG_MAX_CHARS)
    timestamp: str | None = Field(default=None, min_length=1, max_length=64)


class CreateTerminalMessage(_StrictModel):
    type: Literal["create_terminal"]
    title: str | None = Field(default=None, min_length=1, max_length=64)
    cols: int | None = Field(default=None, ge=10, le=500)
    rows: int | None = Field(default=None, ge=2, le=200)


class RestartTerminalMessage(_StrictModel):
    type: Literal["restart_terminal"]
    tab_id: str = Field(min_length=1, max_length=64)
    cols: int | None = Field(default=None, ge=10, le=500)
    rows: int | None = Field(default=None, ge=2, le=200)


class CloseTerminalMessage(_StrictModel):
    type: Literal["close_terminal"]
    tab_id: str = Field(min_length=1, max_length=64)


class TerminalInputMessage(_StrictModel):
    type: Literal["terminal_input"]
    tab_id: str = Field(min_length=1, max_length=64)
    data: str = Field(min_length=1, max_length=TERMINAL_INPUT_MAX_CHARS)


class TerminalResizeMessage(_StrictModel):
    type: Literal["terminal_resize"]
    tab_id: str = Field(min_length=1, max_length=64)
    cols: int = Field(ge=10, le=500)
    rows: int = Field(ge=2, le=200)


class TerminalChatSubmitMessage(_StrictModel):
    type: Literal["terminal_chat_submit"]
    tab_id: str = Field(min_length=1, max_length=64)
    text: str = Field(max_length=TERMINAL_INPUT_MAX_CHARS)
    attachment_ids: list[str] | None = Field(
        default=None, min_length=1, max_length=MAX_ATTACHMENTS_PER_PROMPT
    )
    sensitive: bool = False

    @model_validator(mode="after")
    def _validate_submit(self) -> TerminalChatSubmitMessage:
        if self.attachment_ids:
            for aid in self.attachment_ids:
                if ATTACHMENT_ID_RE.match(aid) is None:
                    raise ValueError(f"invalid attachment id: {aid!r}")
        if not self.text and not self.attachment_ids:
            raise ValueError("text or attachment_ids is required")
        return self


class TerminalSetModelMessage(_StrictModel):
    type: Literal["terminal_set_model"]
    tab_id: str = Field(min_length=1, max_length=64)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    display_name: str | None = Field(default=None, min_length=1, max_length=160)
    effort: EffortLevel | None = None
    orchestrator: OrchestratorConfig | None = None


ClientMessage = Annotated[
    CommandMessage | ConfirmResponseMessage | RevertChangesMessage | CancelMessage | EndSessionMessage | ResumeStreamMessage | ClientLogMessage | CreateTerminalMessage | RestartTerminalMessage | CloseTerminalMessage | TerminalInputMessage | TerminalResizeMessage | TerminalChatSubmitMessage | TerminalSetModelMessage,
    Field(discriminator="type"),
]
CLIENT_MESSAGE_ADAPTER: TypeAdapter[Any] = TypeAdapter(ClientMessage)


class PairExchangeBody(_StrictModel):
    pin: str = Field(pattern=r"^[0-9]{6}$")
    device_name: str | None = Field(default=None, min_length=1, max_length=128)


class CreateSkillBody(_StrictModel):
    name: str
    description: str
    instructions: str
    scope: Literal["workspace", "user"]
    overwrite: bool = False


class FileContentResponse(_StrictModel):
    path: str = Field(min_length=1)
    content: str
    mime_type: str = Field(min_length=1)
    size_bytes: int = Field(ge=0)
    encoding: Literal["utf-8", "base64"] = "utf-8"


class AttachmentUploadBody(_StrictModel):
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=1, max_length=128)
    data_base64: str = Field(min_length=1)


class AttachmentUploadResponse(_StrictModel):
    id: str = Field(pattern=ATTACHMENT_ID_PATTERN)
    filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=1, max_length=128)
    size_bytes: int = Field(ge=1)
    rel_path: str = Field(min_length=1, max_length=500)
