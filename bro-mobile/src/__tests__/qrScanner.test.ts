jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import {
  IDLE_QR_ALIGNMENT,
  SCAN_ALIGNED_TINT,
  SCAN_BORDER_COLORS,
  computeScanFrameRect,
  evaluateQrScanDetection,
  extractBarcodeRect,
  getScanFrameVisualState,
  isBarcodeAlignedInFrame,
} from "../services/qrScanner";
import type { PairingQR } from "../types/protocol";

const VALID_QR: PairingQR = {
  ip: "192.168.1.53",
  port: 8765,
  key: "a".repeat(64),
};
const VALID_QR_JSON = JSON.stringify(VALID_QR);

describe("computeScanFrameRect", () => {
  it("computes a centered square for a standard portrait viewport", () => {
    const frame = computeScanFrameRect({ width: 360, height: 500 });
    expect(frame).toEqual({ x: 58, y: 128, size: 244 });
  });

  it("caps frame size on landscape/short viewports while keeping margin", () => {
    const frame = computeScanFrameRect({ width: 600, height: 240 });
    expect(frame).toEqual({ x: 219, y: 39, size: 163 });
  });

  it("shrinks below minimum when viewport is very small", () => {
    const frame = computeScanFrameRect({ width: 150, height: 150 });
    expect(frame).toEqual({ x: 16, y: 16, size: 118 });
  });

  it("returns null for zero, negative, or non-finite viewports", () => {
    expect(computeScanFrameRect({ width: 0, height: 400 })).toBeNull();
    expect(computeScanFrameRect({ width: 320, height: -10 })).toBeNull();
    expect(computeScanFrameRect({ width: Number.NaN, height: 400 })).toBeNull();
  });
});

describe("extractBarcodeRect", () => {
  it("uses bounds when origin and positive size are present", () => {
    expect(
      extractBarcodeRect({
        bounds: { origin: { x: 100, y: 140 }, size: { width: 120, height: 120 } },
      }),
    ).toEqual({ x: 100, y: 140, width: 120, height: 120 });
  });

  it("falls back to cornerPoints when bounds is empty", () => {
    expect(
      extractBarcodeRect({
        bounds: { origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } },
        cornerPoints: [
          { x: 80, y: 120 },
          { x: 220, y: 120 },
          { x: 220, y: 260 },
          { x: 80, y: 260 },
        ],
      }),
    ).toEqual({ x: 80, y: 120, width: 140, height: 140 });
  });

  it("returns null when bounds and cornerPoints are missing or degenerate", () => {
    expect(extractBarcodeRect({})).toBeNull();
    expect(extractBarcodeRect({ cornerPoints: [{ x: 10, y: 10 }] })).toBeNull();
    expect(
      extractBarcodeRect({
        cornerPoints: [
          { x: 10, y: 10 },
          { x: 10, y: 50 },
        ],
      }),
    ).toBeNull();
  });
});

describe("isBarcodeAlignedInFrame", () => {
  const frame = { x: 60, y: 120, size: 240 };

  it("accepts a centered QR code well inside the square", () => {
    expect(isBarcodeAlignedInFrame({ x: 100, y: 160, width: 160, height: 160 }, frame)).toBe(true);
  });

  it("accepts slight edge overshoot within 15% tolerance when centered", () => {
    // 15% of 240 = 36dp slack per side.
    expect(isBarcodeAlignedInFrame({ x: 40, y: 100, width: 280, height: 280 }, frame)).toBe(true);
  });

  it("rejects QR codes centered outside the square", () => {
    expect(isBarcodeAlignedInFrame({ x: 10, y: 10, width: 60, height: 60 }, frame)).toBe(false);
  });

  it("rejects tiny distant QR codes even if centered", () => {
    expect(isBarcodeAlignedInFrame({ x: 170, y: 230, width: 20, height: 20 }, frame)).toBe(false);
  });

  it("rejects oversized QR codes exceeding the 15% tolerance", () => {
    expect(isBarcodeAlignedInFrame({ x: 10, y: 70, width: 340, height: 340 }, frame)).toBe(false);
  });
});

describe("evaluateQrScanDetection", () => {
  const frame = { x: 60, y: 120, size: 240 };

  it("marks valid Brogrammer QR aligned when inside the square", () => {
    const result = evaluateQrScanDetection(
      {
        data: VALID_QR_JSON,
        bounds: { origin: { x: 100, y: 160 }, size: { width: 160, height: 160 } },
      },
      frame,
    );
    expect(result).toEqual({
      status: "aligned",
      qr: VALID_QR,
      message: "QR aligned — tap Scan",
    });
  });

  it("marks valid Brogrammer QR misaligned when outside the square", () => {
    const result = evaluateQrScanDetection(
      {
        data: VALID_QR_JSON,
        bounds: { origin: { x: 5, y: 5 }, size: { width: 60, height: 60 } },
      },
      frame,
    );
    expect(result).toEqual({
      status: "misaligned",
      qr: null,
      message: "Center QR code inside the square",
    });
  });

  it("marks non-Brogrammer QR inside square as invalid_qr", () => {
    const result = evaluateQrScanDetection(
      {
        data: "https://example.com",
        bounds: { origin: { x: 100, y: 160 }, size: { width: 160, height: 160 } },
      },
      frame,
    );
    expect(result).toEqual({
      status: "invalid_qr",
      qr: null,
      message: "Not a Brogrammer QR code",
    });
  });

  it("returns misaligned when frame or barcode coordinates are unavailable", () => {
    expect(evaluateQrScanDetection({ data: VALID_QR_JSON }, null).status).toBe("misaligned");
    expect(evaluateQrScanDetection({ data: VALID_QR_JSON }, frame).status).toBe("misaligned");
  });
});

describe("getScanFrameVisualState", () => {
  it("turns border green and enables Scan only when aligned and not busy/confirming", () => {
    const aligned = {
      status: "aligned" as const,
      qr: VALID_QR,
      message: "QR aligned — tap Scan",
    };
    expect(getScanFrameVisualState(aligned, { busy: false, confirming: false })).toEqual({
      borderColor: SCAN_BORDER_COLORS.aligned,
      fillTint: SCAN_ALIGNED_TINT,
      canScan: true,
    });
    expect(getScanFrameVisualState(aligned, { busy: true, confirming: false }).canScan).toBe(false);
    expect(getScanFrameVisualState(aligned, { busy: false, confirming: true }).canScan).toBe(false);
  });

  it("keeps Scan disabled for idle, misaligned, and invalid_qr states", () => {
    expect(getScanFrameVisualState(IDLE_QR_ALIGNMENT, { busy: false, confirming: false })).toEqual({
      borderColor: SCAN_BORDER_COLORS.idle,
      fillTint: "transparent",
      canScan: false,
    });
    expect(
      getScanFrameVisualState(
        { status: "invalid_qr", qr: null, message: "Not a Brogrammer QR code" },
        { busy: false, confirming: false },
      ),
    ).toEqual({
      borderColor: SCAN_BORDER_COLORS.invalid_qr,
      fillTint: "transparent",
      canScan: false,
    });
  });
});
