from __future__ import annotations

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

SHELL_MAX_CHARS = 500
AGENT_MAX_CHARS = 4000
CLIENT_LOG_MAX_CHARS = 500

EffortLevel = Literal["none", "low", "medium", "high", "xhigh", "max"]
ClientLogLevel = Literal["info", "warn", "error"]
ClientLogSource = Literal["stt", "llm", "voice", "model", "ui", "network", "storage"]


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
    text: str = Field(min_length=1, max_length=AGENT_MAX_CHARS)
    conversation_id: str | None = Field(default=None, min_length=1)
    model: str | None = Field(default=None, min_length=1, max_length=128)
    effort: EffortLevel | None = None
    orchestrator: OrchestratorConfig | None = None

    @model_validator(mode="after")
    def _enforce_shell_limit(self) -> CommandMessage:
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


class EndSessionMessage(_StrictModel):
    type: Literal["end_session"]


class ResumeStreamMessage(_StrictModel):
    type: Literal["resume_stream"]
    last_seq: int = Field(ge=0)


class ClientLogMessage(_StrictModel):
    type: Literal["client_log"]
    level: ClientLogLevel
    source: ClientLogSource
    message: str = Field(min_length=1, max_length=CLIENT_LOG_MAX_CHARS)
    timestamp: str | None = Field(default=None, min_length=1, max_length=64)


ClientMessage = Annotated[
    Union[
        CommandMessage,
        ConfirmResponseMessage,
        RevertChangesMessage,
        CancelMessage,
        EndSessionMessage,
        ResumeStreamMessage,
        ClientLogMessage,
    ],
    Field(discriminator="type"),
]
CLIENT_MESSAGE_ADAPTER: TypeAdapter[Any] = TypeAdapter(ClientMessage)


class CreateSkillBody(_StrictModel):
    name: str
    description: str
    instructions: str
    scope: Literal["workspace", "user"]
    overwrite: bool = False
