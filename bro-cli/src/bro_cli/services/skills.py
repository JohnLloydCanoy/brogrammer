from __future__ import annotations

import json
import logging
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Literal

logger = logging.getLogger(__name__)

SKILL_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
TRIGGER_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
MAX_DESCRIPTION_CHARS = 500
MAX_INSTRUCTIONS_CHARS = 8000

RESERVED_COMMAND_NAMES = frozenset(
    {
        "plan",
        "planning",
        "goal",
        "grill-me",
        "boost",
        "learn",
        "teamwork",
        "compact",
        "schedule",
        "browser",
        "clear",
        "new",
        "model",
        "usage",
        "help",
        "exit",
        "quit",
        "config",
        "settings",
    }
)

BUILTIN_AGY_COMMANDS: tuple[dict[str, Any], ...] = (
    {
        "name": "plan",
        "trigger": "/plan",
        "description": "Draft a step-by-step plan before making code edits.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "goal",
        "trigger": "/goal",
        "description": "Run continuously until the stated goal is fully achieved.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "grill-me",
        "trigger": "/grill-me",
        "description": "Run an interactive interview to resolve plan design decisions.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "boost",
        "trigger": "/boost",
        "description": "Use deep thinking and rigorous verification for complex tasks.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "learn",
        "trigger": "/learn",
        "description": "Distill corrections or complex setups into reusable project rules.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "teamwork",
        "trigger": "/teamwork",
        "description": "Coordinate multiple autonomous agents on a large task.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "compact",
        "trigger": "/compact",
        "description": "Summarize and compact the current conversation context.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "schedule",
        "trigger": "/schedule",
        "description": "Schedule a one-shot timer or recurring cron prompt.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "browser",
        "trigger": "/browser",
        "description": "Enable web browsing and page interaction for the task.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
)

BUILTIN_CLAUDE_COMMANDS: tuple[dict[str, Any], ...] = (
    {
        "name": "init",
        "trigger": "/init",
        "description": "Scan the project and generate a starter CLAUDE.md.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "plan",
        "trigger": "/plan",
        "description": "Enter Plan Mode to map out changes before editing.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "compact",
        "trigger": "/compact",
        "description": "Summarize conversation history to free up context.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "clear",
        "trigger": "/clear",
        "description": "Clear the conversation and start fresh.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "context",
        "trigger": "/context",
        "description": "Inspect token usage and what fills the context window.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "memory",
        "trigger": "/memory",
        "description": "View or edit project memory files (CLAUDE.md).",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "model",
        "trigger": "/model",
        "description": "Switch the active Claude model.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "mcp",
        "trigger": "/mcp",
        "description": "Manage MCP server connections.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "resume",
        "trigger": "/resume",
        "description": "Pick or resume an earlier conversation.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "rewind",
        "trigger": "/rewind",
        "description": "Roll back code changes, conversation history, or both.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "exit",
        "trigger": "/exit",
        "description": "Exit Claude Code.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
)

BUILTIN_CODEX_COMMANDS: tuple[dict[str, Any], ...] = (
    {
        "name": "clear",
        "trigger": "/clear",
        "description": "Clear conversation history and start fresh.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "new",
        "trigger": "/new",
        "description": "Start a new session.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "compact",
        "trigger": "/compact",
        "description": "Summarize context to save tokens.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "status",
        "trigger": "/status",
        "description": "Show session stats, tokens used, and settings.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "model",
        "trigger": "/model",
        "description": "Inspect or switch the active model.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "permissions",
        "trigger": "/permissions",
        "description": "Control what Codex can run automatically.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "personality",
        "trigger": "/personality",
        "description": "Adjust response tone (friendly, pragmatic, none).",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "fast",
        "trigger": "/fast",
        "description": "Toggle fast mode (on, off, status).",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "init",
        "trigger": "/init",
        "description": "Initialize project configuration.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "review",
        "trigger": "/review",
        "description": "Code review recent changes.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "diff",
        "trigger": "/diff",
        "description": "View current git or proposed diffs.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "side",
        "trigger": "/side",
        "description": "Ask a temporary side question without altering the thread.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "goal",
        "trigger": "/goal",
        "description": "Attach a tracked objective with verification.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "mcp",
        "trigger": "/mcp",
        "description": "Inspect MCP servers, tools, and resources.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
    {
        "name": "ide",
        "trigger": "/ide",
        "description": "Pull open files and cursor selection from your IDE.",
        "source": "builtin",
        "kind": "command",
        "editable": False,
    },
)

_WORKSPACE_SKILL_DIRS: tuple[tuple[str, str], ...] = (
    (".agents", "skills"),
    (".agent", "skills"),
    (".agent", "SKILLS"),
    ("_agents", "skills"),
    ("_agent", "skills"),
)
_WORKSPACE_PLUGIN_DIRS: tuple[tuple[str, str], ...] = (
    (".agents", "plugins"),
    (".agent", "plugins"),
)
_BLOCK_SCALAR_MARKERS = frozenset({">", ">-", ">+", "|", "|-", "|+"})

SkillScope = Literal["workspace", "user"]
CommandProvider = Literal["agy", "claude", "codex"]


def _unquote_yaml_scalar(value: str) -> str:
    stripped = value.strip()
    if len(stripped) >= 2 and stripped[0] == stripped[-1] and stripped[0] in ('"', "'"):
        if stripped[0] == '"':
            try:
                decoded = json.loads(stripped)
                if isinstance(decoded, str):
                    return decoded.strip()
            except json.JSONDecodeError:
                pass
        return stripped[1:-1].strip()
    return stripped


def parse_skill_frontmatter(raw: str) -> tuple[str | None, str]:
    """Parse name and description from a SKILL.md YAML frontmatter block."""
    lines = raw.splitlines()
    if not lines or lines[0].strip() != "---":
        return None, ""

    end_idx: int | None = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        return None, ""

    frontmatter = lines[1:end_idx]
    name: str | None = None
    description = ""
    i = 0
    while i < len(frontmatter):
        line = frontmatter[i]
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or line[0].isspace():
            i += 1
            continue
        if ":" not in line:
            i += 1
            continue
        key, raw_val = line.split(":", 1)
        key = key.strip()
        val = raw_val.strip()

        if key == "name":
            parsed_name = _unquote_yaml_scalar(val)
            if parsed_name:
                name = parsed_name
            i += 1
            continue

        if key == "description":
            if val in _BLOCK_SCALAR_MARKERS or not val:
                block_lines: list[str] = []
                i += 1
                while i < len(frontmatter):
                    sub = frontmatter[i]
                    if sub and not sub[0].isspace():
                        break
                    if sub.strip():
                        block_lines.append(sub.strip())
                    i += 1
                description = " ".join(block_lines).strip()
                continue
            description = _unquote_yaml_scalar(val)
        i += 1

    return name, description[:MAX_DESCRIPTION_CHARS]


def _default_user_config_dir() -> Path:
    return Path.home() / ".gemini" / "config"


def _default_builtin_skills_dir() -> Path:
    return Path.home() / ".gemini" / "antigravity-cli" / "builtin" / "skills"


def _default_claude_user_dir() -> Path:
    return Path.home() / ".claude"


def _default_codex_user_dir() -> Path:
    return Path.home() / ".codex"


def _extract_markdown_description(raw: str) -> str:
    _, description = parse_skill_frontmatter(raw)
    if description:
        return description
    lines = raw.splitlines()
    start_idx = 0
    if lines and lines[0].strip() == "---":
        for idx in range(1, len(lines)):
            if lines[idx].strip() == "---":
                start_idx = idx + 1
                break
    for line in lines[start_idx:]:
        stripped = line.strip()
        if not stripped:
            continue
        cleaned = stripped.lstrip("#").strip()
        if cleaned:
            return cleaned[:MAX_DESCRIPTION_CHARS]
    return ""


def _scan_markdown_commands_dir(
    commands_root: Path,
    *,
    source: Literal["workspace", "user"],
    recursive: bool = True,
) -> list[dict[str, Any]]:
    if not commands_root.is_dir():
        return []
    try:
        candidates = list(commands_root.rglob("*.md") if recursive else commands_root.iterdir())
    except OSError as exc:
        logger.warning("Failed to list commands directory %s: %s", commands_root, exc)
        return []

    md_files = [p for p in candidates if p.is_file() and p.suffix.lower() == ".md"]
    md_files.sort(key=lambda p: p.relative_to(commands_root).as_posix().lower())

    items: list[dict[str, Any]] = []
    for md_path in md_files:
        try:
            raw = md_path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            logger.warning("Failed to read %s: %s", md_path, exc)
            continue
        fm_name, _ = parse_skill_frontmatter(raw)
        rel_no_ext = md_path.relative_to(commands_root).with_suffix("")
        default_name = ":".join(rel_no_ext.parts)
        name = (fm_name or default_name).strip()
        if not TRIGGER_NAME_RE.fullmatch(name):
            continue
        items.append(
            {
                "name": name,
                "trigger": f"/{name}",
                "description": _extract_markdown_description(raw),
                "source": source,
                "kind": "command",
                "editable": False,
            }
        )
    return items


def _load_json_dict(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read JSON file %s: %s", path, exc)
        return None
    return data if isinstance(data, dict) else None


def _load_plugin_enabled_overrides(config_dir: Path) -> dict[str, bool]:
    data = _load_json_dict(config_dir / "config.json")
    if data is None:
        return {}
    plugins_map = data.get("plugins")
    if not isinstance(plugins_map, dict):
        return {}
    overrides: dict[str, bool] = {}
    for plugin_id, entry in plugins_map.items():
        if isinstance(plugin_id, str) and isinstance(entry, dict) and isinstance(entry.get("enabled"), bool):
            overrides[plugin_id] = entry["enabled"]
    return overrides


def _read_plugin_manifest(plugin_dir: Path) -> dict[str, Any]:
    for rel in (
        ("plugin.json",),
        (".antigravity-plugin", "plugin.json"),
        (".gemini-plugin", "plugin.json"),
    ):
        data = _load_json_dict(plugin_dir.joinpath(*rel))
        if data is not None:
            return data
    return {}


def _is_plugin_enabled(plugin_dir: Path, overrides: dict[str, bool]) -> bool:
    if plugin_dir.name in overrides:
        return overrides[plugin_dir.name]
    manifest = _read_plugin_manifest(plugin_dir)
    if manifest.get("disabled") is True:
        return False
    return True


def _find_skill_markdown(skill_dir: Path) -> Path | None:
    for filename in ("SKILL.md", "skill.md"):
        candidate = skill_dir / filename
        if candidate.is_file():
            return candidate
    return None


def _build_skill_item(
    skill_dir: Path,
    *,
    source: Literal["workspace", "user", "plugin", "builtin"],
    plugin_name: str | None = None,
) -> dict[str, Any] | None:
    skill_md = _find_skill_markdown(skill_dir)
    if skill_md is None:
        return None
    try:
        raw = skill_md.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        logger.warning("Failed to read %s: %s", skill_md, exc)
        return None

    fm_name, description = parse_skill_frontmatter(raw)
    name = (fm_name or skill_dir.name).strip()
    if not TRIGGER_NAME_RE.fullmatch(name):
        return None

    item: dict[str, Any] = {
        "name": name,
        "trigger": f"/{name}",
        "description": description,
        "source": source,
        "kind": "skill",
        "editable": source in ("workspace", "user"),
    }
    if plugin_name:
        item["plugin"] = plugin_name[:128]
    return item


def _scan_skills_dir(
    skills_root: Path,
    *,
    source: Literal["workspace", "user", "plugin", "builtin"],
    plugin_name: str | None = None,
) -> list[dict[str, Any]]:
    if not skills_root.is_dir():
        return []

    items: list[dict[str, Any]] = []
    root_item = _build_skill_item(skills_root, source=source, plugin_name=plugin_name)
    if root_item is not None:
        items.append(root_item)

    try:
        entries = sorted(skills_root.iterdir(), key=lambda p: p.name.lower())
    except OSError as exc:
        logger.warning("Failed to list skills directory %s: %s", skills_root, exc)
        return items

    for entry in entries:
        if not entry.is_dir():
            continue
        item = _build_skill_item(entry, source=source, plugin_name=plugin_name)
        if item is not None:
            items.append(item)
    return items


def _scan_plugins_dir(
    plugins_root: Path,
    overrides: dict[str, bool],
) -> list[dict[str, Any]]:
    if not plugins_root.is_dir():
        return []
    try:
        plugin_dirs = sorted(plugins_root.iterdir(), key=lambda p: p.name.lower())
    except OSError as exc:
        logger.warning("Failed to list plugins directory %s: %s", plugins_root, exc)
        return []

    items: list[dict[str, Any]] = []
    for plugin_dir in plugin_dirs:
        if not plugin_dir.is_dir() or not _is_plugin_enabled(plugin_dir, overrides):
            continue
        manifest = _read_plugin_manifest(plugin_dir)
        raw_plugin_name = manifest.get("name")
        plugin_label = (
            raw_plugin_name.strip()
            if isinstance(raw_plugin_name, str) and raw_plugin_name.strip()
            else plugin_dir.name
        )
        items.extend(
            _scan_skills_dir(
                plugin_dir / "skills",
                source="plugin",
                plugin_name=plugin_label,
            )
        )
    return items


def _dedupe_commands(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    deduped: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    for item in candidates:
        key = item["name"].lower()
        if key in seen_names:
            continue
        seen_names.add(key)
        deduped.append(item)
    return deduped


def discover_slash_commands(
    project_root: Path,
    *,
    provider: CommandProvider = "agy",
    user_config_dir: Path | None = None,
    builtin_skills_dir: Path | None = None,
    claude_user_dir: Path | None = None,
    codex_user_dir: Path | None = None,
) -> list[dict[str, Any]]:
    """Discover slash commands and skills for the requested CLI provider."""
    resolved_root = project_root.resolve()
    candidates: list[dict[str, Any]] = []

    if provider == "claude":
        user_dir = (claude_user_dir or _default_claude_user_dir()).resolve()
        candidates.extend(
            _scan_markdown_commands_dir(resolved_root / ".claude" / "commands", source="workspace")
        )
        candidates.extend(
            _scan_skills_dir(resolved_root / ".claude" / "skills", source="workspace")
        )
        candidates.extend(_scan_markdown_commands_dir(user_dir / "commands", source="user"))
        candidates.extend(_scan_skills_dir(user_dir / "skills", source="user"))
        candidates.extend(dict(cmd) for cmd in BUILTIN_CLAUDE_COMMANDS)
        return _dedupe_commands(candidates)

    if provider == "codex":
        user_dir = (codex_user_dir or _default_codex_user_dir()).resolve()
        candidates.extend(
            _scan_markdown_commands_dir(resolved_root / ".codex" / "prompts", source="workspace")
        )
        candidates.extend(
            _scan_skills_dir(resolved_root / ".codex" / "skills", source="workspace")
        )
        candidates.extend(_scan_markdown_commands_dir(user_dir / "prompts", source="user"))
        candidates.extend(_scan_skills_dir(user_dir / "skills", source="user"))
        candidates.extend(dict(cmd) for cmd in BUILTIN_CODEX_COMMANDS)
        return _dedupe_commands(candidates)

    config_dir = (user_config_dir or _default_user_config_dir()).resolve()
    overrides = _load_plugin_enabled_overrides(config_dir)

    for root_dir, sub_dir in _WORKSPACE_SKILL_DIRS:
        candidates.extend(_scan_skills_dir(resolved_root / root_dir / sub_dir, source="workspace"))
    for root_dir, sub_dir in _WORKSPACE_PLUGIN_DIRS:
        candidates.extend(_scan_plugins_dir(resolved_root / root_dir / sub_dir, {}))

    candidates.extend(_scan_skills_dir(config_dir / "skills", source="user"))
    candidates.extend(_scan_plugins_dir(config_dir / "plugins", overrides))
    candidates.extend(dict(cmd) for cmd in BUILTIN_AGY_COMMANDS)

    resolved_builtin_dir = (
        builtin_skills_dir
        if builtin_skills_dir is not None
        else (_default_builtin_skills_dir() if user_config_dir is None else None)
    )
    if resolved_builtin_dir is not None:
        candidates.extend(_scan_skills_dir(resolved_builtin_dir.resolve(), source="builtin"))

    return _dedupe_commands(candidates)


def create_skill(
    project_root: Path,
    *,
    name: str,
    description: str,
    instructions: str,
    scope: SkillScope,
    overwrite: bool = False,
    user_config_dir: Path | None = None,
) -> dict[str, Any]:
    """Validate and atomically write a new SKILL.md under workspace or user scope."""
    clean_name = name.strip().lower()
    if not SKILL_NAME_RE.fullmatch(clean_name):
        raise ValueError(
            "Skill name must use lowercase letters, digits, and hyphens (1–64 chars)."
        )
    if clean_name in RESERVED_COMMAND_NAMES:
        raise ValueError(f"Skill name '/{clean_name}' is reserved by built-in agy commands.")

    clean_desc = " ".join(description.strip().splitlines()).strip()
    if not clean_desc or len(clean_desc) > MAX_DESCRIPTION_CHARS:
        raise ValueError(f"Description must be between 1 and {MAX_DESCRIPTION_CHARS} characters.")

    clean_body = instructions.strip()
    if not clean_body or len(clean_body) > MAX_INSTRUCTIONS_CHARS:
        raise ValueError(f"Instructions must be between 1 and {MAX_INSTRUCTIONS_CHARS} characters.")

    resolved_root = project_root.resolve()
    config_dir = (user_config_dir or _default_user_config_dir()).resolve()
    base_dir = (
        resolved_root / ".agents" / "skills"
        if scope == "workspace"
        else config_dir / "skills"
    ).resolve()
    target_dir = (base_dir / clean_name).resolve()
    if not target_dir.is_relative_to(base_dir) or target_dir == base_dir:
        raise ValueError("Invalid skill target directory.")

    skill_file = target_dir / "SKILL.md"
    if skill_file.exists() and not overwrite:
        raise FileExistsError(f"Skill '/{clean_name}' already exists.")

    target_dir.mkdir(parents=True, exist_ok=True)
    content = (
        f"---\n"
        f"name: {clean_name}\n"
        f"description: {json.dumps(clean_desc)}\n"
        f"---\n\n"
        f"# {clean_name}\n\n"
        f"{clean_body}\n"
    )
    fd, tmp_name = tempfile.mkstemp(prefix=".skill-", suffix=".md", dir=target_dir)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
        os.replace(tmp_name, skill_file)
    except BaseException:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise

    if scope == "workspace":
        display_path = skill_file.relative_to(resolved_root).as_posix()
    elif user_config_dir is None:
        display_path = f"~/.gemini/config/skills/{clean_name}/SKILL.md"
    else:
        display_path = skill_file.as_posix()

    return {
        "command": {
            "name": clean_name,
            "trigger": f"/{clean_name}",
            "description": clean_desc,
            "source": scope,
            "kind": "skill",
            "editable": True,
        },
        "path": display_path,
    }
