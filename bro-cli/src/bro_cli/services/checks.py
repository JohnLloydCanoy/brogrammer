from __future__ import annotations

import importlib
import shutil
import sys
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class PrereqReport:
    git_path: str | None
    agy_path: str | None
    agy_ready: bool
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return len(self.errors) == 0


def check_prerequisites(agy_home: Path | None = None) -> PrereqReport:
    errors: list[str] = []
    warnings: list[str] = []

    git_path = shutil.which("git")
    if git_path is None:
        errors.append("git was not found on PATH. Install Git and try again.")

    agy_path = shutil.which("agy")
    agy_ready = False
    if agy_path is None:
        warnings.append(
            "agy was not found on PATH. Agent Mode will be unavailable until "
            "Antigravity CLI is installed."
        )
    else:
        profile_dir = agy_home or (Path.home() / ".gemini" / "antigravity-cli")
        agy_ready = profile_dir.is_dir() and (profile_dir / "installation_id").exists()
        if not agy_ready:
            warnings.append(
                "agy local profile is not initialized. Run 'agy' interactively once "
                "to authenticate for Agent Mode."
            )

    return PrereqReport(
        git_path=git_path,
        agy_path=agy_path,
        agy_ready=agy_ready,
        errors=errors,
        warnings=warnings,
    )


def check_runtime_bundle(*, platform_name: str | None = None) -> list[str]:
    """Verify bundled terminal, screen, crypto, and PTY runtime dependencies."""
    plat = platform_name or sys.platform
    errors: list[str] = []

    try:
        from bro_cli.middleware.screen import VirtualTerminalScreen

        screen = VirtualTerminalScreen(cols=40, rows=4)
        screen.feed("hello \x1b[1mworld\x1b[0m\r\n")
        _base, plain, _total = screen.snapshot_lines()
        if "hello world" not in plain:
            errors.append(f"pyte/wcwidth runtime check produced unexpected output: {plain!r}")
    except Exception as exc:
        errors.append(f"pyte/wcwidth runtime check failed: {exc}")

    try:
        importlib.import_module("cryptography.hazmat.primitives.asymmetric.rsa")
        importlib.import_module("cryptography.x509")
    except Exception as exc:
        errors.append(f"cryptography runtime check failed: {exc}")

    try:
        importlib.import_module("watchfiles")
    except Exception as exc:
        errors.append(f"watchfiles runtime check failed: {exc}")

    if plat == "win32":
        try:
            import winpty

            if not hasattr(winpty, "PtyProcess"):
                errors.append("pywinpty runtime check failed: winpty.PtyProcess missing")
            elif not getattr(winpty, "__file__", None):
                errors.append("pywinpty runtime check failed: winpty.__file__ missing")
            else:
                winpty_dir = Path(winpty.__file__).parent
                names = {
                    entry.name.lower()
                    for entry in winpty_dir.iterdir()
                    if entry.is_file()
                }
                has_conpty = {"conpty.dll", "openconsole.exe"}.issubset(names)
                has_winpty = {"winpty.dll", "winpty-agent.exe"}.issubset(names)
                if not (has_conpty or has_winpty):
                    errors.append(
                        f"pywinpty native binaries missing in {winpty_dir}: "
                        f"expected conpty.dll + OpenConsole.exe or winpty.dll + winpty-agent.exe; "
                        f"found {sorted(names)}"
                    )
        except Exception as exc:
            errors.append(f"pywinpty runtime check failed: {exc}")
    else:
        try:
            importlib.import_module("pty")
        except Exception as exc:
            errors.append(f"POSIX pty runtime check failed: {exc}")

    return errors
