import { useCallback, useState } from "react";
import { probePairingHost } from "../services/api";
import { reportClientError } from "../services/clientLogger";
import { confirmPendingPairing, type PendingPairingTarget } from "../services/pairingFlow";
import type { PairVerifyResponse, PairingQR } from "../types/protocol";

export interface UsePairingFlowOptions {
  initialError?: string | null;
  retentionHours?: number;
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
  confirmPendingPair: () => Promise<void>;
  cancelPendingPair: () => void;
  clearError: () => void;
}

/** Coordinate QR probing and pairing confirmation for ScanningScreen. */
export function usePairingFlow({
  initialError = null,
  retentionHours,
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
        const verified = await probePairingHost(qr, { maxAgeHours: retentionHours });
        setPendingPair({ qr, host: verified });
      } catch (err) {
        reportClientError("network", "probePairingHost", err, "warn");
        setError(err instanceof Error ? err.message : "Pairing failed.");
      } finally {
        setBusy(false);
      }
    },
    [retentionHours],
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
    confirmPendingPair,
    cancelPendingPair,
    clearError,
  };
}
