from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Callable
from typing import TypeVar

from bro_cli.api.schemas import EffortLevel, TerminalProvider
from bro_cli.middleware.adapters.agy import parse_agy_switch_model_dialog
from bro_cli.middleware.adapters.common import detect_single_choice_interaction

_T = TypeVar("_T")

_CLAUDE_ALIAS_MAP = {
    "claude-opus": "opus",
    "opus": "opus",
    "claude-sonnet": "sonnet",
    "sonnet": "sonnet",
    "claude-haiku": "haiku",
    "haiku": "haiku",
}
_VENDOR_PREFIX_RE = re.compile(r"^(?:gemini(?:\s+\d+(?:\.\d+)*)?|claude)\s+", re.IGNORECASE)
_EFFORT_PAREN_RE = re.compile(r"^(.+?)\s*\(([^)]+)\)\s*$")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
_EFFORT_KEYWORDS = ("minimal", "low", "medium", "high", "xhigh", "max")
_EFFORT_ORDER = ("none", "low", "medium", "high", "xhigh", "max")


def resolve_claude_model_target(model: str | None) -> str:
    """Resolve a Brogrammer Claude model ID to the inline `/model` argument."""
    if not model:
        return "default"
    base = model.split("@", 1)[0].strip()
    if not base:
        return "default"
    lowered = base.lower()
    if lowered in _CLAUDE_ALIAS_MAP:
        return _CLAUDE_ALIAS_MAP[lowered]
    if lowered.startswith("claude-"):
        return base[len("claude-") :]
    return base


def resolve_codex_model_slug(model: str | None) -> str | None:
    """Strip any `@effort` suffix from a Brogrammer Codex model ID."""
    if not model:
        return None
    slug = model.split("@", 1)[0].strip()
    return slug or None


def _normalize_match(text: str) -> str:
    cleaned = _VENDOR_PREFIX_RE.sub("", text.strip().lower())
    return _NON_ALNUM_RE.sub(" ", cleaned).strip()


def _parse_role_target(raw: str | None) -> tuple[str | None, str | None]:
    if not raw:
        return None, None
    match = _EFFORT_PAREN_RE.match(raw.strip())
    if match:
        return match.group(1).strip(), match.group(2).strip().lower()
    return raw.strip(), None


def _strip_confirm(sequences: list[str]) -> list[str]:
    return [seq for seq in sequences if seq != "\r"]


def _match_agy_option_index(
    labels: list[str],
    *,
    model: str | None,
    display_name: str | None,
    is_orchestrator: bool,
) -> int | None:
    if model is None:
        for idx, label in enumerate(labels):
            if _normalize_match(label) == "auto" or label.strip().lower().startswith("auto "):
                return idx
        return None
    if is_orchestrator:
        for idx, label in enumerate(labels):
            if "orchestrator" in label.lower():
                return idx
        return None

    target_raw = (display_name or model).strip()
    family_raw = _EFFORT_PAREN_RE.sub(r"\1", target_raw).strip()
    candidates = [target_raw]
    if family_raw and family_raw.lower() != target_raw.lower():
        candidates.append(family_raw)

    for cand in candidates:
        cand_lower = cand.lower()
        for idx, label in enumerate(labels):
            if label.strip().lower() == cand_lower:
                return idx

    for cand in candidates:
        cand_norm = _normalize_match(cand)
        if not cand_norm:
            continue
        for idx, label in enumerate(labels):
            if _normalize_match(label) == cand_norm:
                return idx
        for idx, label in enumerate(labels):
            if cand_norm in _normalize_match(label):
                return idx
    return None


def _match_codex_option_index(
    labels: list[str],
    *,
    slug: str | None,
    display_name: str | None,
) -> int | None:
    if not labels:
        return None
    if slug is None:
        for idx, label in enumerate(labels):
            low = label.lower()
            if "default" in low or "auto" in low:
                return idx
        return 0

    slug_low = slug.lower()
    slug_norm = _normalize_match(slug)
    disp_norm = _normalize_match(display_name.split("(", 1)[0]) if display_name else ""
    for idx, label in enumerate(labels):
        low = label.lower()
        if slug_low in low:
            return idx
        label_norm = _normalize_match(label)
        if slug_norm and slug_norm == label_norm:
            return idx
        if disp_norm and disp_norm == label_norm:
            return idx
    for idx, label in enumerate(labels):
        label_norm = _normalize_match(label)
        if (slug_norm and slug_norm in label_norm) or (disp_norm and disp_norm in label_norm):
            return idx
    return None


def _is_effort_menu(labels: list[str]) -> bool:
    hits = 0
    for label in labels:
        low = label.lower()
        if any(re.search(rf"\b{kw}\b", low) for kw in _EFFORT_KEYWORDS):
            hits += 1
    return hits >= 2


def _match_effort_option_index(labels: list[str], effort: str) -> int | None:
    target = effort.strip().lower()
    for idx, label in enumerate(labels):
        if re.search(rf"\b{re.escape(target)}\b", label.lower()):
            return idx
    return None


async def _wait_for_condition(
    read_lines_fn: Callable[[], list[str]],
    predicate: Callable[[list[str]], _T | None],
    *,
    timeout_sec: float,
    poll_sec: float = 0.06,
) -> _T | None:
    deadline = time.monotonic() + max(0.05, timeout_sec)
    while True:
        result = predicate(read_lines_fn())
        if result is not None:
            return result
        if time.monotonic() >= deadline:
            return None
        await asyncio.sleep(poll_sec)


async def _send_seq(
    write_fn: Callable[[str], None],
    sequences: list[str],
    delay_sec: float,
) -> None:
    for seq in sequences:
        await asyncio.to_thread(write_fn, seq)
        if delay_sec > 0:
            await asyncio.sleep(delay_sec)


async def _dismiss_picker(
    write_fn: Callable[[str], None],
    read_lines_fn: Callable[[], list[str]],
    is_open_fn: Callable[[list[str]], bool],
    *,
    max_escapes: int = 2,
    step_delay_sec: float = 0.03,
) -> None:
    for attempt in range(max(1, max_escapes)):
        await asyncio.to_thread(write_fn, "\x1b")
        if attempt + 1 >= max_escapes or not is_open_fn(read_lines_fn()):
            break
        if step_delay_sec > 0:
            await asyncio.sleep(step_delay_sec)


async def switch_terminal_model(
    *,
    provider: TerminalProvider,
    write_fn: Callable[[str], None],
    read_lines_fn: Callable[[], list[str]],
    model: str | None = None,
    display_name: str | None = None,
    effort: EffortLevel | None = None,
    orchestrator: dict[str, str | None] | None = None,
    timeout_sec: float = 3.0,
    step_delay_sec: float = 0.03,
) -> None:
    """Drive a live AI CLI PTY session to switch model and effort."""
    if provider == "shell":
        raise RuntimeError(
            "Switch model is only available when an AI CLI (agy, claude, or codex) is running."
        )

    if provider == "claude":
        target = resolve_claude_model_target(model)
        await asyncio.to_thread(write_fn, f"/model {target}\r")
        if effort is not None and model is not None:
            await asyncio.sleep(max(0.12, step_delay_sec * 4))
            await asyncio.to_thread(write_fn, f"/effort {effort}\r")
        return

    if provider == "agy":
        await asyncio.to_thread(write_fn, "/model\r")
        parsed = await _wait_for_condition(
            read_lines_fn,
            parse_agy_switch_model_dialog,
            timeout_sec=timeout_sec,
        )
        if parsed is None:
            await asyncio.to_thread(write_fn, "\x1b")
            raise RuntimeError(
                "Could not open agy model picker; wait for the current turn to finish."
            )

        picker_open = True
        used_search = False
        try:
            dialog, _ = parsed
            is_orch = orchestrator is not None
            labels = [opt.label for opt in dialog.options]
            match_idx = _match_agy_option_index(
                labels,
                model=model,
                display_name=display_name,
                is_orchestrator=is_orch,
            )
            if match_idx is None and model is not None:
                search_term = (
                    "orchestrator"
                    if is_orch
                    else _EFFORT_PAREN_RE.sub(r"\1", (display_name or model)).strip()
                )
                used_search = True
                await asyncio.to_thread(write_fn, search_term)
                await asyncio.sleep(max(0.12, step_delay_sec * 4))
                refreshed = parse_agy_switch_model_dialog(read_lines_fn())
                if refreshed is not None:
                    dialog, _ = refreshed
                    labels = [opt.label for opt in dialog.options]
                    match_idx = _match_agy_option_index(
                        labels,
                        model=model,
                        display_name=display_name,
                        is_orchestrator=is_orch,
                    )

            if match_idx is None:
                await _dismiss_picker(
                    write_fn,
                    read_lines_fn,
                    lambda lines: parse_agy_switch_model_dialog(lines) is not None,
                    max_escapes=2 if used_search else 1,
                    step_delay_sec=step_delay_sec,
                )
                picker_open = False
                raise RuntimeError(
                    f"Model '{display_name or model}' was not found in the agy model picker; "
                    "switch manually with /model in Terminal view."
                )

            matched_opt = dialog.options[match_idx]
            move_seqs = _strip_confirm(matched_opt.sequences)
            if move_seqs:
                await _send_seq(write_fn, move_seqs, step_delay_sec)
                if parse_agy_switch_model_dialog(read_lines_fn()) is None:
                    picker_open = False
                    raise RuntimeError(
                        "agy model picker closed unexpectedly before confirming selection."
                    )
            if is_orch and orchestrator is not None:
                await asyncio.sleep(max(0.08, step_delay_sec * 2))
                p_family, p_effort = _parse_role_target(orchestrator.get("planner"))
                e_family, e_effort = _parse_role_target(orchestrator.get("executor"))
                targets = [
                    ("planner-model", p_family),
                    ("planner-effort", p_effort),
                    ("executor-model", e_family),
                    ("executor-effort", e_effort),
                ]
                for ctrl_id, target_val in targets:
                    if not target_val:
                        continue
                    target_norm = _normalize_match(target_val)
                    matched_ctrl = False
                    for _ in range(16):
                        cur_parsed = parse_agy_switch_model_dialog(read_lines_fn())
                        if cur_parsed is None:
                            picker_open = False
                            break
                        cur_dialog, _ = cur_parsed
                        ctrl = next((c for c in cur_dialog.controls if c.id == ctrl_id), None)
                        if ctrl is None:
                            break
                        if _normalize_match(ctrl.value) == target_norm:
                            matched_ctrl = True
                            break
                        await _send_seq(write_fn, ctrl.next_sequences, step_delay_sec)
                        await asyncio.sleep(max(0.06, step_delay_sec * 2))
                    if not matched_ctrl:
                        if picker_open:
                            await _dismiss_picker(
                                write_fn,
                                read_lines_fn,
                                lambda lines: parse_agy_switch_model_dialog(lines) is not None,
                                step_delay_sec=step_delay_sec,
                            )
                            picker_open = False
                        raise RuntimeError(
                            f"Could not set agy orchestrator {ctrl_id} to '{target_val}'; "
                            "switch manually with /model in Terminal view."
                        )
            elif effort is not None and model is not None:
                await asyncio.sleep(max(0.08, step_delay_sec * 2))
                target_eff = effort.strip().lower()
                target_rank = _EFFORT_ORDER.index(target_eff) if target_eff in _EFFORT_ORDER else -1
                saw_effort_ctrl = False
                matched_effort = False
                for _ in range(8):
                    cur_parsed = parse_agy_switch_model_dialog(read_lines_fn())
                    if cur_parsed is None:
                        picker_open = False
                        break
                    cur_dialog, _ = cur_parsed
                    ctrl = next((c for c in cur_dialog.controls if c.id == "effort"), None)
                    if ctrl is None:
                        break
                    saw_effort_ctrl = True
                    cur_eff = ctrl.value.strip().lower()
                    if cur_eff == target_eff:
                        matched_effort = True
                        break
                    cur_rank = _EFFORT_ORDER.index(cur_eff) if cur_eff in _EFFORT_ORDER else -1
                    if cur_rank >= 0 and target_rank >= 0 and cur_rank > target_rank:
                        step_seqs = ctrl.prev_sequences
                    else:
                        step_seqs = ctrl.next_sequences
                    await _send_seq(write_fn, step_seqs, step_delay_sec)
                    await asyncio.sleep(max(0.06, step_delay_sec * 2))
                    after_parsed = parse_agy_switch_model_dialog(read_lines_fn())
                    if after_parsed is not None:
                        after_ctrl = next(
                            (c for c in after_parsed[0].controls if c.id == "effort"), None
                        )
                        if after_ctrl is not None and after_ctrl.value.strip().lower() == target_eff:
                            matched_effort = True
                            break
                        if after_ctrl is not None and after_ctrl.value.strip().lower() == cur_eff:
                            break
                if saw_effort_ctrl and not matched_effort:
                    if picker_open:
                        await _dismiss_picker(
                            write_fn,
                            read_lines_fn,
                            lambda lines: parse_agy_switch_model_dialog(lines) is not None,
                            step_delay_sec=step_delay_sec,
                        )
                        picker_open = False
                    raise RuntimeError(
                        f"Could not set agy effort to '{effort}'; "
                        "switch manually with /model in Terminal view."
                    )
            await asyncio.to_thread(write_fn, dialog.confirm_sequence)

            closed = await _wait_for_condition(
                read_lines_fn,
                lambda lines: True if parse_agy_switch_model_dialog(lines) is None else None,
                timeout_sec=min(timeout_sec, 1.5),
            )
            if closed is None:
                await _dismiss_picker(
                    write_fn,
                    read_lines_fn,
                    lambda lines: parse_agy_switch_model_dialog(lines) is not None,
                    step_delay_sec=step_delay_sec,
                )
                picker_open = False
                raise RuntimeError(
                    "Model selection did not close the agy picker; "
                    "switch manually with /model in Terminal view."
                )
            picker_open = False
            return
        except asyncio.CancelledError:
            if picker_open:
                await _dismiss_picker(
                    write_fn,
                    read_lines_fn,
                    lambda lines: parse_agy_switch_model_dialog(lines) is not None,
                    max_escapes=2 if used_search else 1,
                    step_delay_sec=step_delay_sec,
                )
            raise

    # codex
    await asyncio.to_thread(write_fn, "/model\r")
    parsed_codex = await _wait_for_condition(
        read_lines_fn,
        lambda lines: detect_single_choice_interaction(lines, require_footer=False),
        timeout_sec=timeout_sec,
    )
    if parsed_codex is None:
        await asyncio.to_thread(write_fn, "\x1b")
        raise RuntimeError(
            "Could not open Codex model picker; wait for the current turn to finish."
        )

    codex_open = True
    try:
        choice, _ = parsed_codex
        slug = resolve_codex_model_slug(model)
        codex_labels = [opt.label for opt in choice.options]
        match_idx = _match_codex_option_index(codex_labels, slug=slug, display_name=display_name)
        if match_idx is None:
            await asyncio.to_thread(write_fn, "\x1b")
            codex_open = False
            raise RuntimeError(
                f"Model '{display_name or model}' was not found in the Codex model picker; "
                "switch manually with /model in Terminal view."
            )

        await _send_seq(write_fn, choice.options[match_idx].sequences, step_delay_sec)
        if effort is not None and slug is not None:
            transition = await _wait_for_condition(
                read_lines_fn,
                lambda lines: (
                    ("effort", res)
                    if (res := detect_single_choice_interaction(lines, require_footer=False))
                    is not None
                    and _is_effort_menu([opt.label for opt in res[0].options])
                    else ("closed", None)
                    if detect_single_choice_interaction(lines, require_footer=False) is None
                    else None
                ),
                timeout_sec=min(timeout_sec, 1.2),
            )
            if transition is not None and transition[0] == "effort" and transition[1] is not None:
                effort_choice, _ = transition[1]
                eff_idx = _match_effort_option_index(
                    [opt.label for opt in effort_choice.options], effort
                )
                if eff_idx is None:
                    await asyncio.to_thread(write_fn, "\x1b")
                    codex_open = False
                    raise RuntimeError(f"Effort '{effort}' was not found in the Codex picker.")
                await _send_seq(write_fn, effort_choice.options[eff_idx].sequences, step_delay_sec)
                closed = await _wait_for_condition(
                    read_lines_fn,
                    lambda lines: (
                        True
                        if detect_single_choice_interaction(lines, require_footer=False) is None
                        else None
                    ),
                    timeout_sec=min(timeout_sec, 1.5),
                )
                if closed is None:
                    await asyncio.to_thread(write_fn, "\x1b")
                    codex_open = False
                    raise RuntimeError(
                        "Codex effort selection did not close the model picker; "
                        "switch manually with /model in Terminal view."
                    )
            elif transition is None:
                await asyncio.to_thread(write_fn, "\x1b")
                codex_open = False
                raise RuntimeError(
                    "Codex model selection did not advance or close the picker; "
                    "switch manually with /model in Terminal view."
                )
        else:
            closed = await _wait_for_condition(
                read_lines_fn,
                lambda lines: (
                    True
                    if detect_single_choice_interaction(lines, require_footer=False) is None
                    else None
                ),
                timeout_sec=min(timeout_sec, 1.5),
            )
            if closed is None:
                await asyncio.to_thread(write_fn, "\x1b")
                codex_open = False
                raise RuntimeError(
                    "Codex model selection did not close the picker; "
                    "switch manually with /model in Terminal view."
                )
        codex_open = False
    except asyncio.CancelledError:
        if codex_open:
            await asyncio.to_thread(write_fn, "\x1b")
        raise
