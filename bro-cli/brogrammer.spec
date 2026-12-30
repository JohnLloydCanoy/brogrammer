# -*- mode: python ; coding: utf-8 -*-
import importlib.util
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_all, collect_submodules

spec_dir = Path(SPECPATH)
crypto_datas, crypto_binaries, crypto_hiddenimports = collect_all("cryptography")
pyte_datas, pyte_binaries, pyte_hiddenimports = collect_all("pyte")
wcwidth_datas, wcwidth_binaries, wcwidth_hiddenimports = collect_all("wcwidth")
watchfiles_datas, watchfiles_binaries, watchfiles_hiddenimports = collect_all("watchfiles")

extra_datas = [*crypto_datas, *pyte_datas, *wcwidth_datas, *watchfiles_datas]
extra_binaries = [*crypto_binaries, *pyte_binaries, *wcwidth_binaries, *watchfiles_binaries]
winpty_hiddenimports: list[str] = []

if sys.platform == "win32":
    winpty_spec = importlib.util.find_spec("winpty")
    if winpty_spec is None or not winpty_spec.origin:
        raise RuntimeError(
            "pywinpty ('winpty') must be installed when building Windows standalone binaries."
        )
    winpty_dir = Path(winpty_spec.origin).parent
    w_datas, w_binaries, w_hidden = collect_all("winpty")

    extra_datas.extend(
        (src, dest)
        for src, dest in w_datas
        if "tests" not in Path(src).parts and Path(src).suffix.lower() != ".exe"
    )

    seen_binaries: set[tuple[str, str]] = set()
    merged_winpty_binaries: list[tuple[str, str]] = []
    for src, dest in w_binaries:
        key = (str(Path(src).resolve()).lower(), dest)
        if key not in seen_binaries:
            seen_binaries.add(key)
            merged_winpty_binaries.append((src, dest))

    found_names: set[str] = set()
    for native in sorted(winpty_dir.iterdir()):
        if native.is_file() and native.suffix.lower() in {".dll", ".pyd", ".exe"}:
            found_names.add(native.name.lower())
            key = (str(native.resolve()).lower(), "winpty")
            if key not in seen_binaries:
                seen_binaries.add(key)
                merged_winpty_binaries.append((str(native), "winpty"))

    has_conpty = {"conpty.dll", "openconsole.exe"}.issubset(found_names)
    has_winpty = {"winpty.dll", "winpty-agent.exe"}.issubset(found_names)
    has_ext = any(name.startswith("_winpty") and name.endswith(".pyd") for name in found_names)
    if not (has_ext and (has_conpty or has_winpty)):
        raise RuntimeError(
            f"Missing required pywinpty native binaries in {winpty_dir}: "
            f"found {sorted(found_names)}"
        )

    extra_binaries.extend(merged_winpty_binaries)
    winpty_hiddenimports = list(
        dict.fromkeys(
            [
                "winpty",
                *(
                    mod
                    for mod in w_hidden
                    if mod != "winpty.tests" and not mod.startswith("winpty.tests.")
                ),
            ]
        )
    )

hiddenimports = [
    *collect_submodules("bro_cli"),
    *crypto_hiddenimports,
    *pyte_hiddenimports,
    *wcwidth_hiddenimports,
    *watchfiles_hiddenimports,
    *winpty_hiddenimports,
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.http.httptools_impl",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.protocols.websockets.websockets_impl",
    "uvicorn.protocols.websockets.wsproto_impl",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "websockets",
]

a = Analysis(
    [str(spec_dir / "src" / "bro_cli" / "__main__.py")],
    pathex=[str(spec_dir / "src")],
    binaries=extra_binaries,
    datas=extra_datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="brogrammer",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
