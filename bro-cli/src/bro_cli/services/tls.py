from __future__ import annotations

import ipaddress
import logging
import os
import re
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from bro_cli.services.state import global_state_dir, init_global_state

logger = logging.getLogger(__name__)

TLS_DIR_NAME = "tls"
TLS_CERT_FILE_NAME = "cert.pem"
TLS_KEY_FILE_NAME = "key.pem"
TLS_FINGERPRINT_RE = re.compile(r"^[0-9a-f]{64}$")
CERT_VALIDITY_DAYS = 365
CERT_RENEW_THRESHOLD_DAYS = 7


@dataclass(frozen=True)
class HostTlsCert:
    cert_path: Path
    key_path: Path
    fingerprint_sha256: str


def is_valid_tls_fingerprint(value: str | None) -> bool:
    return isinstance(value, str) and bool(TLS_FINGERPRINT_RE.fullmatch(value))


def format_short_fingerprint(fingerprint_sha256: str) -> str:
    if not is_valid_tls_fingerprint(fingerprint_sha256):
        raise ValueError("Invalid SHA-256 TLS fingerprint.")
    prefix = fingerprint_sha256[:12]
    return f"{prefix[0:4]}:{prefix[4:8]}:{prefix[8:12]}"


def host_tls_dir() -> Path:
    return global_state_dir() / TLS_DIR_NAME


def _write_bytes_atomic(path: Path, data: bytes, *, mode: int | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        if mode is not None and os.name != "nt":
            os.chmod(tmp_path, mode)
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(tmp_path, path)
        if mode is not None and os.name != "nt":
            os.chmod(path, mode)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def _load_valid_existing(cert_path: Path, key_path: Path) -> HostTlsCert | None:
    if not cert_path.is_file() or not key_path.is_file():
        return None
    try:
        cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
        private_key = serialization.load_pem_private_key(key_path.read_bytes(), password=None)
    except (OSError, ValueError) as exc:
        logger.warning("Existing host TLS cert/key could not be loaded; regenerating: %s", exc)
        return None

    now = datetime.now(timezone.utc)
    renew_cutoff = now + timedelta(days=CERT_RENEW_THRESHOLD_DAYS)
    if cert.not_valid_after_utc <= renew_cutoff:
        logger.warning("Existing host TLS cert is expiring soon; regenerating.")
        return None

    cert_pub_bytes = cert.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    key_pub_bytes = private_key.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    if cert_pub_bytes != key_pub_bytes:
        logger.warning("Existing host TLS cert/key mismatch; regenerating.")
        return None

    fingerprint = cert.fingerprint(hashes.SHA256()).hex().lower()
    return HostTlsCert(cert_path=cert_path, key_path=key_path, fingerprint_sha256=fingerprint)


def _generate_self_signed_cert(cert_path: Path, key_path: Path) -> HostTlsCert:
    private_key = ec.generate_private_key(ec.SECP256R1())
    subject = issuer = x509.Name(
        [x509.NameAttribute(NameOID.COMMON_NAME, "brogrammer.local")]
    )
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=CERT_VALIDITY_DAYS))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),
            critical=False,
        )
        .add_extension(
            x509.SubjectAlternativeName(
                [
                    x509.DNSName("brogrammer.local"),
                    x509.DNSName("localhost"),
                    x509.IPAddress(ipaddress.IPv4Address("127.0.0.1")),
                ]
            ),
            critical=False,
        )
        .sign(private_key=private_key, algorithm=hashes.SHA256())
    )

    key_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM)

    _write_bytes_atomic(key_path, key_pem, mode=0o600)
    _write_bytes_atomic(cert_path, cert_pem, mode=0o644)

    fingerprint = cert.fingerprint(hashes.SHA256()).hex().lower()
    return HostTlsCert(cert_path=cert_path, key_path=key_path, fingerprint_sha256=fingerprint)


def load_or_create_host_tls(*, rotate: bool = False) -> HostTlsCert:
    """Return the persistent ECDSA P-256 self-signed TLS cert/key and SHA-256 fingerprint."""
    init_global_state()
    tls_dir = host_tls_dir()
    tls_dir.mkdir(parents=True, exist_ok=True)
    if os.name != "nt":
        os.chmod(tls_dir, 0o700)

    cert_path = tls_dir / TLS_CERT_FILE_NAME
    key_path = tls_dir / TLS_KEY_FILE_NAME
    if not rotate:
        existing = _load_valid_existing(cert_path, key_path)
        if existing is not None:
            return existing
    return _generate_self_signed_cert(cert_path, key_path)
