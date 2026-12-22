import type { PairVerifyResponse, PairingQR } from "../../types/protocol";
import type { AppSettings } from "../core/settings";
import { clearPairing, savePairing, type PairingStoreAdapter } from "../core/storage";
import type { WsConnectionStatus } from "./wsClient";

export interface PendingPairingTarget {
  qr: PairingQR;
  host: PairVerifyResponse;
}

export interface ConfirmedPairingOutcome {
  qr: PairingQR;
  host: PairVerifyResponse;
  pairingConfirmed: true;
}

export async function confirmPendingPairing(
  pending: PendingPairingTarget,
  storage?: PairingStoreAdapter,
): Promise<ConfirmedPairingOutcome> {
  await savePairing(pending.qr, storage);
  return {
    qr: pending.qr,
    host: pending.host,
    pairingConfirmed: true,
  };
}

export interface LocalDisconnectDeps {
  disconnectClient: () => void;
  resetLocalState: () => void;
  clearStoredPairing?: () => Promise<void>;
  onUnpaired?: () => void;
}

export async function disconnectSessionLocally(deps: LocalDisconnectDeps): Promise<void> {
  deps.disconnectClient();
  deps.resetLocalState();
  if (deps.clearStoredPairing) {
    await deps.clearStoredPairing();
  } else {
    await clearPairing();
  }
  deps.onUnpaired?.();
}

export function shouldAutoStartListening(
  pairingConfirmed: boolean,
  settings: Pick<AppSettings, "autoListen">,
): boolean {
  return pairingConfirmed && settings.autoListen;
}

export function shouldShowReconnectBanner(status: WsConnectionStatus): boolean {
  return status === "reconnecting" || status === "disconnected";
}
