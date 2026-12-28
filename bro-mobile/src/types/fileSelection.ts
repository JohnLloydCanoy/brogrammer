/** Normalize a file path for comparison against the project's indexed context files. */
function normalizeFilePath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^@+/, "")
    .replace(/^(?:\.\/)+/, "")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
}

/** Return true when `candidate` matches an existing file path or basename in `projectFiles`. */
export function isExistingProjectFile(
  candidate: string,
  projectFiles: readonly string[],
): boolean {
  if (!candidate.trim() || projectFiles.length === 0) {
    return false;
  }
  const normalized = normalizeFilePath(candidate);
  if (!normalized) {
    return false;
  }
  for (const file of projectFiles) {
    const fileNorm = normalizeFilePath(file);
    if (fileNorm === normalized) {
      return true;
    }
    const slashIdx = fileNorm.lastIndexOf("/");
    const basename = slashIdx >= 0 ? fileNorm.slice(slashIdx + 1) : fileNorm;
    if (basename === normalized) {
      return true;
    }
  }
  return false;
}

/**
 * Disable native "Copy | Share | Select all" selection popup when tapping an
 * existing project file chip so double-tap mention works cleanly.
 */
export function isNativeSelectionEnabledForToken(
  token: string,
  projectFiles: readonly string[],
): boolean {
  return !isExistingProjectFile(token, projectFiles);
}
