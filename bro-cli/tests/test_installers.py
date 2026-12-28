from __future__ import annotations

import functools
import hashlib
import os
import platform
import shutil
import subprocess
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
INSTALL_PS1 = REPO_ROOT / "scripts" / "install.ps1"
INSTALL_SH = REPO_ROOT / "scripts" / "install.sh"


class _QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return


@contextmanager
def _serve_directory(directory: Path) -> Iterator[str]:
    handler = functools.partial(_QuietHandler, directory=str(directory))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        host, port = server.server_address[:2]
        yield f"http://{host}:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2.0)


def _sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _posix_asset_name() -> str | None:
    system = platform.system()
    machine = platform.machine().lower()
    if system == "Linux" and machine in ("x86_64", "amd64"):
        return "brogrammer-linux-amd64"
    if system == "Darwin" and machine in ("arm64", "aarch64"):
        return "brogrammer-macos-arm64"
    return None


def test_install_sh_uses_lf_and_valid_posix_syntax() -> None:
    raw = INSTALL_SH.read_bytes()
    assert raw.startswith(b"#!/usr/bin/env sh\n")
    assert b"\r" not in raw, "scripts/install.sh must use LF line endings"

    sh_bin = shutil.which("sh")
    if sh_bin is not None:
        proc = subprocess.run(
            [sh_bin, "-n", str(INSTALL_SH)],
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0, proc.stderr


@pytest.mark.skipif(os.name != "nt", reason="Windows PowerShell installer test")
def test_install_ps1_downloads_verifies_and_installs(tmp_path: Path) -> None:
    serve_dir = tmp_path / "release"
    serve_dir.mkdir()
    payload = b"MZ-fake-brogrammer-binary-v0.1.0"
    asset = "brogrammer-windows-amd64.exe"
    (serve_dir / asset).write_bytes(payload)
    (serve_dir / "SHA256SUMS.txt").write_text(
        f"{_sha256_hex(payload)}  {asset}\n",
        encoding="utf-8",
    )

    install_dir = tmp_path / "bin"
    with _serve_directory(serve_dir) as base_url:
        proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(INSTALL_PS1),
                "-BaseUrl",
                base_url,
                "-InstallDir",
                str(install_dir),
                "-SkipPathUpdate",
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    assert proc.returncode == 0, proc.stdout + proc.stderr
    installed = install_dir / "brogrammer.exe"
    assert installed.exists()
    assert installed.read_bytes() == payload

    skip_fw = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(INSTALL_PS1),
            "-BaseUrl",
            "http://127.0.0.1:1",
            "-InstallDir",
            str(install_dir),
            "-SkipPathUpdate",
            "-SkipFirewall",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    # Parameter binding succeeds (fails only because port 1 has no server).
    assert "SkipFirewall" not in (skip_fw.stdout + skip_fw.stderr)

    custom_profile = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(INSTALL_PS1),
            "-BaseUrl",
            "http://127.0.0.1:1",
            "-InstallDir",
            str(install_dir),
            "-SkipPathUpdate",
            "-SkipFirewall",
            "-FirewallProfile",
            "Private,Public",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert "Cannot validate argument" not in (custom_profile.stdout + custom_profile.stderr)

    bad_profile = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(INSTALL_PS1),
            "-BaseUrl",
            "http://127.0.0.1:1",
            "-InstallDir",
            str(install_dir),
            "-SkipPathUpdate",
            "-SkipFirewall",
            "-FirewallProfile",
            "Domain",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert bad_profile.returncode != 0
    assert "FirewallProfile" in (bad_profile.stdout + bad_profile.stderr)


@pytest.mark.skipif(os.name != "nt", reason="Windows PowerShell installer test")
def test_install_ps1_rejects_bad_and_missing_checksum(tmp_path: Path) -> None:
    serve_dir = tmp_path / "release"
    serve_dir.mkdir()
    asset = "brogrammer-windows-amd64.exe"
    (serve_dir / asset).write_bytes(b"binary-content")
    (serve_dir / "SHA256SUMS.txt").write_text(
        f"{'0' * 64}  {asset}\n",
        encoding="utf-8",
    )

    install_dir = tmp_path / "bin_bad"
    with _serve_directory(serve_dir) as base_url:
        bad = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(INSTALL_PS1),
                "-BaseUrl",
                base_url,
                "-InstallDir",
                str(install_dir),
                "-SkipPathUpdate",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        assert bad.returncode != 0
        assert "Checksum mismatch" in (bad.stdout + bad.stderr)
        assert not (install_dir / "brogrammer.exe").exists()

        (serve_dir / "SHA256SUMS.txt").write_text(
            f"{'a' * 64}  other-file.bin\n",
            encoding="utf-8",
        )
        missing = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(INSTALL_PS1),
                "-BaseUrl",
                base_url,
                "-InstallDir",
                str(install_dir),
                "-SkipPathUpdate",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        assert missing.returncode != 0
        assert not (install_dir / "brogrammer.exe").exists()


@pytest.mark.skipif(_posix_asset_name() is None, reason="POSIX supported platform only")
def test_install_sh_downloads_verifies_and_rejects_bad_checksum(tmp_path: Path) -> None:
    asset = _posix_asset_name()
    assert asset is not None

    serve_dir = tmp_path / "release"
    serve_dir.mkdir()
    payload = b"#!/usr/bin/env sh\necho brogrammer-ok\n"
    (serve_dir / asset).write_bytes(payload)
    (serve_dir / "SHA256SUMS.txt").write_text(
        f"{_sha256_hex(payload)}  {asset}\n",
        encoding="utf-8",
    )

    install_dir = tmp_path / "local-bin"
    with _serve_directory(serve_dir) as base_url:
        env = {
            **os.environ,
            "BROGRAMMER_BASE_URL": base_url,
            "BROGRAMMER_INSTALL_DIR": str(install_dir),
            "BROGRAMMER_SKIP_PATH_UPDATE": "1",
        }
        ok = subprocess.run(
            ["sh", str(INSTALL_SH)],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert ok.returncode == 0, ok.stdout + ok.stderr
        installed = install_dir / "brogrammer"
        assert installed.exists()
        assert installed.read_bytes() == payload
        assert os.access(installed, os.X_OK)

        (serve_dir / "SHA256SUMS.txt").write_text(
            f"{'0' * 64}  {asset}\n",
            encoding="utf-8",
        )
        bad_dir = tmp_path / "bad-bin"
        bad = subprocess.run(
            ["sh", str(INSTALL_SH)],
            env={**env, "BROGRAMMER_INSTALL_DIR": str(bad_dir)},
            capture_output=True,
            text=True,
            check=False,
        )
        assert bad.returncode != 0
        assert "checksum mismatch" in (bad.stdout + bad.stderr).lower()
        assert not (bad_dir / "brogrammer").exists()


def test_install_ps1_configures_tcp_and_udp_discovery_with_private_default() -> None:
    text = INSTALL_PS1.read_text(encoding="utf-8")
    assert 'name="Brogrammer LAN"' in text
    assert 'name="Brogrammer LAN Discovery"' in text
    assert "-Protocol TCP -LocalPort 8765" in text
    assert "-Protocol UDP -LocalPort 48765" in text
    assert "-Profile Private,Public" not in text
    assert "-Profile $FirewallProfile" in text
    assert 'else { "Private" }' in text
    assert "if (-not ($hasTcpRule -and $hasUdpRule))" in text
