jest.mock("expo-file-system", () => ({
  Directory: jest.fn(),
  File: jest.fn(),
  FileMode: { ReadOnly: "r" },
  Paths: { document: "file:///documents", availableDiskSpace: 0 },
}));
jest.mock("expo-network", () => ({
  getNetworkStateAsync: jest.fn(),
  NetworkStateType: { CELLULAR: "CELLULAR", WIFI: "WIFI", NONE: "NONE", UNKNOWN: "UNKNOWN" },
}));

import { getLocalModelById, type LocalModelSpec } from "../constants/localModels";
import {
  GGUF_MAGIC_BYTES,
  MIN_FREE_DISK_HEADROOM_BYTES,
  checkFreeDiskSpace,
  deleteInstalledLocalModel,
  downloadAndSwapLocalModel,
  inspectInstalledLocalModel,
  isGgufMagicHeader,
  verifyLocalModelFile,
  type LocalModelDownloadProgress,
  type LocalModelFsAdapter,
  type LocalModelNetworkAdapter,
} from "../services/speech/localModelStorage";

interface MemoryFile {
  size: number;
  header: Uint8Array;
  sha256: string;
}

function createMemoryFs(options: {
  availableDiskBytes?: number;
  initialFiles?: Record<string, MemoryFile>;
  downloadBehavior?: (
    tempFilename: string,
    onProgress: (p: LocalModelDownloadProgress) => void,
    files: Map<string, MemoryFile>,
  ) => { promise: Promise<void>; cancel: () => void };
} = {}) {
  const files = new Map<string, MemoryFile>(
    Object.entries(options.initialFiles ?? {}),
  );
  let availableDiskBytes = options.availableDiskBytes ?? 10 * 1024 * 1024 * 1024;
  const deleted: string[] = [];

  const fs: LocalModelFsAdapter = {
    ensureModelsDir: () => "file:///documents/local-llm",
    listModelFiles: () =>
      Array.from(files.entries()).map(([name, file]) => ({
        name,
        uri: `file:///documents/local-llm/${name}`,
        size: file.size,
      })),
    getAvailableDiskSpace: () => availableDiskBytes,
    getFileSize: (filename) => files.get(filename)?.size ?? null,
    getFileUri: (filename) => `file:///documents/local-llm/${filename}`,
    readHeaderBytes: async (filename, length) => {
      const file = files.get(filename);
      if (!file) {
        throw new Error(`Missing file: ${filename}`);
      }
      return file.header.slice(0, length);
    },
    computeSha256: async (filename) => {
      const file = files.get(filename);
      if (!file) {
        throw new Error(`Missing file: ${filename}`);
      }
      return file.sha256;
    },
    startDownload: (_url, tempFilename, onProgress) => {
      if (options.downloadBehavior) {
        return options.downloadBehavior(tempFilename, onProgress, files);
      }
      return {
        promise: Promise.resolve(),
        cancel: () => undefined,
      };
    },
    moveFile: async (fromFilename, toFilename) => {
      const file = files.get(fromFilename);
      if (!file) {
        throw new Error(`Cannot move missing file: ${fromFilename}`);
      }
      files.delete(fromFilename);
      files.set(toFilename, file);
    },
    deleteFileIfExists: (filename) => {
      if (files.delete(filename)) {
        deleted.push(filename);
      }
    },
  };

  return {
    fs,
    files,
    deleted,
    setAvailableDiskBytes: (bytes: number) => {
      availableDiskBytes = bytes;
    },
  };
}

function validMemoryFileFor(model: LocalModelSpec): MemoryFile {
  return {
    size: model.sizeBytes,
    header: new Uint8Array(GGUF_MAGIC_BYTES),
    sha256: model.sha256,
  };
}

const wifiNetwork: LocalModelNetworkAdapter = {
  getNetworkState: async () => ({
    isConnected: true,
    isCellular: false,
    networkType: "WIFI",
  }),
};

const cellularNetwork: LocalModelNetworkAdapter = {
  getNetworkState: async () => ({
    isConnected: true,
    isCellular: true,
    networkType: "CELLULAR",
  }),
};

const offlineNetwork: LocalModelNetworkAdapter = {
  getNetworkState: async () => ({
    isConnected: false,
    isCellular: false,
    networkType: "NONE",
  }),
};

describe("localModelStorage", () => {
  const defaultModel = getLocalModelById("lfm2.5-1.2b");
  const qwenModel = getLocalModelById("qwen2.5-1.5b");

  it("checks GGUF magic headers and inspects installed models while cleaning stale .tmp files", () => {
    expect(isGgufMagicHeader(new Uint8Array([0x47, 0x47, 0x55, 0x46]))).toBe(true);
    expect(isGgufMagicHeader(new Uint8Array([0x3c, 0x68, 0x74, 0x6d]))).toBe(false);

    const { fs, files } = createMemoryFs({
      initialFiles: {
        "stale.gguf.tmp": validMemoryFileFor(defaultModel),
        [defaultModel.filename]: validMemoryFileFor(defaultModel),
      },
    });

    const installed = inspectInstalledLocalModel(fs);
    expect(installed?.model.id).toBe(defaultModel.id);
    expect(files.has("stale.gguf.tmp")).toBe(false);
  });

  it("blocks downloads when disk space is insufficient, offline, or on unconfirmed cellular", async () => {
    const { fs } = createMemoryFs({
      availableDiskBytes: defaultModel.sizeBytes + MIN_FREE_DISK_HEADROOM_BYTES - 1,
    });
    expect(checkFreeDiskSpace(defaultModel, fs).ok).toBe(false);

    const lowSpace = await downloadAndSwapLocalModel(defaultModel, {
      fs,
      network: wifiNetwork,
    }).promise;
    expect(lowSpace).toMatchObject({ ok: false, reason: "insufficient_space" });

    const { fs: okFs } = createMemoryFs();
    const offline = await downloadAndSwapLocalModel(defaultModel, {
      fs: okFs,
      network: offlineNetwork,
    }).promise;
    expect(offline).toMatchObject({ ok: false, reason: "offline" });

    const cellular = await downloadAndSwapLocalModel(defaultModel, {
      fs: okFs,
      network: cellularNetwork,
    }).promise;
    expect(cellular).toMatchObject({
      ok: false,
      reason: "cellular_confirmation_required",
    });
  });

  it("performs safe atomic swap: stops voice, verifies temp file, only then unloads and deletes old model", async () => {
    const events: string[] = [];
    const { fs, files } = createMemoryFs({
      initialFiles: {
        [defaultModel.filename]: validMemoryFileFor(defaultModel),
      },
      downloadBehavior: (tempFilename, onProgress, map) => ({
        promise: (async () => {
          events.push("downloading");
          onProgress({
            bytesWritten: qwenModel.sizeBytes,
            totalBytes: qwenModel.sizeBytes,
            percent: 100,
          });
          map.set(tempFilename, validMemoryFileFor(qwenModel));
        })(),
        cancel: () => undefined,
      }),
    });

    const phases: string[] = [];
    const res = await downloadAndSwapLocalModel(qwenModel, {
      allowCellular: true,
      fs,
      network: cellularNetwork,
      onPhaseChange: (phase) => {
        phases.push(phase);
      },
      onStopVoiceLoop: () => {
        events.push("stop_voice");
      },
      onUnloadModel: () => {
        events.push("unload_model");
        expect(files.has(defaultModel.filename)).toBe(true);
        expect(files.has(`${qwenModel.filename}.tmp`)).toBe(true);
      },
    }).promise;

    expect(res.ok).toBe(true);
    expect(phases).toEqual(["downloading", "verifying"]);
    expect(events).toEqual(["stop_voice", "downloading", "unload_model"]);
    expect(files.has(qwenModel.filename)).toBe(true);
    expect(files.has(defaultModel.filename)).toBe(false);
    expect(files.has(`${qwenModel.filename}.tmp`)).toBe(false);
  });

  it("rolls back cleanly and preserves previous model on verification failure or cancellation", async () => {
    let unloadCalled = false;
    const { fs: badMagicFs, files: badMagicFiles } = createMemoryFs({
      initialFiles: {
        [defaultModel.filename]: validMemoryFileFor(defaultModel),
      },
      downloadBehavior: (tempFilename, _onProgress, map) => ({
        promise: (async () => {
          map.set(tempFilename, {
            size: qwenModel.sizeBytes,
            header: new Uint8Array([0x3c, 0x21, 0x44, 0x4f]),
            sha256: qwenModel.sha256,
          });
        })(),
        cancel: () => undefined,
      }),
    });

    const badRes = await downloadAndSwapLocalModel(qwenModel, {
      fs: badMagicFs,
      network: wifiNetwork,
      onUnloadModel: () => {
        unloadCalled = true;
      },
    }).promise;

    expect(badRes).toMatchObject({ ok: false, reason: "verification_failed" });
    expect(unloadCalled).toBe(false);
    expect(badMagicFiles.has(defaultModel.filename)).toBe(true);
    expect(badMagicFiles.has(`${qwenModel.filename}.tmp`)).toBe(false);

    let rejectDownload!: (err: Error) => void;
    const { fs: cancelFs, files: cancelFiles } = createMemoryFs({
      initialFiles: {
        [defaultModel.filename]: validMemoryFileFor(defaultModel),
      },
      downloadBehavior: (tempFilename, _onProgress, map) => {
        map.set(tempFilename, validMemoryFileFor(qwenModel));
        return {
          promise: new Promise<void>((_resolve, reject) => {
            rejectDownload = reject;
          }),
          cancel: () => {
            rejectDownload(new Error("Download cancelled."));
          },
        };
      },
    });

    const task = downloadAndSwapLocalModel(qwenModel, {
      fs: cancelFs,
      network: wifiNetwork,
      onUnloadModel: () => {
        unloadCalled = true;
      },
    });
    setTimeout(() => task.cancel(), 0);
    const cancelRes = await task.promise;

    expect(cancelRes).toMatchObject({ ok: false, reason: "cancelled" });
    expect(unloadCalled).toBe(false);
    expect(cancelFiles.has(defaultModel.filename)).toBe(true);
    expect(cancelFiles.has(`${qwenModel.filename}.tmp`)).toBe(false);
  });

  it("verifies size, header, and sha256 and deletes installed models after unloading", async () => {
    const { fs, files } = createMemoryFs({
      initialFiles: {
        [defaultModel.filename]: {
          ...validMemoryFileFor(defaultModel),
          sha256: "0".repeat(64),
        },
      },
    });

    const badSha = await verifyLocalModelFile(defaultModel.filename, defaultModel, fs);
    expect(badSha.ok).toBe(false);

    let unloaded = false;
    await deleteInstalledLocalModel(defaultModel.id, {
      fs,
      onUnloadModel: () => {
        unloaded = true;
      },
    });
    expect(unloaded).toBe(true);
    expect(files.has(defaultModel.filename)).toBe(false);
  });
});
