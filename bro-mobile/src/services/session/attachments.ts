export type AttachmentKind = "image" | "file";

export interface PendingAttachment {
  id: string;
  kind: AttachmentKind;
  uri: string;
  name: string;
  mimeType: string;
  sizeBytes: number | null;
}

export type IncomingAttachment = Omit<PendingAttachment, "id">;

export interface AttachmentPickerResult {
  canceled: boolean;
  items: IncomingAttachment[];
  error: string | null;
}

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_PROMPT = 5;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
  "application/json",
  "application/xml",
  "application/javascript",
  "application/x-javascript",
  "application/typescript",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/csv",
  "application/rtf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

const BLOCKED_EXTENSIONS = new Set([
  ".exe",
  ".dll",
  ".bat",
  ".cmd",
  ".com",
  ".msi",
  ".scr",
  ".ps1",
  ".vbs",
  ".apk",
  ".ipa",
  ".dmg",
  ".pkg",
  ".so",
  ".dylib",
  ".zip",
  ".tar",
  ".gz",
  ".7z",
  ".rar",
]);

const ALLOWED_FALLBACK_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".svg",
  ".pdf",
  ".txt",
  ".md",
  ".markdown",
  ".json",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".csv",
  ".tsv",
  ".log",
  ".ini",
  ".cfg",
  ".conf",
  ".py",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".html",
  ".css",
  ".scss",
  ".sql",
  ".sh",
  ".rs",
  ".go",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cs",
  ".rb",
  ".php",
  ".docx",
  ".xlsx",
  ".pptx",
]);

function getExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

export function isAllowedAttachmentType(name: string, mimeType: string): boolean {
  const ext = getExtension(name);
  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    return false;
  }
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  if (ALLOWED_IMAGE_MIMES.has(mime) || ALLOWED_DOC_MIMES.has(mime) || mime.startsWith("text/")) {
    return true;
  }
  if (!mime || mime === "application/octet-stream") {
    return Boolean(ext && ALLOWED_FALLBACK_EXTENSIONS.has(ext));
  }
  return false;
}

let attachmentSeq = 0;

function defaultIdFactory(): string {
  attachmentSeq += 1;
  return `att-${Date.now()}-${attachmentSeq}`;
}

export function validateAndMergeAttachments(
  existing: readonly PendingAttachment[],
  incoming: readonly IncomingAttachment[],
  idFactory: () => string = defaultIdFactory,
): { attachments: PendingAttachment[]; error: string | null } {
  const next = [...existing];
  const seenUris = new Set(existing.map((item) => item.uri));
  const errors: string[] = [];

  for (const item of incoming) {
    if (!item.uri) {
      continue;
    }
    if (seenUris.has(item.uri)) {
      continue;
    }
    if (next.length >= MAX_ATTACHMENTS_PER_PROMPT) {
      errors.push(`Max ${MAX_ATTACHMENTS_PER_PROMPT} attachments per prompt.`);
      break;
    }
    if (!isAllowedAttachmentType(item.name, item.mimeType)) {
      errors.push(`Unsupported file type: ${item.name}`);
      continue;
    }
    if (item.sizeBytes !== null && item.sizeBytes > MAX_ATTACHMENT_BYTES) {
      errors.push(
        `${item.name} exceeds ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB limit.`,
      );
      continue;
    }
    seenUris.add(item.uri);
    next.push({ ...item, id: idFactory() });
  }

  return {
    attachments: next,
    error: errors.length > 0 ? errors[0] : null,
  };
}

export function removePendingAttachment(
  existing: readonly PendingAttachment[],
  id: string,
): PendingAttachment[] {
  return existing.filter((item) => item.id !== id);
}

interface ImagePickerModule {
  requestMediaLibraryPermissionsAsync: () => Promise<{ granted: boolean }>;
  launchImageLibraryAsync: (options: {
    mediaTypes: string[];
    allowsMultipleSelection: boolean;
    selectionLimit: number;
    quality: number;
  }) => Promise<{
    canceled: boolean;
    assets?: Array<{
      uri: string;
      fileName?: string | null;
      mimeType?: string | null;
      fileSize?: number | null;
    }> | null;
  }>;
}

interface DocumentPickerModule {
  getDocumentAsync: (options: {
    type: string;
    multiple: boolean;
    copyToCacheDirectory: boolean;
  }) => Promise<{
    canceled: boolean;
    assets?: Array<{
      uri: string;
      name: string;
      mimeType?: string | null;
      size?: number | null;
    }> | null;
  }>;
}

interface ExpoFileCtor {
  new (uri: string): {
    base64: () => Promise<string>;
    size?: number | null;
  };
}

export async function pickDeviceImages(): Promise<AttachmentPickerResult> {
  let picker: ImagePickerModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    picker = require("expo-image-picker") as ImagePickerModule;
  } catch {
    return {
      canceled: false,
      items: [],
      error: "Image picker is unavailable in this build. Rebuild the app to enable it.",
    };
  }

  try {
    const perm = await picker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        canceled: false,
        items: [],
        error: "Photo library permission denied.",
      };
    }
    const result = await picker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: MAX_ATTACHMENTS_PER_PROMPT,
      quality: 0.9,
    });
    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { canceled: true, items: [], error: null };
    }
    const items: IncomingAttachment[] = result.assets.map((asset, idx) => {
      const mimeType = asset.mimeType || "image/jpeg";
      const fallbackExt = mimeType.split("/")[1] || "jpg";
      const fallbackName = `image-${Date.now()}-${idx + 1}.${fallbackExt === "jpeg" ? "jpg" : fallbackExt}`;
      return {
        kind: "image",
        uri: asset.uri,
        name: asset.fileName?.trim() || fallbackName,
        mimeType,
        sizeBytes: typeof asset.fileSize === "number" ? asset.fileSize : null,
      };
    });
    return { canceled: false, items, error: null };
  } catch (err) {
    return {
      canceled: false,
      items: [],
      error: err instanceof Error && err.message ? err.message : "Could not open photo picker.",
    };
  }
}

export async function pickDeviceFiles(): Promise<AttachmentPickerResult> {
  let picker: DocumentPickerModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    picker = require("expo-document-picker") as DocumentPickerModule;
  } catch {
    return {
      canceled: false,
      items: [],
      error: "File picker is unavailable in this build. Rebuild the app to enable it.",
    };
  }

  try {
    const result = await picker.getDocumentAsync({
      type: "*/*",
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { canceled: true, items: [], error: null };
    }
    const items: IncomingAttachment[] = result.assets.map((asset) => {
      const mimeType = asset.mimeType || "application/octet-stream";
      return {
        kind: mimeType.startsWith("image/") ? "image" : "file",
        uri: asset.uri,
        name: asset.name.trim() || "attachment",
        mimeType,
        sizeBytes: typeof asset.size === "number" ? asset.size : null,
      };
    });
    return { canceled: false, items, error: null };
  } catch (err) {
    return {
      canceled: false,
      items: [],
      error: err instanceof Error && err.message ? err.message : "Could not open file picker.",
    };
  }
}

export async function readAttachmentBase64(uri: string): Promise<{
  base64: string;
  sizeBytes: number | null;
}> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("expo-file-system") as { File: ExpoFileCtor };
  const file = new fs.File(uri);
  const sizeBytes = typeof file.size === "number" ? file.size : null;
  if (sizeBytes !== null && sizeBytes > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `Attachment exceeds ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB limit.`,
    );
  }
  const base64 = await file.base64();
  return { base64, sizeBytes };
}
