import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { pairWithHost, parsePairingQR } from "../services/api";
import type { PairVerifyResponse, PairingQR } from "../types/protocol";

interface QrScannerScreenProps {
  onPaired: (qr: PairingQR, verified: PairVerifyResponse) => void;
  initialError?: string | null;
}

export function QrScannerScreen({ onPaired, initialError = null }: QrScannerScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [ip, setIp] = useState("");
  const [port, setPort] = useState("8765");
  const [key, setKey] = useState("");

  async function attemptPair(qr: PairingQR) {
    setBusy(true);
    setError(null);
    try {
      const verified = await pairWithHost(qr);
      onPaired(qr, verified);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setBusy(false);
    }
  }

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (busy) {
      return;
    }
    try {
      const qr = parsePairingQR(result.data);
      void attemptPair(qr);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid QR code.");
    }
  }

  function handleManualSubmit() {
    if (busy) {
      return;
    }
    try {
      const qr = parsePairingQR(JSON.stringify({ ip, port: Number(port), key }));
      void attemptPair(qr);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid host details.");
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Pair with Laptop</Text>
      <Text style={styles.subtitle}>
        Run `brogrammer start` on your laptop and scan the terminal QR code on the same Wi-Fi.
      </Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {manualMode ? (
        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder="Host IP (e.g. 192.168.1.53)"
            placeholderTextColor="#64748B"
            autoCapitalize="none"
            value={ip}
            onChangeText={setIp}
          />
          <TextInput
            style={styles.input}
            placeholder="Port (8765)"
            placeholderTextColor="#64748B"
            keyboardType="number-pad"
            value={port}
            onChangeText={setPort}
          />
          <TextInput
            style={styles.input}
            placeholder="64-char API key"
            placeholderTextColor="#64748B"
            autoCapitalize="none"
            secureTextEntry
            value={key}
            onChangeText={setKey}
          />
          <Pressable style={styles.primaryBtn} onPress={handleManualSubmit} disabled={busy}>
            <Text style={styles.primaryBtnText}>{busy ? "Pairing..." : "Connect"}</Text>
          </Pressable>
        </View>
      ) : !permission?.granted ? (
        <View style={styles.permissionBox}>
          <Text style={styles.permissionText}>
            Camera access is required to scan the Brogrammer pairing QR code.
          </Text>
          <Pressable style={styles.primaryBtn} onPress={() => void requestPermission()}>
            <Text style={styles.primaryBtnText}>Grant Camera Access</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.cameraWrapper}>
          <CameraView
            style={styles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={busy ? undefined : handleBarcodeScanned}
          />
          {busy ? (
            <View style={styles.busyOverlay}>
              <ActivityIndicator size="large" color="#38BDF8" />
              <Text style={styles.busyText}>Verifying host over LAN...</Text>
            </View>
          ) : null}
        </View>
      )}

      <Pressable style={styles.secondaryBtn} onPress={() => setManualMode((v) => !v)}>
        <Text style={styles.secondaryBtnText}>
          {manualMode ? "Use QR Scanner" : "Enter Host Manually"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0B0F17",
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 24,
  },
  title: {
    color: "#F8FAFC",
    fontSize: 24,
    fontWeight: "700",
    marginBottom: 6,
  },
  subtitle: {
    color: "#94A3B8",
    fontSize: 14,
    marginBottom: 16,
  },
  errorBox: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    color: "#FDA4AF",
    fontSize: 13,
  },
  cameraWrapper: {
    flex: 1,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#111827",
    marginBottom: 16,
  },
  camera: {
    flex: 1,
  },
  busyOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(11, 15, 23, 0.78)",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  busyText: {
    color: "#E2E8F0",
    fontSize: 14,
  },
  permissionBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  permissionText: {
    color: "#CBD5E1",
    fontSize: 14,
    textAlign: "center",
  },
  form: {
    flex: 1,
    gap: 12,
    paddingTop: 12,
  },
  input: {
    backgroundColor: "#1E293B",
    color: "#F8FAFC",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: "#0284C7",
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  primaryBtnText: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "600",
  },
  secondaryBtn: {
    paddingVertical: 12,
    alignItems: "center",
  },
  secondaryBtnText: {
    color: "#38BDF8",
    fontSize: 14,
    fontWeight: "500",
  },
});
