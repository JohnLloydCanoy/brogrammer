import {
  buildFileTree,
  filterFileTree,
  flattenFileTree,
  formatFileSelectionLabel,
  getInitialExpandedPaths,
  insertFileMentionsIntoDraft,
  pruneFileTreeSelection,
  toggleTreePath,
} from "../services/session/fileTree";

const SAMPLE_FILES = [
  "bro-mobile\\src\\App.tsx",
  "./bro-mobile/src/services/api.ts",
  "bro-mobile/src/services/sessions.ts",
  "bro-cli/src/bro_cli/state.py",
  "README.md",
  "bro-mobile/src/services/api.ts",
  "   ",
];

describe("fileTree helpers", () => {
  it("builds a sorted folder-first tree with deduplicated normalized paths and counts", () => {
    const tree = buildFileTree(SAMPLE_FILES);
    expect(tree.map((n) => `${n.type}:${n.name}:${n.fileCount}`)).toEqual([
      "folder:bro-cli:1",
      "folder:bro-mobile:3",
      "file:README.md:1",
    ]);

    const mobileSrc = tree[1].children[0];
    expect(mobileSrc.path).toBe("bro-mobile/src");
    expect(mobileSrc.children.map((n) => `${n.type}:${n.name}`)).toEqual([
      "folder:services",
      "file:App.tsx",
    ]);
  });

  it("filters tree by file or folder query while keeping ancestor paths and flattens expansion", () => {
    const tree = buildFileTree(SAMPLE_FILES);
    const filteredFile = filterFileTree(tree, "sessions");
    expect(filteredFile.map((n) => n.name)).toEqual(["bro-mobile"]);
    expect(filteredFile[0].fileCount).toBe(1);

    const expanded = new Set<string>(["bro-mobile", "bro-mobile/src"]);
    const rows = flattenFileTree(tree, expanded);
    expect(rows.map((r) => `${r.depth}:${r.node.name}:${r.expanded}`)).toEqual([
      "0:bro-cli:false",
      "0:bro-mobile:true",
      "1:src:true",
      "2:services:false",
      "2:App.tsx:false",
      "0:README.md:false",
    ]);

    const expandedAll = flattenFileTree(filteredFile, new Set(), true);
    expect(expandedAll.map((r) => `${r.depth}:${r.node.name}`)).toEqual([
      "0:bro-mobile",
      "1:src",
      "2:services",
      "3:sessions.ts",
    ]);
  });

  it("inserts @path mentions and templates cleanly without duplicating existing mentions", () => {
    expect(
      insertFileMentionsIntoDraft("", ["bro-mobile\\src\\App.tsx", "README.md"]),
    ).toBe("@bro-mobile/src/App.tsx @README.md");

    expect(
      insertFileMentionsIntoDraft("Check @README.md and", ["README.md", "bro-cli/state.py"]),
    ).toBe("Check @README.md and @bro-cli/state.py");

    expect(
      insertFileMentionsIntoDraft("", ["bro-mobile/src/services/api.ts"], "explain"),
    ).toBe("Explain @bro-mobile/src/services/api.ts");

    expect(
      insertFileMentionsIntoDraft("Please", ["a.ts", "b.ts"], "check"),
    ).toBe("Please Check @a.ts @b.ts for issues");

    expect(insertFileMentionsIntoDraft("Keep me", ["  "])).toBe("Keep me");
  });

  it("supports bare path insertion for shell mode without breaking duplicate detection", () => {
    expect(
      insertFileMentionsIntoDraft("git diff", ["bro-mobile/src/App.tsx", "README.md"], "mention", ""),
    ).toBe("git diff bro-mobile/src/App.tsx README.md");

    expect(
      insertFileMentionsIntoDraft("cat README.md", ["README.md", "bro-cli/pyproject.toml"], "mention", ""),
    ).toBe("cat README.md bro-cli/pyproject.toml");
  });

  it("toggles paths immutably and expands single-root trees automatically", () => {
    const start = new Set<string>(["bro-mobile"]);
    const added = toggleTreePath(start, "bro-cli");
    expect(start.has("bro-cli")).toBe(false);
    expect(Array.from(added)).toEqual(["bro-mobile", "bro-cli"]);
    expect(Array.from(toggleTreePath(added, "bro-mobile"))).toEqual(["bro-cli"]);

    const multiRootTree = buildFileTree(["a/one.ts", "b/two.ts"]);
    expect(Array.from(getInitialExpandedPaths(multiRootTree))).toEqual([]);

    const singleRootTree = buildFileTree(["src/one.ts", "src/sub/two.ts", "README.md"]);
    expect(Array.from(getInitialExpandedPaths(singleRootTree))).toEqual(["src"]);
  });

  it("formats uppercase selection counter labels cleanly", () => {
    expect(formatFileSelectionLabel(1)).toBe("1 ITEM SELECTED");
    expect(formatFileSelectionLabel(3)).toBe("3 ITEMS SELECTED");
  });

  it("prunes deleted paths from selection while keeping reference when unchanged", () => {
    const tree = buildFileTree(["src/a.ts", "src/b.ts", "README.md"]);
    const unchanged = new Set<string>(["src", "src/a.ts", "README.md"]);
    expect(pruneFileTreeSelection(unchanged, tree)).toBe(unchanged);

    const withDeleted = new Set<string>(["src", "src/a.ts", "src/deleted.ts", "gone-dir"]);
    const pruned = pruneFileTreeSelection(withDeleted, tree);
    expect(pruned).not.toBe(withDeleted);
    expect(Array.from(pruned)).toEqual(["src", "src/a.ts"]);
  });
});
