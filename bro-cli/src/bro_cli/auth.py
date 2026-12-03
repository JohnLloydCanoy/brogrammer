from __future__ import annotations

import secrets


def extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]


def verify_bearer_token(authorization: str | None, expected_key: str) -> bool:
    token = extract_bearer_token(authorization)
    if token is None or not expected_key:
        return False
    return secrets.compare_digest(token, expected_key)
