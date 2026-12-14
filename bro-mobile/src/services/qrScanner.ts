import { COLORS } from "../theme";
import { PairingError, parsePairingQR } from "./api";
import type { PairingQR } from "../types/protocol";

export const ALIGNMENT_HOLD_MS = 750;
export const SCAN_FRAME_RATIO = 0.68;
export const SCAN_FRAME_MIN_DP = 160;
export const SCAN_FRAME_MAX_DP = 280;
export const SCAN_FRAME_MARGIN_DP = 16;
export const ALIGN_EDGE_TOLERANCE_RATIO = 0.15;
export const ALIGN_MIN_QR_RATIO = 0.15;

export const SCAN_BORDER_COLORS = {
  idle: COLORS.qrIdleBorder,
  misaligned: COLORS.qrIdleBorder,
  invalid_qr: COLORS.warning,
  aligned: COLORS.qrAligned,
} as const;

export const SCAN_ALIGNED_TINT = COLORS.qrAlignedTint;

export interface CameraViewportSize {
  width: number;
  height: number;
}

export interface ScanFrameRect {
  x: number;
  y: number;
  size: number;
}

export interface BarcodeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BarcodeDetectionInput {
  data: string;
  bounds?: {
    origin?: { x: number; y: number };
    size?: { width: number; height: number };
  };
  cornerPoints?: ReadonlyArray<{ x: number; y: number }>;
}

export type QrScanAlignmentStatus = "idle" | "misaligned" | "invalid_qr" | "aligned";

export interface QrScanAlignment {
  status: QrScanAlignmentStatus;
  qr: PairingQR | null;
  message: string;
}

export interface ScanFrameVisualState {
  borderColor: string;
  fillTint: string;
  canScan: boolean;
}

export const IDLE_QR_ALIGNMENT: QrScanAlignment = {
  status: "idle",
  qr: null,
  message: "Align QR code inside the square",
};

/** Compute a centered square viewfinder inside the camera preview dimensions. */
export function computeScanFrameRect(viewport: CameraViewportSize): ScanFrameRect | null {
  if (
    !Number.isFinite(viewport.width) ||
    !Number.isFinite(viewport.height) ||
    viewport.width <= 0 ||
    viewport.height <= 0
  ) {
    return null;
  }

  const shortSide = Math.min(viewport.width, viewport.height);
  const maxFit = Math.max(0, Math.floor(shortSide - SCAN_FRAME_MARGIN_DP * 2));
  if (maxFit <= 0) {
    return null;
  }

  const preferred = Math.min(
    SCAN_FRAME_MAX_DP,
    Math.max(SCAN_FRAME_MIN_DP, Math.floor(shortSide * SCAN_FRAME_RATIO)),
  );
  const size = Math.min(maxFit, preferred);
  return {
    x: Math.round((viewport.width - size) / 2),
    y: Math.round((viewport.height - size) / 2),
    size,
  };
}

/** Extract a positive-area bounding box from bounds or cornerPoints fallback. */
export function extractBarcodeRect(
  detection: Pick<BarcodeDetectionInput, "bounds" | "cornerPoints">,
): BarcodeRect | null {
  const origin = detection.bounds?.origin;
  const size = detection.bounds?.size;
  if (
    origin &&
    size &&
    Number.isFinite(origin.x) &&
    Number.isFinite(origin.y) &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0
  ) {
    return { x: origin.x, y: origin.y, width: size.width, height: size.height };
  }

  const points = (detection.cornerPoints ?? []).filter(
    (pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y),
  );
  if (points.length < 2) {
    return null;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { x: minX, y: minY, width, height };
}

/** Return true when the detected QR sits inside the square with readable size. */
export function isBarcodeAlignedInFrame(barcode: BarcodeRect, frame: ScanFrameRect): boolean {
  const centerX = barcode.x + barcode.width / 2;
  const centerY = barcode.y + barcode.height / 2;
  const centerInside =
    centerX >= frame.x &&
    centerX <= frame.x + frame.size &&
    centerY >= frame.y &&
    centerY <= frame.y + frame.size;
  if (!centerInside) {
    return false;
  }

  if (Math.max(barcode.width, barcode.height) < frame.size * ALIGN_MIN_QR_RATIO) {
    return false;
  }

  const pad = frame.size * ALIGN_EDGE_TOLERANCE_RATIO;
  return (
    barcode.x >= frame.x - pad &&
    barcode.y >= frame.y - pad &&
    barcode.x + barcode.width <= frame.x + frame.size + pad &&
    barcode.y + barcode.height <= frame.y + frame.size + pad
  );
}

/** Classify a camera barcode frame into alignment state without auto-pairing. */
export function evaluateQrScanDetection(
  detection: BarcodeDetectionInput,
  frame: ScanFrameRect | null,
): QrScanAlignment {
  if (!frame) {
    return {
      status: "misaligned",
      qr: null,
      message: "Hold steady and align QR inside the square",
    };
  }

  const rect = extractBarcodeRect(detection);
  if (!rect) {
    return {
      status: "misaligned",
      qr: null,
      message: "Hold steady and align QR inside the square",
    };
  }

  if (!isBarcodeAlignedInFrame(rect, frame)) {
    return {
      status: "misaligned",
      qr: null,
      message: "Center QR code inside the square",
    };
  }

  try {
    const qr = parsePairingQR(detection.data);
    return {
      status: "aligned",
      qr,
      message: "QR aligned — tap Scan",
    };
  } catch (err) {
    if (!(err instanceof PairingError)) {
      throw err;
    }
    return {
      status: "invalid_qr",
      qr: null,
      message: "Not a Brogrammer QR code",
    };
  }
}

/** Map current alignment and busy state to square border color and Scan readiness. */
export function getScanFrameVisualState(
  alignment: QrScanAlignment,
  options: { busy: boolean; confirming: boolean },
): ScanFrameVisualState {
  const canScan =
    alignment.status === "aligned" &&
    alignment.qr !== null &&
    !options.busy &&
    !options.confirming;

  return {
    borderColor: SCAN_BORDER_COLORS[alignment.status],
    fillTint: alignment.status === "aligned" ? SCAN_ALIGNED_TINT : "transparent",
    canScan,
  };
}
