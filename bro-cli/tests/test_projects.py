from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

from bro_cli.services.projects import (
    HOST_ID_FILE_NAME,
    compute_project_id,
    load_or_create_host_id,
)

HEX_16_RE = re.compile(r"^[0-9a-f]{16}$")
HEX_32_RE = re.compile(r"^[0-9a-f]{32}$")


def test_compute_project_id_is_deterministic_and_unique_for_same_basename(
    tmp_path: Path,
) -> None:
    proj_a = tmp_path / "workspace-a" / "app"
    proj_b = tmp_path / "workspace-b" / "app"
    proj_a.mkdir(parents=True)
    proj_b.mkdir(parents=True)

    id_a1 = compute_project_id(proj_a)
    id_a2 = compute_project_id(proj_a / "." / ".."/ "app")
    id_b = compute_project_id(proj_b)

    assert HEX_16_RE.fullmatch(id_a1)
    assert id_a1 == id_a2
    assert id_a1 != id_b


def test_load_or_create_host_id_persists_and_regenerates_when_invalid(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    home = tmp_path / ".brogrammer"
    monkeypatch.setenv("BROGRAMMER_HOME", str(home))

    first = load_or_create_host_id()
    assert HEX_32_RE.fullmatch(first)
    host_id_file = home / HOST_ID_FILE_NAME
    assert host_id_file.exists()
    assert not list(home.glob(f".{HOST_ID_FILE_NAME}.*.tmp"))

    if os.name != "nt":
        assert (host_id_file.stat().st_mode & 0o777) == 0o600

    # Subsequent calls return the exact persisted ID.
    assert load_or_create_host_id() == first

    # Corrupted values are replaced atomically with a valid 32-hex ID.
    host_id_file.write_text("not-a-valid-id\n", encoding="utf-8")
    regenerated = load_or_create_host_id()
    assert HEX_32_RE.fullmatch(regenerated)
    assert regenerated != first
    assert load_or_create_host_id() == regenerated

    # Uppercase valid 32-hex IDs are accepted and normalized to lowercase.
    upper_id = "ABCDEF0123456789" * 2
    host_id_file.write_text(upper_id + "\n", encoding="utf-8")
    assert load_or_create_host_id() == upper_id.lower()
