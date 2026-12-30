from __future__ import annotations

import importlib.machinery
import importlib.util
import sys
import types
from pathlib import Path
from typing import Any

import pytest
from typer.testing import CliRunner

from bro_cli.cli import app
from bro_cli.services.checks import check_runtime_bundle

SPEC_PATH = Path(__file__).resolve().parents[1] / "brogrammer.spec"


def _eval_spec(
    monkeypatch: pytest.MonkeyPatch,
    *,
    platform_name: str,
    winpty_dir: Path | None = None,
    winpty_missing: bool = False,
) -> tuple[dict[str, Any], list[str]]:
    collected: list[str] = []
    captured: dict[str, Any] = {}

    def fake_collect_all(pkg: str) -> tuple[list[tuple[str, str]], list[tuple[str, str]], list[str]]:
        collected.append(pkg)
        if pkg == "winpty" and winpty_dir is not None:
            datas = [
                (str(winpty_dir / "OpenConsole.exe"), "winpty"),
                (str(winpty_dir / "tests" / "test_pty.py"), "winpty/tests"),
                (str(winpty_dir / "_winpty.pyi"), "winpty"),
            ]
            binaries = [(str(winpty_dir / "conpty.dll"), "winpty")]
            hidden = ["winpty", "winpty.ptyprocess", "winpty.tests", "winpty.tests.test_pty"]
            return datas, binaries, hidden
        return (
            [(f"<{pkg}-data>", pkg)],
            [(f"<{pkg}-bin>", pkg)],
            [f"{pkg}.__sentinel__"],
        )

    def fake_collect_submodules(pkg: str) -> list[str]:
        return [f"{pkg}.__sub__"]

    pyinstaller_mod = types.ModuleType("PyInstaller")
    utils_mod = types.ModuleType("PyInstaller.utils")
    hooks_mod = types.ModuleType("PyInstaller.utils.hooks")
    hooks_mod.collect_all = fake_collect_all
    hooks_mod.collect_submodules = fake_collect_submodules

    monkeypatch.setitem(sys.modules, "PyInstaller", pyinstaller_mod)
    monkeypatch.setitem(sys.modules, "PyInstaller.utils", utils_mod)
    monkeypatch.setitem(sys.modules, "PyInstaller.utils.hooks", hooks_mod)
    monkeypatch.setattr(sys, "platform", platform_name)

    orig_find_spec = importlib.util.find_spec

    def fake_find_spec(name: str, package: str | None = None):
        if name == "winpty":
            if winpty_missing:
                return None
            if winpty_dir is not None:
                return importlib.machinery.ModuleSpec(
                    "winpty",
                    loader=None,
                    origin=str(winpty_dir / "__init__.py"),
                )
        return orig_find_spec(name, package)

    monkeypatch.setattr(importlib.util, "find_spec", fake_find_spec)

    class _FakeAnalysis:
        def __init__(self, scripts: list[str], **kwargs: Any) -> None:
            captured["scripts"] = scripts
            captured.update(kwargs)
            self.pure = []
            self.scripts = scripts
            self.binaries = kwargs.get("binaries", [])
            self.datas = kwargs.get("datas", [])

    env: dict[str, Any] = {
        "__name__": "__main__",
        "SPECPATH": str(SPEC_PATH.parent),
        "Analysis": _FakeAnalysis,
        "PYZ": lambda pure: pure,
        "EXE": lambda *args, **kwargs: (args, kwargs),
    }
    exec(compile(SPEC_PATH.read_text(encoding="utf-8"), str(SPEC_PATH), "exec"), env)
    return captured, collected


def _make_fake_winpty_dir(base: Path, *, include_binaries: bool = True) -> Path:
    winpty_dir = base / "winpty"
    tests_dir = winpty_dir / "tests"
    tests_dir.mkdir(parents=True)
    (winpty_dir / "__init__.py").write_text("", encoding="utf-8")
    (winpty_dir / "_winpty.pyi").write_text("", encoding="utf-8")
    (tests_dir / "test_pty.py").write_text("", encoding="utf-8")
    if include_binaries:
        for name in (
            "_winpty.cp311-win_amd64.pyd",
            "conpty.dll",
            "OpenConsole.exe",
            "winpty.dll",
            "winpty-agent.exe",
        ):
            (winpty_dir / name).write_bytes(b"stub")
    return winpty_dir


def test_spec_collects_pyte_wcwidth_and_cryptography_on_linux(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured, collected = _eval_spec(monkeypatch, platform_name="linux")

    assert set(collected) == {"cryptography", "pyte", "wcwidth", "watchfiles"}
    for pkg in ("cryptography", "pyte", "wcwidth", "watchfiles"):
        assert (f"<{pkg}-data>", pkg) in captured["datas"]
        assert (f"<{pkg}-bin>", pkg) in captured["binaries"]
        assert f"{pkg}.__sentinel__" in captured["hiddenimports"]
    assert "winpty" not in captured["hiddenimports"]


def test_spec_collects_winpty_native_binaries_and_excludes_tests_on_windows(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    winpty_dir = _make_fake_winpty_dir(tmp_path, include_binaries=True)
    captured, collected = _eval_spec(monkeypatch, platform_name="win32", winpty_dir=winpty_dir)

    assert set(collected) == {"cryptography", "pyte", "wcwidth", "watchfiles", "winpty"}
    binary_entries = [(Path(src).name.lower(), dest) for src, dest in captured["binaries"]]
    for expected in (
        "_winpty.cp311-win_amd64.pyd",
        "conpty.dll",
        "openconsole.exe",
        "winpty.dll",
        "winpty-agent.exe",
    ):
        assert (expected, "winpty") in binary_entries
    # Deduplicated: conpty.dll must appear only once.
    assert binary_entries.count(("conpty.dll", "winpty")) == 1

    data_names = [Path(src).name.lower() for src, _dest in captured["datas"]]
    assert "openconsole.exe" not in data_names
    assert "test_pty.py" not in data_names
    assert "_winpty.pyi" in data_names

    assert "winpty" in captured["hiddenimports"]
    assert "winpty.ptyprocess" in captured["hiddenimports"]
    assert "winpty.tests" not in captured["hiddenimports"]
    assert "winpty.tests.test_pty" not in captured["hiddenimports"]


def test_spec_fails_fast_on_windows_when_winpty_missing(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    with pytest.raises(RuntimeError, match="pywinpty"):
        _eval_spec(monkeypatch, platform_name="win32", winpty_missing=True)

    incomplete_dir = _make_fake_winpty_dir(tmp_path, include_binaries=False)
    with pytest.raises(RuntimeError, match="Missing required pywinpty native binaries"):
        _eval_spec(monkeypatch, platform_name="win32", winpty_dir=incomplete_dir)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows real pywinpty verification")
def test_real_windows_winpty_installation_matches_spec(monkeypatch: pytest.MonkeyPatch) -> None:
    captured, collected = _eval_spec(monkeypatch, platform_name="win32")

    assert "winpty" in collected
    assert "pyte" in collected
    assert "wcwidth" in collected
    assert "watchfiles" in collected

    winpty_bins = {
        Path(src).name.lower() for src, dest in captured["binaries"] if dest == "winpty"
    }
    assert "conpty.dll" in winpty_bins
    assert "openconsole.exe" in winpty_bins
    assert any(name.startswith("_winpty") and name.endswith(".pyd") for name in winpty_bins)


def test_runtime_self_check_cli_passes_and_reports_failures(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    runner = CliRunner()
    ok_res = runner.invoke(app, ["self-check"])
    assert ok_res.exit_code == 0, ok_res.output
    assert "passed" in ok_res.output.lower()

    monkeypatch.setattr(
        "bro_cli.cli.check_runtime_bundle",
        lambda: ["pywinpty native binaries missing"],
    )
    fail_res = runner.invoke(app, ["self-check"])
    assert fail_res.exit_code == 1
    assert "pywinpty native binaries missing" in fail_res.output

    empty_winpty = types.ModuleType("winpty")
    empty_winpty.PtyProcess = object
    empty_winpty.__file__ = str(tmp_path / "__init__.py")
    monkeypatch.setitem(sys.modules, "winpty", empty_winpty)
    bundle_errors = check_runtime_bundle(platform_name="win32")
    assert any("native binaries missing" in err for err in bundle_errors)


def test_repo_versions_are_in_sync() -> None:
    import json
    import re
    import tomllib

    repo_root = Path(__file__).resolve().parents[2]
    pyproject = tomllib.loads((repo_root / "bro-cli" / "pyproject.toml").read_text(encoding="utf-8"))
    init_text = (repo_root / "bro-cli" / "src" / "bro_cli" / "__init__.py").read_text(encoding="utf-8")
    match = re.search(r'__version__\s*=\s*"([^"]+)"', init_text)
    assert match is not None
    app_json = json.loads((repo_root / "bro-mobile" / "app.json").read_text(encoding="utf-8"))
    mobile_pkg = json.loads((repo_root / "bro-mobile" / "package.json").read_text(encoding="utf-8"))
    mobile_lock = json.loads((repo_root / "bro-mobile" / "package-lock.json").read_text(encoding="utf-8"))

    versions = {
        "pyproject.toml": pyproject["project"]["version"],
        "__init__.py": match.group(1),
        "app.json": app_json["expo"]["version"],
        "package.json": mobile_pkg["version"],
        "package-lock.json": mobile_lock["version"],
        "package-lock.json[root]": mobile_lock["packages"][""]["version"],
    }
    assert len(set(versions.values())) == 1, f"Version drift detected: {versions}"
