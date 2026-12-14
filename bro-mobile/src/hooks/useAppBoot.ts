import { useCallback, useEffect, useState } from "react";
import { verifyPairing } from "../services/api";
import { resetGeminiFailoverState } from "../services/gemini";
import { shouldAutoStartListening } from "../services/pairingFlow";
import {
  DEFAULT_APP_SETTINGS,
  clearGeminiApiKey,
  clearGeminiBackupApiKey,
  loadSettings,
  saveSettings,
  testGeminiApiKey,
  type AppSettings,
  type GeminiKeyTestResult,
} from "../services/settings";
import { clearPairing, loadPairing } from "../services/storage";
import type { PairVerifyResponse, PairingQR } from "../types/protocol";

export interface PairedState {
  qr: PairingQR;
  host: PairVerifyResponse;
  pairingConfirmed: boolean;
}

export interface UseAppBootResult {
  booting: boolean;
  paired: PairedState | null;
  bootError: string | null;
  settings: AppSettings;
  settingsLoadError: string | null;
  autoStartListening: boolean;
  clearBootError: () => void;
  handlePaired: (
    qr: PairingQR,
    host: PairVerifyResponse,
    options?: { pairingConfirmed?: boolean },
  ) => void;
  handleUnpair: () => Promise<void>;
  handleSaveSettings: (next: AppSettings) => Promise<void>;
  handleClearApiKey: () => Promise<void>;
  handleClearBackupApiKey: () => Promise<void>;
  handleTestApiKey: (apiKey: string, modelId?: string) => Promise<GeminiKeyTestResult>;
}

/**
 * Own root app startup, pairing restore/unpair, and settings persistence
 * so the Presentation layer never touches storage or network Data modules directly.
 */
export function useAppBoot(): UseAppBootResult {
  const [booting, setBooting] = useState(true);
  const [paired, setPaired] = useState<PairedState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoadError, setSettingsLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      let retentionHours = DEFAULT_APP_SETTINGS.conversationRetentionHours;
      try {
        const storedSettings = await loadSettings();
        retentionHours = storedSettings.conversationRetentionHours;
        if (active) {
          setSettings(storedSettings);
          setSettingsLoadError(null);
        }
      } catch (err) {
        if (active) {
          setSettingsLoadError(
            err instanceof Error ? err.message : "Could not load saved settings.",
          );
        }
      }

      try {
        const stored = await loadPairing();
        if (!stored || !active) {
          return;
        }
        const host = await verifyPairing(stored, 3000, fetch, retentionHours);
        if (active) {
          setPaired({ qr: stored, host, pairingConfirmed: false });
        }
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err.message : "Could not reconnect to host.");
        }
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    }
    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const handlePaired = useCallback(
    (
      qr: PairingQR,
      host: PairVerifyResponse,
      options?: { pairingConfirmed?: boolean },
    ) => {
      setBootError(null);
      setPaired({
        qr,
        host,
        pairingConfirmed: Boolean(options?.pairingConfirmed),
      });
    },
    [],
  );

  const handleUnpair = useCallback(async () => {
    await clearPairing();
    setPaired(null);
    setBootError(null);
  }, []);

  const clearBootError = useCallback(() => {
    setBootError(null);
  }, []);

  const handleSaveSettings = useCallback(async (next: AppSettings) => {
    const saved = await saveSettings(next);
    setSettings(saved);
    setSettingsLoadError(null);
    resetGeminiFailoverState();
  }, []);

  const handleClearApiKey = useCallback(async () => {
    await clearGeminiApiKey();
    setSettings((prev) => ({ ...prev, geminiApiKey: "" }));
    resetGeminiFailoverState();
  }, []);

  const handleClearBackupApiKey = useCallback(async () => {
    await clearGeminiBackupApiKey();
    setSettings((prev) => ({ ...prev, geminiBackupApiKey: "" }));
    resetGeminiFailoverState();
  }, []);

  const handleTestApiKey = useCallback(
    (apiKey: string, modelId?: string) => testGeminiApiKey(apiKey, modelId),
    [],
  );

  return {
    booting,
    paired,
    bootError,
    settings,
    settingsLoadError,
    autoStartListening: paired ? shouldAutoStartListening(paired.pairingConfirmed, settings) : false,
    clearBootError,
    handlePaired,
    handleUnpair,
    handleSaveSettings,
    handleClearApiKey,
    handleClearBackupApiKey,
    handleTestApiKey,
  };
}
