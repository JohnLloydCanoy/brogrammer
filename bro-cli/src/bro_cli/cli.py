from __future__ import annotations

import logging
import os
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger(__name__)

import typer
import uvicorn

from bro_cli import __version__
from bro_cli.activity_log import ActivityLog, configure_verbose_logging
from bro_cli.checks import check_prerequisites
from bro_cli.context_map import generate_context_map, install_pre_commit_hook
from bro_cli.daemon import (
    is_running,
    read_pid,
    remove_pid,
    spawn_background,
    stop_daemon,
    wait_for_daemon_pid,
    write_pid,
)
from bro_cli.pairing import (
    DEFAULT_PORT,
    PairingInfo,
    detect_lan_ip,
    format_pairing_notice,
    generate_api_key,
    pick_available_port,
)
from bro_cli.server import create_app
from bro_cli.state import (
    init_global_state,
    init_project_state,
    load_usage_records,
    read_runtime_info,
    remove_runtime_info,
    write_runtime_info,
)

_API_KEY_ENV = "BROGRAMMER_API_KEY"
_DAEMON_CHILD_ENV = "BROGRAMMER_DAEMON_CHILD"

app = typer.Typer(
    name="brogrammer",
    help="Voice-controlled mobile-to-laptop development bridge.",
    no_args_is_help=True,
)


def _daemon_start_cmd(port: int, host: str | None, verbose: bool = False) -> list[str]:
    if getattr(sys, "frozen", False):
        cmd = [sys.executable, "start", "--port", str(port)]
    else:
        cmd = [sys.executable, "-m", "bro_cli", "start", "--port", str(port)]
    if host:
        cmd.extend(["--host", host])
    if verbose:
        cmd.append("--verbose")
    return cmd


def build_uvicorn_config(
    fast_app: Any,
    bind_host: str,
    port: int,
    *,
    verbose: bool = False,
) -> uvicorn.Config:
    """Build Uvicorn configuration with access/debug logs suppressed unless verbose."""
    return uvicorn.Config(
        fast_app,
        host=bind_host,
        port=port,
        access_log=verbose,
        log_level="debug" if verbose else "warning",
    )


def _run_server(
    project_root: Path,
    advertise_host: str,
    bind_host: str,
    port: int,
    api_key: str,
    *,
    show_qr: bool,
    verbose: bool = False,
) -> None:
    activity_log = ActivityLog(secrets=(api_key,))
    configure_verbose_logging(verbose, secrets=(api_key,))

    def _on_startup() -> None:
        # Write runtime.json before daemon.pid so --background parent sees resolved host/port.
        write_runtime_info(project_root, host=advertise_host, port=port, pid=os.getpid())
        write_pid(project_root, os.getpid())
        activity_log.log(
            "HOST",
            f"Brogrammer v{__version__} listening on {advertise_host}:{port} "
            f"(project: {project_root.name}, PID: {os.getpid()})",
        )
        if show_qr:
            typer.echo(format_pairing_notice(PairingInfo(ip=advertise_host, port=port, key=api_key)))

    server_ref: list[uvicorn.Server] = []

    def _request_shutdown() -> None:
        if server_ref:
            server_ref[0].should_exit = True

    fast_app = create_app(
        project_root=project_root,
        api_key=api_key,
        on_startup=_on_startup,
        on_end_session=_request_shutdown,
        activity_log=activity_log,
    )
    config = build_uvicorn_config(fast_app, bind_host, port, verbose=verbose)
    server = uvicorn.Server(config)
    server_ref.append(server)
    try:
        server.run()
    finally:
        activity_log.log("HOST", "Host daemon stopped.")
        remove_pid(project_root)
        remove_runtime_info(project_root)


@app.command()
def start(
    background: bool = typer.Option(
        False,
        "--background",
        "-b",
        help="Run the Brogrammer daemon in the background.",
    ),
    host: Optional[str] = typer.Option(
        None,
        "--host",
        help="Manual LAN host/IP override (default: auto-detect).",
    ),
    port: int = typer.Option(
        DEFAULT_PORT,
        "--port",
        "-p",
        min=1,
        max=65535,
        help="Port to bind the local server (default: 8765).",
    ),
    verbose: bool = typer.Option(
        False,
        "--verbose",
        "-v",
        help="Show raw Uvicorn access logs and debug output.",
    ),
) -> None:
    """Start the Brogrammer host daemon in the current project directory."""
    report = check_prerequisites()
    for warning in report.warnings:
        typer.echo(f"Warning: {warning}", err=True)
    if not report.ok:
        for error in report.errors:
            typer.echo(f"Error: {error}", err=True)
        raise typer.Exit(code=1)

    project_root = Path.cwd().resolve()
    init_global_state()
    init_project_state(project_root)
    generate_context_map(project_root)
    install_pre_commit_hook(project_root)

    existing_pid = read_pid(project_root)
    if existing_pid is not None and existing_pid != os.getpid() and is_running(existing_pid):
        typer.echo(
            f"Brogrammer is already running for this project (PID {existing_pid}). "
            "Run `brogrammer stop` first.",
            err=True,
        )
        raise typer.Exit(code=1)

    if background:
        api_key = generate_api_key()
        remove_pid(project_root)
        remove_runtime_info(project_root)
        cmd = _daemon_start_cmd(port, host, verbose=verbose)
        child_env = {**os.environ, _API_KEY_ENV: api_key, _DAEMON_CHILD_ENV: "1"}
        proc = spawn_background(cmd, cwd=project_root, env=child_env)
        try:
            pid = wait_for_daemon_pid(project_root, proc)
        except (RuntimeError, TimeoutError) as exc:
            typer.echo(str(exc), err=True)
            raise typer.Exit(code=1) from exc
        runtime = read_runtime_info(project_root)
        if runtime is None:
            typer.echo("Error: daemon started without writing runtime metadata.", err=True)
            raise typer.Exit(code=1)
        resolved_host = str(runtime["host"])
        resolved_port = int(runtime["port"])
        typer.echo(
            f"Started Brogrammer daemon in background (PID {pid}) "
            f"on {resolved_host}:{resolved_port}."
        )
        typer.echo(
            format_pairing_notice(PairingInfo(ip=resolved_host, port=resolved_port, key=api_key))
        )
        return

    is_daemon_child = os.environ.pop(_DAEMON_CHILD_ENV, None) == "1"
    api_key = os.environ.pop(_API_KEY_ENV, None) or generate_api_key()
    resolved_host = detect_lan_ip(host)
    bind_host = resolved_host if host and host.strip() else "0.0.0.0"
    try:
        resolved_port = pick_available_port(port, bind_host=bind_host)
    except (ValueError, RuntimeError) as exc:
        typer.echo(f"Error: {exc}", err=True)
        raise typer.Exit(code=1) from exc

    _run_server(
        project_root,
        advertise_host=resolved_host,
        bind_host=bind_host,
        port=resolved_port,
        api_key=api_key,
        show_qr=not is_daemon_child,
        verbose=verbose,
    )


@app.command("context-map")
def context_map() -> None:
    """Generate or refresh <project>/.brogrammer/context-map.json."""
    project_root = Path.cwd().resolve()
    payload = generate_context_map(project_root)
    typer.echo(f"Generated context-map.json ({len(payload['files'])} files).")


@app.command()
def stop() -> None:
    """Stop the running Brogrammer daemon for the current project directory."""
    project_root = Path.cwd().resolve()
    stopped, message = stop_daemon(project_root)
    typer.echo(message, err=not stopped)
    if not stopped:
        raise typer.Exit(code=1)


def _parse_utc_timestamp(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    normalized = raw.strip().replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError as exc:
        logger.warning("Skipping invalid usage timestamp %r: %s", raw, exc)
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _record_model_label(record: dict[str, Any]) -> str:
    orch = record.get("orchestrator")
    if isinstance(orch, dict) and orch:
        planner = orch.get("planner") or "default"
        executor = orch.get("executor") or "default"
        return f"Orchestrator ({planner} -> {executor})"
    model = record.get("model")
    effort = record.get("effort")
    if isinstance(model, str) and model:
        if isinstance(effort, str) and effort and not model.lower().endswith(f"-{effort.lower()}"):
            return f"{model} ({effort})"
        return model
    if record.get("mode") == "shell":
        return "shell"
    if isinstance(effort, str) and effort:
        return f"Host Default ({effort})"
    return "Host Default"


def _summarize_window(label: str, items: list[dict[str, Any]]) -> str:
    count = len(items)
    if count == 0:
        return f"{label}: 0 prompts"
    ok_count = sum(1 for item in items if item.get("status") == "ok")
    rate = round((ok_count / count) * 100)
    total_ms = sum(int(item.get("duration_ms") or 0) for item in items)
    avg_sec = (total_ms / count) / 1000.0
    files = sum(int(item.get("files_changed") or 0) for item in items)
    return f"{label}: {count} prompt(s) | {rate}% ok | avg {avg_sec:.1f}s | {files} file(s)"


def format_usage_stats(
    records: list[dict[str, Any]],
    *,
    now: datetime | None = None,
    days: int = 7,
    recent: int = 10,
) -> str:
    """Format Today, N-day rollup, model/project breakdown, and recent turns."""
    if not records:
        return "No Brogrammer usage recorded yet."

    ref_now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    today_date = ref_now.date()
    cutoff = ref_now - timedelta(days=days)

    parsed_rows: list[tuple[datetime | None, dict[str, Any]]] = [
        (_parse_utc_timestamp(row.get("timestamp")), row) for row in records
    ]
    today_items = [row for dt, row in parsed_rows if dt is not None and dt.date() == today_date]
    window_rows = [(dt, row) for dt, row in parsed_rows if dt is None or dt >= cutoff]
    window_items = [row for _, row in window_rows]

    model_counts = Counter(_record_model_label(row) for row in window_items)
    project_counts = Counter(str(row.get("project") or "unknown") for row in window_items)
    top_models = ", ".join(f"{name} ({cnt})" for name, cnt in model_counts.most_common(3)) or "none"
    top_projects = (
        ", ".join(f"{name} ({cnt})" for name, cnt in project_counts.most_common(3)) or "none"
    )

    lines = [
        _summarize_window("Today", today_items),
        _summarize_window(f"Last {days}d", window_items),
        f"Top models: {top_models}",
        f"Top projects: {top_projects}",
        "",
        "Recent turns:",
    ]

    status_map = {"ok": "OK", "error": "ERR", "canceled": "CANC"}
    for dt, row in reversed(window_rows[-recent:]):
        hhmm = dt.astimezone().strftime("%H:%M") if dt is not None else "--:--"
        project = str(row.get("project") or "unknown")[:18]
        model_label = _record_model_label(row)
        dur_sec = int(row.get("duration_ms") or 0) / 1000.0
        status_label = status_map.get(str(row.get("status") or ""), "ERR")
        files = int(row.get("files_changed") or 0)
        preview = str(row.get("prompt_preview") or "").strip()
        preview_part = f'  "{preview}"' if preview else ""
        lines.append(
            f"  {hhmm}  {project}  {model_label}  {dur_sec:.1f}s  {status_label}  "
            f"{files} file(s){preview_part}"
        )
    return "\n".join(lines)


@app.command()
def stats(
    days: int = typer.Option(
        7,
        "--days",
        "-d",
        min=1,
        max=365,
        help="Number of days to summarize.",
    ),
    recent: int = typer.Option(
        10,
        "--recent",
        "-n",
        min=1,
        max=50,
        help="Number of recent turns to display.",
    ),
) -> None:
    """Show today & 7-day Brogrammer usage statistics from ~/.brogrammer/usage-log.jsonl."""
    typer.echo(format_usage_stats(load_usage_records(), days=days, recent=recent))
