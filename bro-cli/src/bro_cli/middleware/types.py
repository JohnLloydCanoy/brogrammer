from __future__ import annotations

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field

from bro_cli.api.schemas import TerminalProvider


class _StrictBlockModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ChatOutputBlock(_StrictBlockModel):
    kind: Literal["output"] = "output"
    format: Literal["markdown", "plain"]
    text: str
    thought_meta: str | None = None


class ChatLoadingBlock(_StrictBlockModel):
    kind: Literal["loading"] = "loading"
    activity: str | None = None


class ChatStartupBlock(_StrictBlockModel):
    kind: Literal["startup"] = "startup"
    text: str


class ChatRawFallbackBlock(_StrictBlockModel):
    kind: Literal["raw_fallback"] = "raw_fallback"
    text: str
    reason: str | None = None


ChatTurnBlock = Annotated[
    Union[ChatOutputBlock, ChatLoadingBlock, ChatStartupBlock, ChatRawFallbackBlock],
    Field(discriminator="kind"),
]


class ChatMeta(_StrictBlockModel):
    provider: TerminalProvider
    is_alternate_buffer: bool = False
    model: str | None = None
    effort: str | None = None
    mode: str | None = None
    notice: str | None = None


class ChatTurnEntry(_StrictBlockModel):
    id: str = Field(min_length=1)
    input: str
    output: ChatTurnBlock | None = None


class ChatChoiceOption(_StrictBlockModel):
    label: str = Field(min_length=1)
    selected: bool = False
    current: bool = False
    sequences: list[str]


class ChatChoiceInteraction(_StrictBlockModel):
    kind: Literal["choice"] = "choice"
    title: str = Field(min_length=1)
    options: list[ChatChoiceOption]
    dismiss_sequence: str | None = None


class ChatMultiChoiceOption(_StrictBlockModel):
    label: str = Field(min_length=1)
    checked: bool
    highlighted: bool = False
    toggle_sequences: list[str]


class ChatMultiChoiceInteraction(_StrictBlockModel):
    kind: Literal["multi_choice"] = "multi_choice"
    title: str = Field(min_length=1)
    options: list[ChatMultiChoiceOption]
    confirm_sequence: str = "\r"
    dismiss_sequence: str | None = None


class ChatRecurringOption(_StrictBlockModel):
    label: str = Field(min_length=1)
    current: bool = False
    highlighted: bool = False
    sequences: list[str]


class ChatRecurringControl(_StrictBlockModel):
    id: str = Field(min_length=1)
    label: str = Field(min_length=1)
    value: str
    focused: bool = False
    prev_sequences: list[str]
    next_sequences: list[str]


class ChatRecurringChoiceInteraction(_StrictBlockModel):
    kind: Literal["recurring_choice"] = "recurring_choice"
    title: str = Field(min_length=1)
    step_label: str | None = None
    options: list[ChatRecurringOption]
    controls: list[ChatRecurringControl]
    confirm_sequence: str = "\r"
    dismiss_sequence: str | None = None


class ChatWriteInInteraction(_StrictBlockModel):
    kind: Literal["write_in"] = "write_in"
    title: str = Field(min_length=1)
    prompt_text: str | None = None
    placeholder: str | None = None
    masked: bool = False
    dismiss_sequence: str | None = None


ChatInteraction = Annotated[
    Union[
        ChatChoiceInteraction,
        ChatMultiChoiceInteraction,
        ChatRecurringChoiceInteraction,
        ChatWriteInInteraction,
        ChatRawFallbackBlock,
    ],
    Field(discriminator="kind"),
]


class TerminalChatStatePayload(_StrictBlockModel):
    tab_id: str = Field(min_length=1, max_length=64)
    meta: ChatMeta
    leading_block: ChatTurnBlock | None = None
    turns: list[ChatTurnEntry] = Field(default_factory=list)
    active_interaction: ChatInteraction | None = None

    def to_frame(self) -> dict[str, Any]:
        payload = self.model_dump(mode="json", exclude_none=True)
        payload["type"] = "terminal_chat_state"
        payload["meta"] = self.meta.model_dump(mode="json", exclude_none=True)
        # Preserve explicit null output fields where schema requires the key.
        payload["turns"] = [
            {
                "id": turn.id,
                "input": turn.input,
                "output": turn.output.model_dump(mode="json", exclude_none=True)
                if turn.output is not None
                else None,
            }
            for turn in self.turns
        ]
        return payload
