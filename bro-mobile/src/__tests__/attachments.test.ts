jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { uploadAttachment } from "../services/network/api";
import { BrogrammerWsClient, type WsLike } from "../services/network/wsClient";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_PROMPT,
  removePendingAttachment,
  validateAndMergeAttachments,
  type PendingAttachment,
} from "../services/session/attachments";
import {
  buildSessionHeaderMenuItems,
  canSubmitComposer,
  formatOptimisticAttachmentInput,
} from "../services/ui/composerHelpers";
import type { PairingQR } from "../types/protocol";

const TEST_QR: PairingQR = {
  ip: "192.168.1.50",
  port: 8765,
  key: "a".repeat(64),
};

describe("SessionHeader ActionMenu ordering", () => {
  it("places Images and Files directly below Project Files and hides Slash Commands in shell", () => {
    const noop = jest.fn();
    const aiItems = buildSessionHeaderMenuItems({
      projectName: "brogrammer",
      activeProvider: "agy",
      planCount: 2,
      onOpenFileTree: noop,
      onPickImages: noop,
      onPickFiles: noop,
      onOpenPlans: noop,
      onOpenSlashCommands: noop,
    });
    expect(aiItems.map((item) => item.label)).toEqual([
      "Project Files",
      "Images",
      "Files",
      "Plans",
      "Slash Commands",
    ]);

    const shellItems = buildSessionHeaderMenuItems({
      projectName: "brogrammer",
      activeProvider: "shell",
      planCount: 0,
      onOpenFileTree: noop,
      onPickImages: noop,
      onPickFiles: noop,
      onOpenPlans: noop,
      onOpenSlashCommands: noop,
    });
    expect(shellItems.map((item) => item.label)).toEqual([
      "Project Files",
      "Images",
      "Files",
      "Plans",
    ]);
  });
});

describe("attachment validation and composer helpers", () => {
  it("validates types, size limits, deduplicates URIs, enforces max count, and removes items", () => {
    let seq = 0;
    const idFactory = () => `id-${++seq}`;

    const initial = validateAndMergeAttachments(
      [],
      [
        {
          kind: "image",
          uri: "file:///shot.png",
          name: "shot.png",
          mimeType: "image/png",
          sizeBytes: 1024,
        },
        {
          kind: "file",
          uri: "file:///app.ts",
          name: "app.ts",
          mimeType: "application/octet-stream",
          sizeBytes: 2048,
        },
        {
          kind: "file",
          uri: "file:///bad.exe",
          name: "bad.exe",
          mimeType: "application/octet-stream",
          sizeBytes: 512,
        },
      ],
      idFactory,
    );
    expect(initial.attachments.map((item) => item.name)).toEqual(["shot.png", "app.ts"]);
    expect(initial.error).toContain("bad.exe");

    const oversize = validateAndMergeAttachments(
      initial.attachments,
      [
        {
          kind: "image",
          uri: "file:///huge.png",
          name: "huge.png",
          mimeType: "image/png",
          sizeBytes: MAX_ATTACHMENT_BYTES + 1,
        },
        {
          kind: "image",
          uri: "file:///shot.png",
          name: "shot.png",
          mimeType: "image/png",
          sizeBytes: 1024,
        },
      ],
      idFactory,
    );
    expect(oversize.attachments).toHaveLength(2);
    expect(oversize.error).toContain("10 MB");

    const extras = Array.from({ length: MAX_ATTACHMENTS_PER_PROMPT }, (_, i) => ({
      kind: "file" as const,
      uri: `file:///f${i}.txt`,
      name: `f${i}.txt`,
      mimeType: "text/plain",
      sizeBytes: 10,
    }));
    const capped = validateAndMergeAttachments(initial.attachments, extras, idFactory);
    expect(capped.attachments).toHaveLength(MAX_ATTACHMENTS_PER_PROMPT);
    expect(capped.error).toContain(`Max ${MAX_ATTACHMENTS_PER_PROMPT}`);

    const removed = removePendingAttachment(initial.attachments, "id-1");
    expect(removed.map((item: PendingAttachment) => item.name)).toEqual(["app.ts"]);
  });

  it("gates submission and formats optimistic attachment bubble labels", () => {
    expect(canSubmitComposer("", 0, false, false)).toBe(false);
    expect(canSubmitComposer("", 1, false, false)).toBe(true);
    expect(canSubmitComposer("hi", 0, false, true)).toBe(false);
    expect(canSubmitComposer("hi", 1, true, false)).toBe(false);

    expect(formatOptimisticAttachmentInput("", [{ name: "shot.png" }])).toBe("[shot.png]");
    expect(
      formatOptimisticAttachmentInput("fix this", [{ name: "shot.png" }]),
    ).toBe("[shot.png] fix this");
    expect(
      formatOptimisticAttachmentInput("review", [{ name: "a.ts" }, { name: "b.ts" }]),
    ).toBe("[2 attachments] review");
  });
});

describe("attachment upload API and wsClient payload", () => {
  it("posts base64 JSON to /attachments with Bearer auth", async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        id: "0123456789abcdef01234567",
        filename: "shot.png",
        mime_type: "image/png",
        size_bytes: 4,
        rel_path: ".brogrammer/attachments/boot/0123456789abcdef01234567-shot.png",
      }),
    }) as unknown as typeof fetch;

    const res = await uploadAttachment(
      TEST_QR,
      {
        filename: "shot.png",
        mime_type: "image/png",
        data_base64: "AQIDBA==",
      },
      5000,
      mockFetch,
    );
    expect(res.id).toBe("0123456789abcdef01234567");
    expect(mockFetch).toHaveBeenCalledWith(
      "http://192.168.1.50:8765/attachments",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: `Bearer ${TEST_QR.key}`,
          "Content-Type": "application/json",
        }),
      }),
    );
  });

  it("includes attachment_ids on terminal_chat_submit and command frames", () => {
    const sent: string[] = [];
    const fakeWs: WsLike = {
      readyState: 1,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send: (data: string) => {
        sent.push(data);
      },
      close: jest.fn(),
    };
    const client = new BrogrammerWsClient(
      TEST_QR,
      "boot-1",
      { onMessage: jest.fn(), onStatusChange: jest.fn() },
      { wsFactory: () => fakeWs },
    );
    client.connect();

    expect(
      client.sendTerminalChatSubmit("tab-1", "", false, ["0123456789abcdef01234567"]),
    ).toBe(true);
    expect(
      client.sendCommand({
        task_id: "t-1",
        mode: "agent",
        agent_mode: "safe",
        text: "inspect",
        attachment_ids: ["0123456789abcdef01234567"],
      }),
    ).toBe(true);

    expect(JSON.parse(sent[0])).toEqual({
      type: "terminal_chat_submit",
      tab_id: "tab-1",
      text: "",
      attachment_ids: ["0123456789abcdef01234567"],
    });
    expect(JSON.parse(sent[1])).toEqual({
      type: "command",
      task_id: "t-1",
      mode: "agent",
      agent_mode: "safe",
      text: "inspect",
      attachment_ids: ["0123456789abcdef01234567"],
    });
  });
});
