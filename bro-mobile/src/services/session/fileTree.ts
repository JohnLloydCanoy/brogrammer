export interface FileTreeNode {
  name: string;
  path: string;
  type: "folder" | "file";
  children: FileTreeNode[];
  fileCount: number;
}

export interface FlattenedTreeRow {
  node: FileTreeNode;
  depth: number;
  expanded: boolean;
}

export type FileMentionTemplate = "mention" | "explain" | "check";

interface MutableFolderNode {
  name: string;
  path: string;
  folders: Map<string, MutableFolderNode>;
  files: Set<string>;
}

function normalizeRelativePath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^@+/, "")
    .replace(/^(?:\.\/)+/, "")
    .replace(/^\/+|\/+$/g, "");
}

function finalizeTree(folder: MutableFolderNode): FileTreeNode[] {
  const folderNodes: FileTreeNode[] = Array.from(folder.folders.values())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    .map((child) => {
      const children = finalizeTree(child);
      const fileCount = children.reduce((sum, node) => sum + node.fileCount, 0);
      return {
        name: child.name,
        path: child.path,
        type: "folder",
        children,
        fileCount,
      };
    });

  const fileNodes: FileTreeNode[] = Array.from(folder.files)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map((name) => ({
      name,
      path: folder.path ? `${folder.path}/${name}` : name,
      type: "file",
      children: [],
      fileCount: 1,
    }));

  return [...folderNodes, ...fileNodes];
}

export function buildFileTree(files: readonly string[]): FileTreeNode[] {
  const root: MutableFolderNode = { name: "", path: "", folders: new Map(), files: new Set() };

  for (const raw of files) {
    const clean = normalizeRelativePath(raw);
    if (!clean) {
      continue;
    }
    const parts = clean.split("/").filter(Boolean);
    if (parts.length === 0) {
      continue;
    }

    let cursor = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const segment = parts[i];
      let next = cursor.folders.get(segment);
      if (!next) {
        const nextPath = cursor.path ? `${cursor.path}/${segment}` : segment;
        next = { name: segment, path: nextPath, folders: new Map(), files: new Set() };
        cursor.folders.set(segment, next);
      }
      cursor = next;
    }
    cursor.files.add(parts[parts.length - 1]);
  }

  return finalizeTree(root);
}

export function filterFileTree(
  nodes: readonly FileTreeNode[],
  query: string,
): FileTreeNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...nodes];
  }

  const filtered: FileTreeNode[] = [];
  for (const node of nodes) {
    const selfMatches =
      node.name.toLowerCase().includes(needle) || node.path.toLowerCase().includes(needle);
    if (node.type === "file") {
      if (selfMatches) {
        filtered.push(node);
      }
      continue;
    }
    if (selfMatches) {
      filtered.push(node);
      continue;
    }
    const matchingChildren = filterFileTree(node.children, needle);
    if (matchingChildren.length > 0) {
      filtered.push({
        ...node,
        children: matchingChildren,
        fileCount: matchingChildren.reduce((sum, child) => sum + child.fileCount, 0),
      });
    }
  }
  return filtered;
}

/** Toggle a path inside an immutable string Set for folder expansion or multi-select. */
export function formatFileSelectionLabel(count: number): string {
  return `${count} ${count === 1 ? "ITEM" : "ITEMS"} SELECTED`;
}

export function toggleTreePath(current: ReadonlySet<string>, path: string): Set<string> {
  const next = new Set(current);
  if (next.has(path)) {
    next.delete(path);
  } else {
    next.add(path);
  }
  return next;
}

function collectTreePaths(nodes: readonly FileTreeNode[], out: Set<string>): void {
  for (const node of nodes) {
    out.add(node.path);
    if (node.children.length > 0) {
      collectTreePaths(node.children, out);
    }
  }
}

/** Drop deleted paths from the current selection; returns the same Set reference when unchanged. */
export function pruneFileTreeSelection(
  selectedPaths: Set<string>,
  tree: readonly FileTreeNode[],
): Set<string> {
  if (selectedPaths.size === 0) {
    return selectedPaths;
  }
  const existing = new Set<string>();
  collectTreePaths(tree, existing);
  let changed = false;
  const next = new Set<string>();
  for (const path of selectedPaths) {
    if (existing.has(path)) {
      next.add(path);
    } else {
      changed = true;
    }
  }
  return changed ? next : selectedPaths;
}

/** Auto-expand the root folder when there is only one top-level directory. */
export function getInitialExpandedPaths(tree: readonly FileTreeNode[]): Set<string> {
  const topFolders = tree.filter((node) => node.type === "folder");
  if (topFolders.length === 1) {
    return new Set([topFolders[0].path]);
  }
  return new Set<string>();
}

export function flattenFileTree(
  nodes: readonly FileTreeNode[],
  expandedPaths: ReadonlySet<string>,
  expandAll = false,
  depth = 0,
): FlattenedTreeRow[] {
  const rows: FlattenedTreeRow[] = [];
  for (const node of nodes) {
    const expanded = node.type === "folder" && (expandAll || expandedPaths.has(node.path));
    rows.push({ node, depth, expanded });
    if (expanded && node.children.length > 0) {
      rows.push(...flattenFileTree(node.children, expandedPaths, expandAll, depth + 1));
    }
  }
  return rows;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function draftAlreadyMentionsPath(draft: string, cleanPath: string): boolean {
  const pattern = new RegExp(`(?:^|\\s)@?${escapeRegExp(cleanPath)}(?=$|\\s|[.,!?;:])`);
  return pattern.test(draft);
}

export function insertFileMentionsIntoDraft(
  draft: string,
  paths: readonly string[],
  template: FileMentionTemplate = "mention",
  mentionPrefix = "@",
): string {
  const uniqueMentions: string[] = [];
  const seen = new Set<string>();

  for (const raw of paths) {
    const clean = normalizeRelativePath(raw);
    if (!clean || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    if (!draftAlreadyMentionsPath(draft, clean)) {
      uniqueMentions.push(`${mentionPrefix}${clean}`);
    }
  }

  if (uniqueMentions.length === 0) {
    return draft;
  }

  const joined = uniqueMentions.join(" ");
  let addition = joined;
  if (template === "explain") {
    addition = `Explain ${joined}`;
  } else if (template === "check") {
    addition = `Check ${joined} for issues`;
  }

  const trimmedDraft = draft.trimEnd();
  return trimmedDraft ? `${trimmedDraft} ${addition}` : addition;
}
