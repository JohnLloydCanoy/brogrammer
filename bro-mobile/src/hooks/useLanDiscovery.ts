import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { reportClientError } from "../services/core/clientLogger";
import {
  createLanDiscoveryClient,
  isDiscoveryAvailable,
  type LanDiscoveryClient,
} from "../services/network/discovery";
import type { DiscoveryBeacon } from "../types/protocol";

export interface UseLanDiscoveryOptions {
  enabled: boolean;
  onBeaconsChange?: (beacons: readonly DiscoveryBeacon[]) => void;
}

export interface UseLanDiscoveryResult {
  available: boolean;
  beacons: readonly DiscoveryBeacon[];
  probe: () => void;
}

/**
 * Own a single foreground AppState-aware UDP LAN discovery listener across the app.
 * Closes the socket while backgrounded and restarts + probes immediately on resume.
 */
export function useLanDiscovery({
  enabled,
  onBeaconsChange,
}: UseLanDiscoveryOptions): UseLanDiscoveryResult {
  const [available, setAvailable] = useState<boolean>(() => isDiscoveryAvailable());
  const [beacons, setBeacons] = useState<DiscoveryBeacon[]>([]);
  const clientRef = useRef<LanDiscoveryClient | null>(null);
  const onBeaconsChangeRef = useRef(onBeaconsChange);
  onBeaconsChangeRef.current = onBeaconsChange;

  const stopClient = useCallback(() => {
    const current = clientRef.current;
    if (!current) {
      return;
    }
    clientRef.current = null;
    current.stop();
  }, []);

  const startClient = useCallback((): boolean => {
    if (clientRef.current !== null) {
      return true;
    }
    const canDiscover = isDiscoveryAvailable();
    setAvailable(canDiscover);
    if (!canDiscover) {
      return false;
    }
    const client = createLanDiscoveryClient({
      onBeacons: (next) => {
        setBeacons(next);
        onBeaconsChangeRef.current?.(next);
      },
      onError: (err) => {
        reportClientError("network", "lanDiscovery", err, "warn");
      },
    });
    const started = client.start();
    if (!started) {
      setAvailable(false);
      return false;
    }
    clientRef.current = client;
    return true;
  }, []);

  useEffect(() => {
    if (!enabled) {
      stopClient();
      return;
    }
    if (AppState.currentState !== "background") {
      startClient();
    }
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        stopClient();
      } else if (next === "active") {
        if (clientRef.current) {
          clientRef.current.probe();
        } else {
          startClient();
        }
      }
    });
    return () => {
      sub.remove();
      stopClient();
    };
  }, [enabled, startClient, stopClient]);

  const probe = useCallback(() => {
    clientRef.current?.probe();
  }, []);

  return { available, beacons, probe };
}
