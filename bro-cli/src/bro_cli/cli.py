from __future__ import annotations

import asyncio
import os
import signal
import socket
import sys
import uuid
from pathlib import Path
from types import FrameType
from typing import Any, cast

import typer
import uvicorn

from bro_cli import __version__
from bro_cli.app import create_app
from bro_cli.common import DEFAULT_PORT
from bro_cli.monitor import (
    MobileLogFilterLevel,
    format_mobile_log_entries,
    mobile_logs_path,
    read_mobile_logs,
)
from bro_cli.runners.terminal_manager import (
    CHAT_STATE_DEBOUNCE_SEC,
    ECO_CHAT_STATE_DEBOUNCE_SEC,
    ECO_IDLE_PROVIDER_POLL_SEC,
    ECO_MAX_TABS,
    IDLE_PROVIDER_POLL_SEC,
    MAX_TABS,
)
from bro_cli.services.activity_log import ActivityLog, configure_verbose_logging
from bro_cli.services.checks import check_prerequisites, check_runtime_bundle
from bro_cli.services.context_map import generate_context_map, install_pre_commit_hook
from bro_cli.services.daemon import (
    is_daemon_running,
    read_pid,
    remove_pid,
    spawn_background,
    stop_daemon,
    wait_for_daemon_pid,
    write_pid,
)
from bro_cli.services.discovery import DISCOVERY_UDP_PORT, DiscoveryBroadcaster
from bro_cli.services.pairing import (
    DEFAULT_FIREWALL_PROFILE,
    PairingInfo,
    PairingPinManager,
    apply_windows_firewall_rule,
    build_windows_firewall_command,
    check_windows_firewall_hint,
    format_pairing_notice,
    is_rfc1918_private_ip,
    pick_available_port,
    select_best_lan_ips,
)
from bro_cli.services.process_control import apply_low_priority
from bro_cli.services.project_watcher import ProjectFileWatcher
from bro_cli.services.projects import compute_project_id, load_or_create_host_id
from bro_cli.services.state import (
    init_global_state,
    init_project_state,
    load_or_create_host_key,
    load_usage_records,
    read_runtime_info,
    remove_runtime_info,
    write_runtime_info,
)
from bro_cli.services.stats import format_usage_stats
from bro_cli.services.tls import (
    HostTlsCert,
    format_short_fingerprint,
    load_or_create_host_tls,
)

_API_KEY_ENV = "BROGRAMMER_API_KEY"
_PAIRING_PIN_ENV = "BROGRAMMER_PAIRING_PIN"
_DAEMON_CHILD_ENV = "BROGRAMMER_DAEMON_CHILD"
DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT_SEC = 3


class _BrogrammerServer(uvicorn.Server):
    """Uvicorn server that shuts down cleanly on SIGINT without re-raising into asyncio.Runner."""

    def __init__(self, config: uvicorn.Config, *, activity_log: ActivityLog) -> None:
        super().__init__(config)
        self._activity_log = activity_log
        self._logged_stopping = False

    def handle_exit(self, sig: int, frame: FrameType | None) -> None:
        # Omit _captured_signals append so capture_signals() does not re-raise SIGINT into Runner.
        if self.should_exit and sig == signal.SIGINT:
            self.force_exit = True
        else:
            self.should_exit = True

    async def shutdown(self, sockets: list[socket.socket] | None = None) -> None:
        if not self._logged_stopping:
            self._logged_stopping = True
            self._activity_log.log("HOST", "Stopping host daemon...")
        await super().shutdown(sockets=sockets)
        if self.force_exit:
            lifespan = getattr(self, "lifespan", None)
            shutdown_event = getattr(lifespan, "shutdown_event", None)
            if (
                lifespan is not None
                and shutdown_event is not None
                and not shutdown_event.is_set()
                and not getattr(lifespan, "error_occurred", False)
            ):
                try:
                    async with asyncio.timeout(float(DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT_SEC)):
                        await lifespan.shutdown()
                except (TimeoutError, asyncio.CancelledError):
                    pass

app = typer.Typer(
    name="brogrammer",
    help="Voice-controlled mobile-to-laptop development bridge.",
    no_args_is_help=True,
)


def _daemon_start_cmd(
    port: int,
    host: str | None,
    verbose: bool = False,
    no_broadcast: bool = False,
    no_tls: bool = False,
    max_tabs: int | None = None,
    eco: bool = False,
) -> list[str]:
    if getattr(sys, "frozen", False):
        cmd = [sys.executable, "start", "--port", str(port)]
    else:
        cmd = [sys.executable, "-m", "bro_cli", "start", "--port", str(port)]
    if host:
        cmd.extend(["--host", host])
    if verbose:
        cmd.append("--verbose")
    if no_broadcast:
        cmd.append("--no-broadcast")
    if no_tls:
        cmd.append("--no-tls")
    if max_tabs is not None:
        cmd.extend(["--max-tabs", str(max_tabs)])
    if eco:
        cmd.append("--eco")
    return cmd


def build_uvicorn_config(
    fast_app: Any,
    bind_host: str,
    port: int,
    *,
    verbose: bool = False,
    ssl_certfile: str | None = None,
    ssl_keyfile: str | None = None,
    timeout_graceful_shutdown: int = DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT_SEC,
) -> uvicorn.Config:
    """Build Uvicorn configuration with access/debug logs suppressed unless verbose."""
    kwargs: dict[str, Any] = {
        "host": bind_host,
        "port": port,
        "access_log": verbose,
        "log_level": "debug" if verbose else "warning",
        "timeout_graceful_shutdown": timeout_graceful_shutdown,
    }
    if ssl_certfile and ssl_keyfile:
        kwargs["ssl_certfile"] = ssl_certfile
        kwargs["ssl_keyfile"] = ssl_keyfile
    return uvicorn.Config(fast_app, **kwargs)


def _run_server(
    project_root: Path,
    advertise_host: str,
    bind_host: str,
    port: int,
    api_key: str,
    *,
    fallback_ips: tuple[str, ...] = (),
    show_qr: bool,
    verbose: bool = False,
    enable_broadcast: bool = True,
    initial_pin: str | None = None,
    tls_cert: HostTlsCert | None = None,
    max_tabs: int | None = None,
    eco: bool = False,
) -> None:
    activity_log = ActivityLog(secrets=(api_key,))
    apply_low_priority()
    resolved_max_tabs = max_tabs if max_tabs is not None else (ECO_MAX_TABS if eco else MAX_TABS)
    chat_debounce_sec = ECO_CHAT_STATE_DEBOUNCE_SEC if eco else CHAT_STATE_DEBOUNCE_SEC
    idle_provider_poll_sec = ECO_IDLE_PROVIDER_POLL_SEC if eco else IDLE_PROVIDER_POLL_SEC
    host_id = load_or_create_host_id()
    project_id = compute_project_id(project_root)
    boot_id = str(uuid.uuid4())
    tls_fp = tls_cert.fingerprint_sha256 if tls_cert is not None else None
    pin_manager = PairingPinManager(initial_pin=initial_pin) if enable_broadcast else None
    discovery_broadcaster = (
        DiscoveryBroadcaster(
            api_key=api_key,
            host_id=host_id,
            host_name=socket.gethostname() or "Brogrammer Host",
            project_id=project_id,
            project_name=project_root.name,
            advertise_host=advertise_host,
            port=port,
            session_boot_id=boot_id,
            fallback_ips=fallback_ips,
            tls_fp=tls_fp,
            udp_port=DISCOVERY_UDP_PORT,
            activity_log=activity_log,
        )
        if enable_broadcast
        else None
    )

    def _on_startup() -> list[asyncio.Task[None]]:
        # Write runtime.json before daemon.pid so --background parent sees resolved host/port.
        write_runtime_info(project_root, host=advertise_host, port=port, pid=os.getpid())
        write_pid(project_root, os.getpid())
        scheme = "https" if tls_fp else "http"
        activity_log.log(
            "HOST",
            f"Brogrammer v{__version__} listening on {scheme}://{advertise_host}:{port} "
            f"(project: {project_root.name}, PID: {os.getpid()}"
            f"{', eco' if eco else ''}, max_tabs={resolved_max_tabs})",
        )
        if tls_cert is None:
            typer.echo(
                "Warning: --no-tls enabled; LAN traffic is unencrypted.",
                err=True,
            )
        if not advertise_host.startswith("127.") and not is_rfc1918_private_ip(advertise_host):
            if enable_broadcast:
                typer.echo(
                    f"Warning: {advertise_host} is not a private RFC1918 LAN IP; "
                    "UDP broadcast discovery disabled for safety.",
                    err=True,
                )
            else:
                typer.echo(
                    f"Warning: {advertise_host} is not a private RFC1918 LAN IP.",
                    err=True,
                )
        startup_tasks: list[asyncio.Task[None]] = []

        if show_qr:
            typer.echo(
                format_pairing_notice(
                    PairingInfo(
                        ip=advertise_host,
                        port=port,
                        key=api_key,
                        ips=fallback_ips,
                        tls_fp=tls_fp,
                    ),
                    check_firewall=False,
                    include_firewall_hint=False,
                    discovery_udp_port=DISCOVERY_UDP_PORT if enable_broadcast else None,
                )
            )
            if pin_manager is not None and pin_manager.active_pin is not None:
                fp_suffix = f" | TLS FP: {format_short_fingerprint(tls_fp)}" if tls_fp else ""
                typer.echo(
                    f"LAN Pairing PIN (5m, single-use): {pin_manager.active_pin}{fp_suffix} "
                    "(restart `brogrammer start` to generate a new PIN)"
                )
            if os.name == "nt":
                async def _emit_firewall_hint() -> None:
                    hint = await asyncio.to_thread(
                        check_windows_firewall_hint,
                        port,
                        discovery_udp_port=DISCOVERY_UDP_PORT if enable_broadcast else None,
                    )
                    typer.echo(hint)

                fw_task = asyncio.create_task(_emit_firewall_hint())
                startup_tasks.append(fw_task)
                fw_task.add_done_callback(
                    lambda t: startup_tasks.remove(t) if t in startup_tasks else None
                )

        return startup_tasks

    pending_startup_tasks: list[asyncio.Task[None]] = []

    def _on_startup_wrapper() -> None:
        pending_startup_tasks.extend(_on_startup())

    def _on_shutdown_cleanup() -> None:
        for task in list(pending_startup_tasks):
            if not task.done():
                task.cancel()
        pending_startup_tasks.clear()

    server_ref: list[uvicorn.Server] = []

    def _request_shutdown() -> None:
        if server_ref:
            server_ref[0].should_exit = True

    fast_app = create_app(
        project_root=project_root,
        api_key=api_key,
        session_boot_id=boot_id,
        on_startup=_on_startup_wrapper,
        on_shutdown=_on_shutdown_cleanup,
        on_end_session=_request_shutdown,
        activity_log=activity_log,
        verbose=verbose,
        host_id=host_id,
        project_id=project_id,
        pairing_pin_manager=pin_manager,
        discovery_broadcaster=discovery_broadcaster,
        project_watcher=ProjectFileWatcher(project_root, activity_log=activity_log),
        tls_fingerprint=tls_fp,
        max_tabs=resolved_max_tabs,
        chat_debounce_sec=chat_debounce_sec,
        idle_provider_poll_sec=idle_provider_poll_sec,
    )
    config = build_uvicorn_config(
        fast_app,
        bind_host,
        port,
        verbose=verbose,
        ssl_certfile=str(tls_cert.cert_path) if tls_cert is not None else None,
        ssl_keyfile=str(tls_cert.key_path) if tls_cert is not None else None,
    )
    server = _BrogrammerServer(config, activity_log=activity_log)
    server_ref.append(server)
    configure_verbose_logging(
        verbose,
        secrets=(api_key,),
        activity_log=activity_log,
        is_shutting_down=lambda: server.should_exit or server.force_exit,
    )
    try:
        server.run()
    except (KeyboardInterrupt, asyncio.CancelledError):
        pass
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
    host: str | None = typer.Option(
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
        help=f"Port to bind the local server (default: {DEFAULT_PORT}).",
    ),
    verbose: bool = typer.Option(
        False,
        "--verbose",
        "-v",
        help="Show raw Uvicorn access logs and debug output.",
    ),
    new_key: bool = typer.Option(
        False,
        "--new-key",
        help="Rotate the persistent host pairing key (invalidates previously paired phones).",
    ),
    no_broadcast: bool = typer.Option(
        False,
        "--no-broadcast",
        help="Disable private-LAN UDP broadcast discovery and PIN pairing.",
    ),
    no_tls: bool = typer.Option(
        False,
        "--no-tls",
        help="Disable self-signed LAN TLS (plaintext http/ws fallback for legacy clients).",
    ),
    max_tabs: int | None = typer.Option(
        None,
        "--max-tabs",
        min=1,
        max=MAX_TABS,
        help=f"Maximum concurrent terminal tabs (1-{MAX_TABS}; default: {MAX_TABS}, or {ECO_MAX_TABS} with --eco).",
    ),
    eco: bool = typer.Option(
        False,
        "--eco",
        help=(
            f"Lower CPU/power usage (caps default tabs at {ECO_MAX_TABS}, "
            "slower idle polling and chat updates)."
        ),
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

    existing_pid = is_daemon_running(project_root)
    if existing_pid is not None and existing_pid != os.getpid():
        typer.echo(
            f"Brogrammer is already running for this project (PID {existing_pid}). "
            "Run `brogrammer stop` first.",
            err=True,
        )
        raise typer.Exit(code=1)
    if read_pid(project_root) not in (None, os.getpid()):
        remove_pid(project_root)
        remove_runtime_info(project_root)

    if background:
        api_key = load_or_create_host_key(rotate=new_key)
        tls_cert = None if no_tls else load_or_create_host_tls(rotate=new_key)
        tls_fp = tls_cert.fingerprint_sha256 if tls_cert is not None else None
        bg_pin = PairingPinManager().active_pin if not no_broadcast else None
        remove_pid(project_root)
        remove_runtime_info(project_root)
        cmd = _daemon_start_cmd(
            port,
            host,
            verbose=verbose,
            no_broadcast=no_broadcast,
            no_tls=no_tls,
            max_tabs=max_tabs,
            eco=eco,
        )
        child_env = {**os.environ, _API_KEY_ENV: api_key, _DAEMON_CHILD_ENV: "1"}
        if bg_pin is not None:
            child_env[_PAIRING_PIN_ENV] = bg_pin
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
        _, candidate_fallbacks = select_best_lan_ips(host)
        fallback_ips = tuple(ip for ip in candidate_fallbacks if ip != resolved_host)
        typer.echo(
            f"Started Brogrammer daemon in background (PID {pid}) "
            f"on {resolved_host}:{resolved_port}."
        )
        if tls_cert is None:
            typer.echo(
                "Warning: --no-tls enabled; LAN traffic is unencrypted.",
                err=True,
            )
        typer.echo(
            format_pairing_notice(
                PairingInfo(
                    ip=resolved_host,
                    port=resolved_port,
                    key=api_key,
                    ips=fallback_ips,
                    tls_fp=tls_fp,
                ),
                check_firewall=True,
                discovery_udp_port=DISCOVERY_UDP_PORT if not no_broadcast else None,
            )
        )
        if bg_pin is not None:
            fp_suffix = f" | TLS FP: {format_short_fingerprint(tls_fp)}" if tls_fp else ""
            typer.echo(
                f"LAN Pairing PIN (5m, single-use): {bg_pin}{fp_suffix} "
                "(restart `brogrammer start` to generate a new PIN)"
            )
        return

    is_daemon_child = os.environ.pop(_DAEMON_CHILD_ENV, "") == "1"
    api_key = os.environ.pop(_API_KEY_ENV, "") or load_or_create_host_key(rotate=new_key)
    tls_cert = (
        None
        if no_tls
        else load_or_create_host_tls(rotate=new_key and not is_daemon_child)
    )
    initial_pin = os.environ.pop(_PAIRING_PIN_ENV, "") or None
    resolved_host, fallback_ips = select_best_lan_ips(host)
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
        fallback_ips=fallback_ips,
        show_qr=not is_daemon_child,
        verbose=verbose,
        enable_broadcast=not no_broadcast,
        initial_pin=initial_pin,
        tls_cert=tls_cert,
        max_tabs=max_tabs,
        eco=eco,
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


@app.command("mobile-logs")
def mobile_logs(
    tail: int = typer.Option(
        50,
        "--tail",
        "-n",
        min=1,
        max=500,
        help="Number of recent mobile log entries to display.",
    ),
    level: str = typer.Option(
        "all",
        "--level",
        "-l",
        help="Minimum severity filter: all, info, warn, or error.",
    ),
) -> None:
    """Inspect recent redacted mobile app logs from <project>/.brogrammer/mobile-logs.jsonl."""
    normalized = level.strip().lower()
    if normalized not in ("all", "info", "warn", "error"):
        typer.echo("Error: --level must be one of: all, info, warn, error.", err=True)
        raise typer.Exit(code=1)
    log_path = mobile_logs_path(Path.cwd().resolve())
    entries = read_mobile_logs(
        log_path,
        tail=tail,
        level=cast(MobileLogFilterLevel, normalized),
    )
    typer.echo(format_mobile_log_entries(entries, log_path))


@app.command("allow-firewall")
def allow_firewall(
    port: int = typer.Option(
        DEFAULT_PORT,
        "--port",
        "-p",
        min=1,
        max=65535,
        help=f"TCP port to allow (default: {DEFAULT_PORT}).",
    ),
    profile: str = typer.Option(
        DEFAULT_FIREWALL_PROFILE,
        "--profile",
        help="Windows Firewall profile: Private, Public, or Private,Public.",
    ),
    dry_run: bool = typer.Option(
        False,
        "--dry-run",
        help="Print the PowerShell firewall command without requesting UAC elevation.",
    ),
) -> None:
    """Allow Brogrammer inbound LAN traffic through Windows Defender Firewall via UAC."""
    program = sys.executable
    if dry_run:
        try:
            cmd = build_windows_firewall_command(
                port,
                program=program,
                profile=profile,
                discovery_udp_port=DISCOVERY_UDP_PORT,
            )
        except ValueError as exc:
            typer.echo(f"Error: {exc}", err=True)
            raise typer.Exit(code=2) from exc
        typer.echo(cmd)
        return

    try:
        ok, message = apply_windows_firewall_rule(
            port,
            program=program,
            profile=profile,
            discovery_udp_port=DISCOVERY_UDP_PORT,
        )
    except ValueError as exc:
        typer.echo(f"Error: {exc}", err=True)
        raise typer.Exit(code=2) from exc
    typer.echo(message, err=not ok)
    if not ok:
        raise typer.Exit(code=1)


@app.command("self-check")
def self_check() -> None:
    """Verify bundled runtime dependencies (pyte, cryptography, and PTY backend)."""
    errors = check_runtime_bundle()
    if errors:
        for err in errors:
            typer.echo(f"Error: {err}", err=True)
        raise typer.Exit(code=1)
    typer.echo("Runtime self-check passed (pyte, cryptography, PTY backend).")
