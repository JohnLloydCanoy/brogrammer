from __future__ import annotations

import shutil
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
