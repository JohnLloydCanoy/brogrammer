import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, ModalSheet } from "../ui";
import { COLORS, COMMON_UI, RADII } from "../../theme";
import {
  createLanDiscoveryClient,
  isDiscoveryAvailable,
  type LanDiscoveryClient,
} from "../../services/network/discovery";
import { formatShortTlsFingerprint } from "../../services/network/tlsPinning";
import type { DiscoveredHostConnectResult } from "../../hooks/usePairingFlow";
import type { DiscoveryBeacon } from "../../types/protocol";

export interface NearbyHostsModalProps {
  visible: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onClearError: () => void;
  onSelectHost: (beacon: DiscoveryBeacon) => Promise<DiscoveredHostConnectResult>;
  onSubmitPin: (beacon: DiscoveryBeacon, pin: string) => Promise<boolean>;
  onBeaconsChange?: (beacons: readonly DiscoveryBeacon[]) => void;
}

export function NearbyHostsModal({
  visible,
  busy,
  error,
  onClose,
  onClearError,
  onSelectHost,
  onSubmitPin,
  onBeaconsChange,
}: NearbyHostsModalProps) {
  const [available, setAvailable] = useState<boolean>(() => isDiscoveryAvailable());
  const [beacons, setBeacons] = useState<DiscoveryBeacon[]>([]);
  const [pinTarget, setPinTarget] = useState<DiscoveryBeacon | null>(null);
  const [pin, setPin] = useState("");
  const clientRef = useRef<LanDiscoveryClient | null>(null);
  const onBeaconsChangeRef = useRef(onBeaconsChange);
  onBeaconsChangeRef.current = onBeaconsChange;

  useEffect(() => {
    if (!visible) {
      clientRef.current?.stop();
      clientRef.current = null;
      setPinTarget(null);
      setPin("");
      return;
    }

    const canDiscover = isDiscoveryAvailable();
    setAvailable(canDiscover);
    if (!canDiscover) {
      setBeacons([]);
      return;
    }

    const client = createLanDiscoveryClient({
      onBeacons: (next) => {
        setBeacons(next);
        onBeaconsChangeRef.current?.(next);
      },
    });
    const started = client.start();
    if (!started) {
      setAvailable(false);
      return;
    }
    clientRef.current = client;

    return () => {
      client.stop();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [visible]);

  const handleHostPress = async (beacon: DiscoveryBeacon) => {
    if (busy) {
      return;
    }
    onClearError();
    const outcome = await onSelectHost(beacon);
    if (outcome.status === "pin_required") {
      setPinTarget(beacon);
      setPin("");
    } else if (outcome.status === "pending_confirm") {
      setPinTarget(null);
      setPin("");
      onClose();
    }
  };

  const handlePinSubmit = async () => {
    if (!pinTarget || busy || pin.length !== 6) {
      return;
    }
    const ok = await onSubmitPin(pinTarget, pin);
    if (ok) {
      setPinTarget(null);
      setPin("");
      onClose();
    }
  };

  const handleBack = () => {
    if (busy) {
      return;
    }
    onClearError();
    setPinTarget(null);
    setPin("");
  };

  const handleRefresh = () => {
    onClearError();
    clientRef.current?.probe();
  };

  const title = pinTarget ? "Enter Pairing PIN" : "Nearby Hosts";

  return (
    <ModalSheet visible={visible} variant="dialog" title={title} onClose={onClose}>
      {!available ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            LAN discovery requires a rebuilt Brogrammer Dev Client and is unavailable in Expo Go
            or older builds. Rebuild the Dev Client or scan the QR code instead.
          </Text>
          <View style={COMMON_UI.actionRow}>
            <Button label="Close" variant="secondary" flex onPress={onClose} />
          </View>
        </View>
      ) : pinTarget ? (
        <View style={styles.section}>
          <View style={styles.details}>
            <Text style={styles.hostTitle}>{pinTarget.project_name}</Text>
            <Text style={styles.hostMeta}>
              {pinTarget.host_name} · {pinTarget.ip}:{pinTarget.port}
            </Text>
            {pinTarget.tls_fp ? (
              <Text style={styles.hostMeta}>
                TLS FP: {formatShortTlsFingerprint(pinTarget.tls_fp)}
              </Text>
            ) : null}
          </View>
          <Text style={COMMON_UI.helperText}>
            Enter the 6-digit PIN shown by `brogrammer start` on your laptop.
          </Text>
          <TextInput
            value={pin}
            onChangeText={(value) => setPin(value.replace(/[^0-9]/g, "").slice(0, 6))}
            placeholder="000000"
            placeholderTextColor={COLORS.textSubtle}
            keyboardType="number-pad"
            maxLength={6}
            editable={!busy}
            autoFocus
            style={[COMMON_UI.input, styles.pinInput]}
          />
          {error ? (
            <View style={COMMON_UI.errorBanner}>
              <Text style={COMMON_UI.errorText}>{error}</Text>
            </View>
          ) : null}
          <View style={COMMON_UI.actionRow}>
            <Button label="Back" variant="secondary" flex disabled={busy} onPress={handleBack} />
            <Button
              label={busy ? "Pairing..." : "Pair"}
              variant="primary"
              flex
              loading={busy}
              disabled={busy || pin.length !== 6}
              onPress={handlePinSubmit}
            />
          </View>
        </View>
      ) : (
        <View style={styles.section}>
          {beacons.length === 0 ? (
            <Text style={COMMON_UI.emptyText}>
              Scanning your Wi-Fi network for Brogrammer hosts...
            </Text>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {beacons.map((beacon) => (
                <Pressable
                  key={`${beacon.project_id}:${beacon.session_boot_id}`}
                  disabled={busy}
                  onPress={() => void handleHostPress(beacon)}
                  style={({ pressed }) => [
                    styles.hostCard,
                    pressed && styles.hostCardPressed,
                  ]}
                >
                  <Text style={styles.hostTitle}>{beacon.project_name}</Text>
                  <Text style={styles.hostMeta}>
                    {beacon.host_name} · {beacon.ip}:{beacon.port}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {error ? (
            <View style={COMMON_UI.errorBanner}>
              <Text style={COMMON_UI.errorText}>{error}</Text>
            </View>
          ) : null}
          <View style={COMMON_UI.actionRow}>
            <Button
              label="Refresh"
              variant="secondary"
              flex
              disabled={busy}
              onPress={handleRefresh}
            />
            <Button label="Close" variant="ghost" flex disabled={busy} onPress={onClose} />
          </View>
        </View>
      )}
    </ModalSheet>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  notice: {
    gap: 12,
  },
  noticeText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  list: {
    maxHeight: 240,
  },
  listContent: {
    gap: 8,
  },
  hostCard: {
    backgroundColor: COLORS.bg,
    borderRadius: RADII.sm,
    padding: 12,
    gap: 4,
  },
  hostCardPressed: {
    opacity: 0.78,
  },
  hostTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  hostMeta: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  details: {
    backgroundColor: COLORS.bg,
    borderRadius: RADII.sm,
    padding: 12,
    gap: 4,
  },
  pinInput: {
    textAlign: "center",
    letterSpacing: 6,
    fontSize: 20,
    fontWeight: "700",
  },
});
