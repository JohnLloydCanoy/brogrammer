import { useCallback, useState } from "react";
import {
  PairingError,
  exchangePairingPin,
  probePairingHostWithFallback,
} from "../services/network/api";
import { verifyBeaconHmac } from "../services/network/discovery";
import { reportClientError } from "../services/core/clientLogger";
import { confirmPendingPairing, type PendingPairingTarget } from "../services/network/pairingFlow";
import type { DiscoveryBeacon, PairVerifyResponse, PairingQR } from "../types/protocol";

export type DiscoveredHostConnectResult =
  | { status: "pending_confirm" }
  | { status: "pin_required" }
  | { status: "error"; message: string };

export interface UsePairingFlowOptions {
  initialError?: string | null;
  retentionHours?: number;
  getHostKeyByHostId?: (hostId: string) => Promise<string | null>;
  onPaired: (
    qr: PairingQR,
    verified: PairVerifyResponse,
    options?: { pairingConfirmed: boolean },
  ) => void;
}

export interface UsePairingFlowResult {
  busy: boolean;
  confirming: boolean;
  pendingPair: PendingPairingTarget | null;
  error: string | null;
  probeQr: (qr: PairingQR) => Promise<void>;
  connectToDiscoveredHost: (beacon: DiscoveryBeacon) => Promise<DiscoveredHostConnectResult>;
  exchangePin: (beacon: DiscoveryBeacon, pin: string) => Promise<boolean>;
  confirmPendingPair: () => Promise<void>;
  cancelPendingPair: () => void;
  clearError: () => void;
}

/** Coordinate QR probing, LAN discovery, and pairing confirmation for ScanningScreen. */
export function usePairingFlow({
  initialError = null,
  retentionHours,
  getHostKeyByHostId,
  onPaired,
}: UsePairingFlowOptions): UsePairingFlowResult {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pendingPair, setPendingPair] = useState<PendingPairingTarget | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const probeQr = useCallback(
    async (qr: PairingQR) => {
      setBusy(true);
      setError(null);
      try {
        const resolved = await probePairingHostWithFallback(qr, {
          maxAgeHours: retentionHours,
        });
        setPendingPair({ qr: resolved.qr, host: resolved.host });
      } catch (err) {
        reportClientError("network", "probePairingHost", err, "warn");
        setError(err instanceof Error ? err.message : "Pairing failed.");
      } finally {
        setBusy(false);
      }
    },
    [retentionHours],
  );

  const connectToDiscoveredHost = useCallback(
    async (beacon: DiscoveryBeacon): Promise<DiscoveredHostConnectResult> => {
      setBusy(true);
      setError(null);
      try {
        const savedKey = getHostKeyByHostId
          ? await getHostKeyByHostId(beacon.host_id)
          : null;
        // Require a valid local HMAC proof before sending any saved key over HTTP.
        if (!savedKey || !verifyBeaconHmac(beacon, savedKey)) {
          return { status: "pin_required" };
        }
        const qr: PairingQR = {
          ip: beacon.ip,
          ...(beacon.ips?.length ? { ips: beacon.ips } : {}),
          port: beacon.port,
          key: savedKey,
          ...(beacon.tls_fp ? { tls_fp: beacon.tls_fp } : {}),
        };
        const resolved = await probePairingHostWithFallback(qr, {
          maxAgeHours: retentionHours,
        });
        setPendingPair({ qr: resolved.qr, host: resolved.host });
        return { status: "pending_confirm" };
      } catch (err) {
        if (err instanceof PairingError && err.code === "unauthorized") {
          return { status: "pin_required" };
        }
        reportClientError("network", "connectToDiscoveredHost", err, "warn");
        const message = err instanceof Error ? err.message : "Could not connect to host.";
        setError(message);
        return { status: "error", message };
      } finally {
        setBusy(false);
      }
    },
    [getHostKeyByHostId, retentionHours],
  );

  const exchangePin = useCallback(
    async (beacon: DiscoveryBeacon, pin: string): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const resolved = await exchangePairingPin(beacon, pin);
        setPendingPair({ qr: resolved.qr, host: resolved.host });
        return true;
      } catch (err) {
        reportClientError("network", "exchangePairingPin", err, "warn");
        setError(err instanceof Error ? err.message : "PIN pairing failed.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const confirmPendingPair = useCallback(async () => {
    if (!pendingPair || confirming) {
      return;
    }
    setConfirming(true);
    setError(null);
    try {
      const outcome = await confirmPendingPairing(pendingPair);
      setPendingPair(null);
      onPaired(outcome.qr, outcome.host, { pairingConfirmed: outcome.pairingConfirmed });
    } catch (err) {
      reportClientError("storage", "confirmPendingPairing", err);
      setError(err instanceof Error ? err.message : "Could not save pairing.");
      setPendingPair(null);
    } finally {
      setConfirming(false);
    }
  }, [pendingPair, confirming, onPaired]);

  const cancelPendingPair = useCallback(() => {
    if (!confirming) {
      setPendingPair(null);
    }
  }, [confirming]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    busy,
    confirming,
    pendingPair,
    error,
    probeQr,
    connectToDiscoveredHost,
    exchangePin,
    confirmPendingPair,
    cancelPendingPair,
    clearError,
  };
}
