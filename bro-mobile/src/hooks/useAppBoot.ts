import { useCallback, useEffect, useRef, useState } from "react";
import { PairingError, fetchHealth, probePairingHostWithFallback } from "../services/network/api";
import { reportClientError } from "../services/core/clientLogger";
import { shouldAutoStartListening } from "../services/network/pairingFlow";
import {
  clearAllConversationCache,
  loadConversationEntries,
  loadConversationIndex,
  pruneConversationCacheForProject,
  upsertConversationIndex,
  type SavedConversationSummary,
} from "../services/session/chatCache";
import {
  LEGACY_PROJECT_PREFIX,
  applyVerifiedBeaconIpUpdate,
  makeProjectKey,
  probeOnlineProjectIds,
  removeSavedProjectRecord,
  upsertSavedProjectRecord,
  type SavedProjectRecord,
} from "../services/session/projects";
import {
  filterActiveSessions,
  formatSessionLabel,
} from "../services/session/sessions";
import type { FeedEntry } from "../services/session/sessionState";
import {
  DEFAULT_APP_SETTINGS,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "../services/core/settings";
import {
  clearPairing,
  clearProjectPairings,
  loadActiveConversationId,
  loadActiveProjectId,
  loadAllProjectRecords,
  loadHostKeyByHostId,
  loadPairing,
  loadProjectPairing,
  loadProjectRecord,
  removeProjectRecord,
  saveActiveConversationId,
  saveActiveProjectId,
  saveHostKey,
  savePairing,
  saveProjectPairing,
  saveProjectRecord,
} from "../services/core/storage";
import type {
  DiscoveryBeacon,
  PairVerifyResponse,
  PairingQR,
  SessionRecord,
} from "../types/protocol";

export interface PairedState {
  qr: PairingQR;
  host: PairVerifyResponse;
  pairingConfirmed: boolean;
  initialConversationId: string | null;
  initialEntries: FeedEntry[];
}

export type ConnectConversationResult =
  | { ok: true }
  | { ok: false; error: string };

export interface UseAppBootResult {
  booting: boolean;
  paired: PairedState | null;
  bootError: string | null;
  settings: AppSettings;
  settingsLoadError: string | null;
  autoStartListening: boolean;
  savedConversations: SavedConversationSummary[];
  connectingConversationId: string | null;
  savedProjects: SavedProjectRecord[];
  activeProjectId: string | null;
  onlineProjectIds: ReadonlySet<string>;
  connectingProjectId: string | null;
  clearBootError: () => void;
  handlePaired: (
    qr: PairingQR,
    host: PairVerifyResponse,
    options?: { pairingConfirmed?: boolean },
  ) => void;
  handleUnpair: () => Promise<void>;
  handleSaveSettings: (next: AppSettings) => Promise<void>;
  syncSavedConversations: (projectName: string, sessions: readonly SessionRecord[]) => void;
  connectToConversation: (target: SavedConversationSummary) => Promise<ConnectConversationResult>;
  connectToProject: (projectId: string) => Promise<ConnectConversationResult>;
  removeProject: (projectId: string) => Promise<void>;
  getHostKeyByHostId: (hostId: string) => Promise<string | null>;
  applyVerifiedBeaconUpdate: (
    beacon: DiscoveryBeacon,
    verifiedQr: PairingQR,
  ) => Promise<void>;
  markDiscoveredProjectIds: (projectIds: readonly string[]) => void;
  refreshOnlineProjects: () => Promise<void>;
  handleClearSavedHistory: () => Promise<void>;
}

function filterSavedByRetention(
  items: readonly SavedConversationSummary[],
  retentionHours: number,
): SavedConversationSummary[] {
  if (!Number.isFinite(retentionHours) || retentionHours <= 0) {
    return [...items];
  }
  const cutoffMs = Date.now() - retentionHours * 3_600_000;
  return items.filter((item) => {
    const ts = Date.parse(item.updatedAt);
    return Number.isNaN(ts) || ts >= cutoffMs;
  });
}

function safeLoadIndex(retentionHours: number): SavedConversationSummary[] {
  try {
    return filterSavedByRetention(loadConversationIndex(), retentionHours);
  } catch (err) {
    reportClientError("storage", "loadConversationIndex", err, "warn");
    return [];
  }
}

function safeLoadEntries(conversationId: string): FeedEntry[] {
  try {
    return loadConversationEntries(conversationId);
  } catch (err) {
    reportClientError("storage", "loadConversationEntries", err, "warn");
    return [];
  }
}

function persistProjectSessionsToIndex(
  projectName: string,
  sessions: readonly SessionRecord[],
  retentionHours: number,
): SavedConversationSummary[] {
  const active = filterActiveSessions(sessions, retentionHours);
  const validIds = new Set(active.map((s) => s.conversation_id));
  try {
    pruneConversationCacheForProject(projectName, validIds);
    const merged = upsertConversationIndex(
      active.map((s) => ({
        conversationId: s.conversation_id,
        projectName,
        label: formatSessionLabel(s),
        updatedAt: s.updated_at || s.created_at,
      })),
    );
    return filterSavedByRetention(merged, retentionHours);
  } catch (err) {
    reportClientError("storage", "syncProjectSessionsToIndex", err, "warn");
    return safeLoadIndex(retentionHours);
  }
}

async function safeLoadProjectRecords(): Promise<SavedProjectRecord[]> {
  try {
    return await loadAllProjectRecords();
  } catch (err) {
    reportClientError("storage", "loadAllProjectRecords", err, "warn");
    return [];
  }
}

function buildProjectRecord(host: PairVerifyResponse, qr: PairingQR): SavedProjectRecord {
  return {
    projectId: makeProjectKey(host.project_name, host.project_id),
    hostId: host.host_id?.trim() ? host.host_id.trim() : null,
    projectName: host.project_name,
    qr,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Own root app startup, pairing restore/unpair, project persistence, conversation hydration,
 * and settings persistence so the Presentation layer never touches storage or network Data modules directly.
 */
export function useAppBoot(): UseAppBootResult {
  const [booting, setBooting] = useState(true);
  const [paired, setPaired] = useState<PairedState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoadError, setSettingsLoadError] = useState<string | null>(null);
  const [savedConversations, setSavedConversations] = useState<SavedConversationSummary[]>([]);
  const [connectingConversationId, setConnectingConversationId] = useState<string | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [onlineProjectIds, setOnlineProjectIds] = useState<ReadonlySet<string>>(() => new Set());
  const [connectingProjectId, setConnectingProjectId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const probeInFlightRef = useRef(false);
  const savedProjectsRef = useRef<SavedProjectRecord[]>(savedProjects);
  savedProjectsRef.current = savedProjects;
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  activeProjectIdRef.current = activeProjectId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshOnlineProjects = useCallback(async () => {
    if (probeInFlightRef.current) {
      return;
    }
    probeInFlightRef.current = true;
    try {
      const nextOnline = await probeOnlineProjectIds(savedProjectsRef.current, {
        activeProjectId: activeProjectIdRef.current,
        probeHealth: fetchHealth,
      });
      if (mountedRef.current) {
        setOnlineProjectIds(nextOnline);
      }
    } finally {
      probeInFlightRef.current = false;
    }
  }, []);

  const syncSavedConversations = useCallback(
    (projectName: string, sessions: readonly SessionRecord[]) => {
      const next = persistProjectSessionsToIndex(
        projectName,
        sessions,
        settings.conversationRetentionHours,
      );
      setSavedConversations(next);
    },
    [settings.conversationRetentionHours],
  );

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      let retentionHours = DEFAULT_APP_SETTINGS.conversationRetentionHours;
      try {
        const storedSettings = await loadSettings();
        retentionHours = storedSettings.conversationRetentionHours;
        if (active) {
          setSettings(storedSettings);
          setSettingsLoadError(null);
        }
      } catch (err) {
        reportClientError("storage", "loadSettings", err);
        if (active) {
          setSettingsLoadError(
            err instanceof Error ? err.message : "Could not load saved settings.",
          );
        }
      }

      const [loadedProjects, loadedActiveProjectId] = await Promise.all([
        safeLoadProjectRecords(),
        loadActiveProjectId().catch((err) => {
          reportClientError("storage", "loadActiveProjectId", err, "warn");
          return null;
        }),
      ]);
      if (active) {
        setSavedConversations(safeLoadIndex(retentionHours));
        setSavedProjects(loadedProjects);
        setActiveProjectId(loadedActiveProjectId);
      }

      try {
        const stored = await loadPairing();
        if (!stored || !active) {
          return;
        }
        const resolved = await probePairingHostWithFallback(stored, {
          maxAgeHours: retentionHours,
          healthAttempts: 1,
        });
        const ipsChanged =
          JSON.stringify(resolved.qr.ips ?? []) !== JSON.stringify(stored.ips ?? []);
        if (resolved.qr.ip !== stored.ip || ipsChanged) {
          await savePairing(resolved.qr);
        }
        const record = buildProjectRecord(resolved.host, resolved.qr);
        await saveProjectRecord(record);
        if (record.hostId) {
          await saveHostKey(record.hostId, resolved.qr.key);
        }
        await saveActiveProjectId(record.projectId);

        const activeSessions = filterActiveSessions(resolved.host.sessions, retentionHours);
        const updatedIndex = persistProjectSessionsToIndex(
          resolved.host.project_name,
          activeSessions,
          retentionHours,
        );
        if (active) {
          setSavedConversations(updatedIndex);
          setSavedProjects((prev) => upsertSavedProjectRecord(prev, record));
          setActiveProjectId(record.projectId);
          setOnlineProjectIds((prev) => {
            const next = new Set(prev);
            next.add(record.projectId);
            return next;
          });
        }

        let initialConversationId: string | null = null;
        let initialEntries: FeedEntry[] = [];
        try {
          const savedId = await loadActiveConversationId();
          if (savedId && activeSessions.some((s) => s.conversation_id === savedId)) {
            initialConversationId = savedId;
            initialEntries = safeLoadEntries(savedId);
          } else if (savedId !== null) {
            await saveActiveConversationId(null);
          }
        } catch (err) {
          reportClientError("storage", "restoreActiveConversation", err, "warn");
        }

        if (active) {
          setPaired({
            qr: resolved.qr,
            host: resolved.host,
            pairingConfirmed: false,
            initialConversationId,
            initialEntries,
          });
        }
      } catch (err) {
        reportClientError("network", "restorePairing", err, "warn");
        if (active) {
          // Offline saved hosts land smoothly on Home/Projects without a blocking boot error.
          if (err instanceof PairingError && err.code === "unreachable") {
            setBootError(null);
          } else {
            setBootError(err instanceof Error ? err.message : "Could not reconnect to host.");
          }
        }
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    }
    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const handlePaired = useCallback(
    (
      qr: PairingQR,
      host: PairVerifyResponse,
      options?: { pairingConfirmed?: boolean },
    ) => {
      const record = buildProjectRecord(host, qr);
      void saveProjectRecord(record).catch((err) =>
        reportClientError("storage", "saveProjectRecord", err, "warn"),
      );
      if (record.hostId) {
        void saveHostKey(record.hostId, qr.key).catch((err) =>
          reportClientError("storage", "saveHostKey", err, "warn"),
        );
      }
      void saveActiveProjectId(record.projectId).catch((err) =>
        reportClientError("storage", "saveActiveProjectId", err, "warn"),
      );
      void saveActiveConversationId(null).catch((err) =>
        reportClientError("storage", "saveActiveConversationId", err, "warn"),
      );
      setSavedProjects((prev) => upsertSavedProjectRecord(prev, record));
      setActiveProjectId(record.projectId);
      setOnlineProjectIds((prev) => {
        const next = new Set(prev);
        next.add(record.projectId);
        return next;
      });
      const next = persistProjectSessionsToIndex(
        host.project_name,
        host.sessions,
        settings.conversationRetentionHours,
      );
      setSavedConversations(next);
      setBootError(null);
      setPaired({
        qr,
        host,
        pairingConfirmed: Boolean(options?.pairingConfirmed),
        initialConversationId: null,
        initialEntries: [],
      });
    },
    [settings.conversationRetentionHours],
  );

  const connectToConversation = useCallback(
    async (target: SavedConversationSummary): Promise<ConnectConversationResult> => {
      setConnectingConversationId(target.conversationId);
      try {
        const storedQr = await loadProjectPairing(target.projectName);
        if (!storedQr) {
          return {
            ok: false,
            error: `No saved connection for "${target.projectName}". Please pair with that project first.`,
          };
        }

        let resolved;
        try {
          resolved = await probePairingHostWithFallback(storedQr, {
            maxAgeHours: settings.conversationRetentionHours,
          });
        } catch (err) {
          reportClientError("network", "connectToConversation", err, "warn");
          return {
            ok: false,
            error: `Could not connect to "${target.projectName}". Make sure Brogrammer is running for this project.`,
          };
        }

        if (resolved.host.project_name !== target.projectName) {
          return {
            ok: false,
            error: `Brogrammer on this host is running "${resolved.host.project_name}", not "${target.projectName}".`,
          };
        }

        await savePairing(resolved.qr);
        await saveProjectPairing(target.projectName, resolved.qr);
        await saveActiveConversationId(target.conversationId);

        const nextIndex = persistProjectSessionsToIndex(
          resolved.host.project_name,
          resolved.host.sessions,
          settings.conversationRetentionHours,
        );
        setSavedConversations(nextIndex);

        const initialEntries = safeLoadEntries(target.conversationId);
        setBootError(null);
        setPaired({
          qr: resolved.qr,
          host: resolved.host,
          pairingConfirmed: false,
          initialConversationId: target.conversationId,
          initialEntries,
        });
        return { ok: true };
      } catch (err) {
        reportClientError("storage", "connectToConversation", err, "warn");
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : `Could not open conversation for "${target.projectName}".`,
        };
      } finally {
        setConnectingConversationId(null);
      }
    },
    [settings.conversationRetentionHours],
  );

  const connectToProject = useCallback(
    async (projectId: string): Promise<ConnectConversationResult> => {
      setConnectingProjectId(projectId);
      try {
        const record = await loadProjectRecord(projectId);
        if (!record) {
          return {
            ok: false,
            error: "No saved connection for this project. Please pair with it first.",
          };
        }

        let resolved;
        try {
          resolved = await probePairingHostWithFallback(record.qr, {
            maxAgeHours: settings.conversationRetentionHours,
          });
        } catch (err) {
          reportClientError("network", "connectToProject", err, "warn");
          setOnlineProjectIds((prev) => {
            if (!prev.has(projectId)) {
              return prev;
            }
            const next = new Set(prev);
            next.delete(projectId);
            return next;
          });
          return {
            ok: false,
            error: `Could not connect to "${record.projectName}". Make sure Brogrammer is running for this project.`,
          };
        }

        const isLegacy = record.projectId.startsWith(LEGACY_PROJECT_PREFIX);
        const idMismatch =
          !isLegacy &&
          Boolean(resolved.host.project_id) &&
          resolved.host.project_id !== record.projectId;
        const nameMismatch = isLegacy && resolved.host.project_name !== record.projectName;
        if (idMismatch || nameMismatch) {
          return {
            ok: false,
            error: `Brogrammer on this host is running "${resolved.host.project_name}", not "${record.projectName}".`,
          };
        }

        const nextRecord = buildProjectRecord(resolved.host, resolved.qr);
        await savePairing(resolved.qr);
        await saveProjectRecord(nextRecord);
        if (nextRecord.hostId) {
          await saveHostKey(nextRecord.hostId, resolved.qr.key);
        }
        await saveActiveProjectId(nextRecord.projectId);
        await saveActiveConversationId(null);

        setSavedProjects((prev) => upsertSavedProjectRecord(prev, nextRecord));
        setActiveProjectId(nextRecord.projectId);
        setOnlineProjectIds((prev) => {
          const next = new Set(prev);
          next.delete(record.projectId);
          next.add(nextRecord.projectId);
          return next;
        });

        const nextIndex = persistProjectSessionsToIndex(
          resolved.host.project_name,
          resolved.host.sessions,
          settings.conversationRetentionHours,
        );
        setSavedConversations(nextIndex);
        setBootError(null);
        setPaired({
          qr: resolved.qr,
          host: resolved.host,
          pairingConfirmed: false,
          initialConversationId: null,
          initialEntries: [],
        });
        return { ok: true };
      } catch (err) {
        reportClientError("storage", "connectToProject", err, "warn");
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : "Could not connect to the selected project.",
        };
      } finally {
        setConnectingProjectId(null);
      }
    },
    [settings.conversationRetentionHours],
  );

  const removeProject = useCallback(
    async (projectId: string) => {
      await removeProjectRecord(projectId);
      setSavedProjects((prev) => removeSavedProjectRecord(prev, projectId));
      setOnlineProjectIds((prev) => {
        if (!prev.has(projectId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(projectId);
        return next;
      });
      const currentKey = paired
        ? makeProjectKey(paired.host.project_name, paired.host.project_id)
        : null;
      if (activeProjectId === projectId || currentKey === projectId) {
        await clearPairing();
        setPaired(null);
        setActiveProjectId(null);
        setBootError(null);
      }
    },
    [activeProjectId, paired],
  );

  const getHostKeyByHostId = useCallback(async (hostId: string): Promise<string | null> => {
    return loadHostKeyByHostId(hostId);
  }, []);

  const applyVerifiedBeaconUpdate = useCallback(
    async (beacon: DiscoveryBeacon, verifiedQr: PairingQR) => {
      const current = await loadAllProjectRecords();
      const result = applyVerifiedBeaconIpUpdate(current, beacon, verifiedQr);
      if (!result.updated) {
        return;
      }
      await saveProjectRecord(result.updated);
      setSavedProjects(result.records);
      const updatedId = result.updated.projectId;
      setOnlineProjectIds((prev) => {
        if (prev.has(updatedId)) {
          return prev;
        }
        const next = new Set(prev);
        next.add(updatedId);
        return next;
      });
    },
    [],
  );

  const markDiscoveredProjectIds = useCallback(
    (projectIds: readonly string[]) => {
      setOnlineProjectIds(() => {
        const next = new Set<string>();
        for (const id of projectIds) {
          const trimmed = id.trim();
          if (trimmed) {
            next.add(trimmed);
          }
        }
        if (paired) {
          next.add(makeProjectKey(paired.host.project_name, paired.host.project_id));
        }
        return next;
      });
    },
    [paired],
  );

  const handleUnpair = useCallback(async () => {
    await clearPairing();
    setSavedConversations(safeLoadIndex(settings.conversationRetentionHours));
    setPaired(null);
    setActiveProjectId(null);
    setBootError(null);
  }, [settings.conversationRetentionHours]);

  const handleClearSavedHistory = useCallback(async () => {
    try {
      clearAllConversationCache();
    } catch (err) {
      reportClientError("storage", "clearAllConversationCache", err, "warn");
    }
    try {
      await clearProjectPairings();
    } catch (err) {
      reportClientError("storage", "clearProjectPairings", err, "warn");
    }
    setSavedConversations([]);
    setSavedProjects([]);
    setOnlineProjectIds(new Set());
  }, []);

  const clearBootError = useCallback(() => {
    setBootError(null);
  }, []);

  const handleSaveSettings = useCallback(async (next: AppSettings) => {
    try {
      const saved = await saveSettings(next);
      setSettings(saved);
      setSettingsLoadError(null);
      setSavedConversations((prev) =>
        filterSavedByRetention(prev, saved.conversationRetentionHours),
      );
    } catch (err) {
      reportClientError("storage", "saveSettings", err);
      throw err;
    }
  }, []);

  return {
    booting,
    paired,
    bootError,
    settings,
    settingsLoadError,
    autoStartListening: paired
      ? shouldAutoStartListening(paired.pairingConfirmed, settings)
      : false,
    savedConversations,
    connectingConversationId,
    savedProjects,
    activeProjectId,
    onlineProjectIds,
    connectingProjectId,
    clearBootError,
    handlePaired,
    handleUnpair,
    handleSaveSettings,
    syncSavedConversations,
    connectToConversation,
    connectToProject,
    removeProject,
    getHostKeyByHostId,
    applyVerifiedBeaconUpdate,
    markDiscoveredProjectIds,
    refreshOnlineProjects,
    handleClearSavedHistory,
  };
}
