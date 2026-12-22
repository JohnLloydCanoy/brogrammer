import { Directory, File, FileMode, Paths } from "expo-file-system";
import * as Network from "expo-network";
import {
  getLocalModelByFilename,
  getLocalModelById,
  type LocalModelId,
  type LocalModelSpec,
} from "../../constants/localModels";

export const LOCAL_MODELS_DIR_NAME = "local-llm";
export const MIN_FREE_DISK_HEADROOM_BYTES = 200 * 1024 * 1024;
export const GGUF_MAGIC_BYTES = [0x47, 0x47, 0x55, 0x46] as const;

export interface LocalModelFileEntry {
  name: string;
  uri: string;
  size: number;
}

export interface LocalModelDownloadProgress {
  bytesWritten: number;
  totalBytes: number;
  percent: number;
}

export interface LocalModelDownloadHandle {
  promise: Promise<void>;
  cancel: () => void;
}

export interface LocalModelFsAdapter {
  ensureModelsDir(): string;
  listModelFiles(): LocalModelFileEntry[];
  getAvailableDiskSpace(): number;
  getFileSize(filename: string): number | null;
  getFileUri(filename: string): string;
  readHeaderBytes(filename: string, length: number): Promise<Uint8Array>;
  computeSha256(filename: string): Promise<string>;
  startDownload(
    url: string,
    tempFilename: string,
    onProgress: (progress: LocalModelDownloadProgress) => void,
  ): LocalModelDownloadHandle;
  moveFile(fromFilename: string, toFilename: string): Promise<void>;
  deleteFileIfExists(filename: string): void;
}

export interface LocalModelNetworkState {
  isConnected: boolean;
  isCellular: boolean;
  networkType: string;
}

export interface LocalModelNetworkAdapter {
  getNetworkState(): Promise<LocalModelNetworkState>;
}

export interface InstalledLocalModel {
  model: LocalModelSpec;
  uri: string;
  sizeBytes: number;
}

export type VerifyModelResult =
  | { ok: true }
  | { ok: false; error: string };

export interface DownloadSwapOptions {
  allowCellular?: boolean;
  onProgress?: (progress: LocalModelDownloadProgress) => void;
  onPhaseChange?: (phase: "downloading" | "verifying") => void;
  onStopVoiceLoop?: () => Promise<void> | void;
  onUnloadModel?: () => Promise<void> | void;
  fs?: LocalModelFsAdapter;
  network?: LocalModelNetworkAdapter;
}

export type DownloadSwapFailureReason =
  | "cellular_confirmation_required"
  | "offline"
  | "insufficient_space"
  | "cancelled"
  | "verification_failed"
  | "download_failed";

export type DownloadSwapResult =
  | { ok: true; installed: InstalledLocalModel }
  | { ok: false; reason: DownloadSwapFailureReason; error: string };

/** Return true when the leading 4 bytes match the `GGUF` magic header. */
export function isGgufMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < GGUF_MAGIC_BYTES.length) {
    return false;
  }
  return GGUF_MAGIC_BYTES.every((expected, idx) => bytes[idx] === expected);
}

function getModelsDirectory(): Directory {
  // Always use Paths.document so Android never evicts downloaded weights on low storage.
  return new Directory(Paths.document, LOCAL_MODELS_DIR_NAME);
}

function computeProgressPercent(bytesWritten: number, totalBytes: number): number {
  if (totalBytes <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((bytesWritten / totalBytes) * 100)));
}

function isAbortLikeError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  return err.name === "AbortError" || msg.includes("cancel") || msg.includes("abort");
}

/** Create the production Expo SDK 58 filesystem adapter for local GGUF models. */
export function createExpoLocalModelFsAdapter(): LocalModelFsAdapter {
  return {
    ensureModelsDir(): string {
      const dir = getModelsDirectory();
      dir.create({ idempotent: true, intermediates: true });
      return dir.uri;
    },
    listModelFiles(): LocalModelFileEntry[] {
      const dir = getModelsDirectory();
      if (!dir.exists) {
        return [];
      }
      const entries = dir.list();
      const files: LocalModelFileEntry[] = [];
      for (const entry of entries) {
        if (entry instanceof File) {
          files.push({
            name: entry.name,
            uri: entry.uri,
            size: entry.size,
          });
        }
      }
      return files;
    },
    getAvailableDiskSpace(): number {
      return Paths.availableDiskSpace;
    },
    getFileSize(filename: string): number | null {
      const file = new File(getModelsDirectory(), filename);
      return file.exists ? file.size : null;
    },
    getFileUri(filename: string): string {
      return new File(getModelsDirectory(), filename).uri;
    },
    async readHeaderBytes(filename: string, length: number): Promise<Uint8Array> {
      const file = new File(getModelsDirectory(), filename);
      const handle = file.open(FileMode.ReadOnly);
      try {
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    },
    async computeSha256(filename: string): Promise<string> {
      const file = new File(getModelsDirectory(), filename);
      const digest = await file.digest("SHA-256");
      return digest.trim().toLowerCase();
    },
    startDownload(
      url: string,
      tempFilename: string,
      onProgress: (progress: LocalModelDownloadProgress) => void,
    ): LocalModelDownloadHandle {
      const target = new File(getModelsDirectory(), tempFilename);
      const task = File.createDownloadTask(url, target, {
        onProgress: ({ bytesWritten, totalBytes }) => {
          onProgress({
            bytesWritten,
            totalBytes,
            percent: computeProgressPercent(bytesWritten, totalBytes),
          });
        },
      });
      const promise = task
        .downloadAsync()
        .then((downloaded) => {
          if (!downloaded) {
            throw new Error("Download cancelled.");
          }
        })
        .finally(() => {
          task.release();
        });
      return {
        promise,
        cancel: () => {
          task.cancel();
        },
      };
    },
    async moveFile(fromFilename: string, toFilename: string): Promise<void> {
      const dir = getModelsDirectory();
      const src = new File(dir, fromFilename);
      const dest = new File(dir, toFilename);
      if (dest.exists) {
        dest.delete();
      }
      await src.move(dest);
    },
    deleteFileIfExists(filename: string): void {
      const file = new File(getModelsDirectory(), filename);
      if (file.exists) {
        file.delete();
      }
    },
  };
}

/** Create the production Expo Network adapter for cellular/offline download checks. */
export function createExpoNetworkAdapter(): LocalModelNetworkAdapter {
  return {
    async getNetworkState(): Promise<LocalModelNetworkState> {
      const state = await Network.getNetworkStateAsync();
      const networkType = state.type ?? Network.NetworkStateType.UNKNOWN;
      return {
        isConnected: Boolean(state.isConnected),
        isCellular: networkType === Network.NetworkStateType.CELLULAR,
        networkType: String(networkType),
      };
    },
  };
}

/** Inspect installed model files, clean stale `.tmp` files, and return the valid curated model. */
export function inspectInstalledLocalModel(
  fs: LocalModelFsAdapter = createExpoLocalModelFsAdapter(),
): InstalledLocalModel | null {
  const entries = fs.listModelFiles();
  let installed: InstalledLocalModel | null = null;

  for (const entry of entries) {
    if (entry.name.endsWith(".tmp")) {
      fs.deleteFileIfExists(entry.name);
      continue;
    }
    const spec = getLocalModelByFilename(entry.name);
    if (spec && entry.size === spec.sizeBytes && installed === null) {
      installed = {
        model: spec,
        uri: entry.uri,
        sizeBytes: entry.size,
      };
    }
  }

  return installed;
}

/** Check whether sufficient internal storage is available for a safe temp-file swap. */
export function checkFreeDiskSpace(
  model: LocalModelSpec,
  fs: LocalModelFsAdapter = createExpoLocalModelFsAdapter(),
):
  | { ok: true; availableBytes: number; requiredBytes: number }
  | { ok: false; availableBytes: number; requiredBytes: number; error: string } {
  const requiredBytes = model.sizeBytes + MIN_FREE_DISK_HEADROOM_BYTES;
  const availableBytes = fs.getAvailableDiskSpace();
  if (availableBytes < requiredBytes) {
    const needMb = Math.ceil(requiredBytes / (1024 * 1024));
    const availMb = Math.floor(availableBytes / (1024 * 1024));
    return {
      ok: false,
      availableBytes,
      requiredBytes,
      error: `Insufficient storage for ${model.name}. Need ${needMb} MB free, only ${availMb} MB available.`,
    };
  }
  return { ok: true, availableBytes, requiredBytes };
}

/** Query current network connectivity and cellular status. */
export async function checkDownloadNetwork(
  network: LocalModelNetworkAdapter = createExpoNetworkAdapter(),
): Promise<LocalModelNetworkState> {
  return network.getNetworkState();
}

/** Verify a downloaded GGUF file without loading it into JS RAM. */
export async function verifyLocalModelFile(
  filename: string,
  model: LocalModelSpec,
  fs: LocalModelFsAdapter = createExpoLocalModelFsAdapter(),
): Promise<VerifyModelResult> {
  const actualSize = fs.getFileSize(filename);
  if (actualSize === null) {
    return { ok: false, error: `Downloaded file ${filename} is missing.` };
  }
  if (actualSize !== model.sizeBytes) {
    return {
      ok: false,
      error: `Model size mismatch for ${model.name}: expected ${model.sizeBytes} bytes, got ${actualSize}.`,
    };
  }

  const header = await fs.readHeaderBytes(filename, GGUF_MAGIC_BYTES.length);
  if (!isGgufMagicHeader(header)) {
    return {
      ok: false,
      error: `Invalid GGUF header in downloaded ${model.name} file.`,
    };
  }

  const sha256 = (await fs.computeSha256(filename)).trim().toLowerCase();
  if (sha256 !== model.sha256.toLowerCase()) {
    return {
      ok: false,
      error: `Checksum mismatch for ${model.name}.`,
    };
  }

  return { ok: true };
}

/**
 * Download and verify a curated GGUF model to a temp file before unloading or
 * deleting any existing model, preserving the previous model on cancel/error.
 */
export function downloadAndSwapLocalModel(
  model: LocalModelSpec,
  options: DownloadSwapOptions = {},
): { promise: Promise<DownloadSwapResult>; cancel: () => void } {
  const fs = options.fs ?? createExpoLocalModelFsAdapter();
  const network = options.network ?? createExpoNetworkAdapter();
  const tempFilename = `${model.filename}.tmp`;

  let cancelled = false;
  let activeHandle: LocalModelDownloadHandle | null = null;

  const cancel = () => {
    cancelled = true;
    activeHandle?.cancel();
  };

  const promise = (async (): Promise<DownloadSwapResult> => {
    try {
      fs.ensureModelsDir();

      const space = checkFreeDiskSpace(model, fs);
      if (!space.ok) {
        return { ok: false, reason: "insufficient_space", error: space.error };
      }

      const net = await checkDownloadNetwork(network);
      if (!net.isConnected) {
        return {
          ok: false,
          reason: "offline",
          error: "No internet connection. Connect to Wi-Fi to download a local model.",
        };
      }
      if (net.isCellular && !options.allowCellular) {
        return {
          ok: false,
          reason: "cellular_confirmation_required",
          error: `Downloading ${model.name} (${model.sizeLabel}) over cellular data requires confirmation.`,
        };
      }

      await options.onStopVoiceLoop?.();
      if (cancelled) {
        return { ok: false, reason: "cancelled", error: "Download cancelled." };
      }

      fs.deleteFileIfExists(tempFilename);
      options.onPhaseChange?.("downloading");

      activeHandle = fs.startDownload(model.downloadUrl, tempFilename, (progress) => {
        options.onProgress?.(progress);
      });
      await activeHandle.promise;
      activeHandle = null;

      if (cancelled) {
        fs.deleteFileIfExists(tempFilename);
        return { ok: false, reason: "cancelled", error: "Download cancelled." };
      }

      options.onPhaseChange?.("verifying");
      const verified = await verifyLocalModelFile(tempFilename, model, fs);
      if (cancelled) {
        fs.deleteFileIfExists(tempFilename);
        return { ok: false, reason: "cancelled", error: "Download cancelled." };
      }
      if (!verified.ok) {
        fs.deleteFileIfExists(tempFilename);
        return { ok: false, reason: "verification_failed", error: verified.error };
      }

      await options.onUnloadModel?.();
      await fs.moveFile(tempFilename, model.filename);

      for (const entry of fs.listModelFiles()) {
        if (entry.name !== model.filename) {
          fs.deleteFileIfExists(entry.name);
        }
      }

      return {
        ok: true,
        installed: {
          model,
          uri: fs.getFileUri(model.filename),
          sizeBytes: model.sizeBytes,
        },
      };
    } catch (err) {
      activeHandle = null;
      fs.deleteFileIfExists(tempFilename);
      if (cancelled || isAbortLikeError(err)) {
        return { ok: false, reason: "cancelled", error: "Download cancelled." };
      }
      const message = err instanceof Error ? err.message : "Model download failed.";
      return { ok: false, reason: "download_failed", error: message };
    }
  })();

  return { promise, cancel };
}

/** Unload any active runtime and delete the installed GGUF model (and temp file) from disk. */
export async function deleteInstalledLocalModel(
  modelId: LocalModelId,
  options: {
    onUnloadModel?: () => Promise<void> | void;
    fs?: LocalModelFsAdapter;
  } = {},
): Promise<void> {
  const fs = options.fs ?? createExpoLocalModelFsAdapter();
  const model = getLocalModelById(modelId);
  await options.onUnloadModel?.();
  fs.deleteFileIfExists(model.filename);
  fs.deleteFileIfExists(`${model.filename}.tmp`);
}
