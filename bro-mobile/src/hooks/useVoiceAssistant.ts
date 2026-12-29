import { useCallback, useEffect, useRef, useState } from "react";
import {
  type VoiceActiveModal,
  type VoiceConfirmTarget,
  type VoiceConfirmationDecision,
  type VoiceModalTarget,
} from "../constants/voiceAgentRules";
import {
  buildDirectReadAloudText,
  buildTerminalTurnSummaryInput,
  speakCompletedEntry,
  speakCompletedTerminalTurn,
} from "../services/voice/replyReadback";
import {
  LIVE_POLISH_HARD_TIMEOUT_MS,
  LIVE_SILENCE_AUTO_SEND_MS,
  LIVE_SPECULATIVE_POLISH_DELAY_MS,
  POLISH_BATCH_MAX_CHARS,
  POLISH_BATCH_MIN_CHARS,
  TERMINAL_READBACK_SETTLE_MS,
  TTS_ECHO_TAIL_MS,
  buildLiveDraftPreview,
  cleanSpokenTranscript,
  computeRemainingPolishTimeoutMs,
  isLikelyTtsEcho,
  mergePolishedDraft,
  needsLiveLlmPolish,
  resolveDeterministicLiveVoice,
  resolveStreamingPolishPreview,
  selectNextPolishBatch,
  shouldArmLiveSilenceTimer,
  type LiveSendMode,
  type LiveVoiceResult,
  type ParseLiveVoiceResult,
} from "../services/voice/speechCleaner";
import type { AppSettings } from "../services/core/settings";
import { EchoGuardedSpeaker } from "../services/voice/speechCue";
import {
  isNativeSttAvailable,
  type OfflinePackInstallResult,
  type SttTranscriptionResult,
} from "../services/speech/stt";
import { validateCommand } from "../services/ui/validation";
import {
  ACTION_BANNER_AUTO_CLEAR_MS,
  resolveAutoListenDecision,
  resolveLiveCancelAction,
  resolveLiveRightButtonMode,
  resolveMicTapDecision,
  type LiveCancelAction,
  type LiveRightButtonMode,
} from "../services/voice/voiceMicGate";
import { reportClientError, reportClientLog } from "../services/core/clientLogger";
import { tryFastRouteConfirmation } from "../services/voice/voiceFastRouter";
import {
  VOICE_CUES,
  applyConfirmationDecision,
  confirmSendManually,
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
  type VoiceConfirmEffect,
  type VoiceStateSnapshot,
} from "../services/voice/voiceSignals";
import type {
  AgentMode,
  CommandMode,
  TerminalChatState,
  TerminalProvider,
} from "../types/protocol";
import type { FeedEntry, UseBrogrammerSessionResult } from "./useBrogrammerSession";
import type { UseLocalModelManagerResult } from "./useLocalModelManager";
import { useVoiceRecorder, type RecorderStatus } from "./useVoiceRecorder";

export interface UseVoiceAssistantOptions {
  projectName: string;
  session: UseBrogrammerSessionResult;
  settings: AppSettings;
  autoStartListening: boolean;
  localModels: UseLocalModelManagerResult;
  activeModal: VoiceActiveModal;
  mode: CommandMode;
  setMode: (next: CommandMode) => void;
  agentMode: AgentMode;
  setAgentMode: (next: AgentMode) => void;
  draft: string;
  setDraft: (next: string) => void;
  onOpenModal: (modal: VoiceModalTarget) => void;
  onCloseModal: () => void;
  onEndSession: () => void;
  activeTabId: string | null;
  activeProvider: TerminalProvider;
  activeChatState: TerminalChatState | null;
  onSendToActiveTab: (text: string) => boolean;
  onCancelActiveTab: () => boolean;
  onSaveLiveSendMode?: (next: LiveSendMode) => void;
}

export interface UseVoiceAssistantResult {
  voiceFlow: VoiceStateSnapshot;
  liveSessionActive: boolean;
  isListening: boolean;
  isPaused: boolean;
  isHoldRecording: boolean;
  isSpeechActive: boolean;
  isRestructuring: boolean;
  isPolishing: boolean;
  streamingPolishDraft: string | null;
  interimTranscript: string;
  speakerMuted: boolean;
  speaking: boolean;
  speakingEntryId: string | null;
  voiceNotice: string | null;
  modelLoadError: string | null;
  recorderStatus: RecorderStatus;
  recorderError: string | null;
  offlinePackMissing: boolean;
  offlinePackReason: "unsupported" | "pack_missing" | null;
  offlinePackStatus: string | null;
  micPill: ReturnType<typeof getMicStatusPill>;
  liveCancelAction: LiveCancelAction;
  liveSendMode: LiveSendMode;
  liveRightButtonMode: LiveRightButtonMode;
  handleManualDraftChange: (nextDraft: string) => void;
  handleEditLiveDraft: (nextDraft: string) => void;
  handleSendLiveDraft: () => void;
  handleToggleLiveSendMode: () => void;
  handleToggleLivePause: () => void;
  handleStartHoldRecording: () => void;
  handleReleaseHoldRecording: () => void;
  handleModeChange: (nextMode: CommandMode) => void;
  handleToggleMic: () => void;
  startLiveSession: () => void;
  endLiveSession: () => void;
  handleCancelConfirmation: () => void;
  handleToggleMute: () => void;
  handleInstallOfflineSpeechPack: () => Promise<OfflinePackInstallResult>;
  handleReadAloudEntry: (entry: FeedEntry) => void;
  handleStopReadAloud: () => void;
  handleInterruptTalkback: () => void;
  handleCancelLiveCommand: () => void;
  loadPromptIntoDraft: (text: string, targetMode: CommandMode) => void;
  prepareStartPlanDraft: () => void;
  resetAfterCommandSend: () => void;
  stopVoiceResources: () => void;
}

/**
 * Orchestrate continuous Native OS Offline STT, lazy-loaded `llama.rn` action &
 * confirmation inference, centralized `voiceAppActions` execution, and local TTS readback.
 */
export function useVoiceAssistant({
  session,
  settings,
  autoStartListening,
  localModels,
  mode,
  setMode,
  agentMode,
  draft,
  setDraft,
  onOpenModal,
  onEndSession,
  activeTabId,
  activeProvider,
  activeChatState,
  onSendToActiveTab,
  onCancelActiveTab,
  onSaveLiveSendMode,
}: UseVoiceAssistantOptions): UseVoiceAssistantResult {
  const [voiceFlow, setVoiceFlow] = useState(() => createVoiceState("shell"));
  const [liveSessionActive, setLiveSessionActive] = useState(false);
  const [liveSendMode, setLiveSendMode] = useState<LiveSendMode>(settings.liveSendMode);
  const [isHoldRecording, setIsHoldRecording] = useState(false);
  const [isRestructuring, setIsRestructuring] = useState(false);
  const [isRollingPolishing, setIsRollingPolishing] = useState(false);
  const [streamingPolishDraft, setStreamingPolishDraft] = useState<string | null>(null);
  const [failedAutoSendDraft, setFailedAutoSendDraft] = useState<string | null>(null);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingEntryId, setSpeakingEntryId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [modelLoadError, setModelLoadError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const voiceFlowRef = useRef(voiceFlow);
  voiceFlowRef.current = voiceFlow;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const setDraftRef = useRef(setDraft);
  setDraftRef.current = setDraft;
  const liveSessionActiveRef = useRef(liveSessionActive);
  liveSessionActiveRef.current = liveSessionActive;
  const liveSendModeRef = useRef(liveSendMode);
  liveSendModeRef.current = liveSendMode;
  const isHoldRecordingRef = useRef(isHoldRecording);
  isHoldRecordingRef.current = isHoldRecording;
  const wasPausedBeforeHoldRef = useRef(false);
  const holdResumePromiseRef = useRef<Promise<void> | null>(null);
  const polishWindowRef = useRef<{
    rawDraft: string;
    polishedPrefix: string;
    consumedLen: number;
    inFlight: boolean;
    inFlightPromise: Promise<void> | null;
    epoch: number;
  }>({
    rawDraft: "",
    polishedPrefix: "",
    consumedLen: 0,
    inFlight: false,
    inFlightPromise: null,
    epoch: 0,
  });
  const onSaveLiveSendModeRef = useRef(onSaveLiveSendMode);
  onSaveLiveSendModeRef.current = onSaveLiveSendMode;
  const isRestructuringRef = useRef(isRestructuring);
  isRestructuringRef.current = isRestructuring;
  const flushEpochRef = useRef(0);
  const agentModeRef = useRef(agentMode);
  agentModeRef.current = agentMode;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const localModelsRef = useRef(localModels);
  localModelsRef.current = localModels;
  const activeProviderRef = useRef(activeProvider);
  activeProviderRef.current = activeProvider;
  const activeChatStateRef = useRef(activeChatState);
  activeChatStateRef.current = activeChatState;
  const onSendToActiveTabRef = useRef(onSendToActiveTab);
  onSendToActiveTabRef.current = onSendToActiveTab;
  const onCancelActiveTabRef = useRef(onCancelActiveTab);
  onCancelActiveTabRef.current = onCancelActiveTab;

  const speakerRef = useRef<EchoGuardedSpeaker | null>(null);
  const lastSpokenRef = useRef<{ text: string; endedAt: number }>({
    text: "",
    endedAt: 0,
  });
  const draftMinConfidenceRef = useRef<number>(-1);
  const speculativePolishRef = useRef<{
    draft: string;
    startedAt: number;
    promise: Promise<ParseLiveVoiceResult | null>;
    settled: boolean;
    result: ParseLiveVoiceResult | null;
  } | null>(null);
  const autoStartedRef = useRef(false);

  const cancelSpeculativePolish = useCallback(() => {
    const active = speculativePolishRef.current;
    if (!active) {
      return;
    }
    speculativePolishRef.current = null;
    if (!active.settled) {
      const engine = localModelsRef.current.llmEngine;
      if (typeof engine.cancelActive === "function") {
        void engine.cancelActive();
      }
    }
  }, []);

  const resetPolishWindow = useCallback(
    (seedText = "") => {
      const win = polishWindowRef.current;
      win.epoch += 1;
      const shouldCancelActive = win.inFlight;
      win.rawDraft = seedText;
      win.polishedPrefix = seedText;
      win.consumedLen = seedText.length;
      win.inFlight = false;
      win.inFlightPromise = null;
      if (shouldCancelActive) {
        const engine = localModelsRef.current.llmEngine;
        if (typeof engine.cancelActive === "function") {
          void engine.cancelActive();
        }
      }
      setIsRollingPolishing(false);
      setStreamingPolishDraft(null);
      cancelSpeculativePolish();
    },
    [cancelSpeculativePolish],
  );

  const pumpRollingPolishBatch = useCallback(() => {
    const win = polishWindowRef.current;
    if (!mountedRef.current || !liveSessionActiveRef.current || win.inFlight) {
      return;
    }
    if (recorderRef.current.isPaused && !isHoldRecordingRef.current) {
      return;
    }
    if (liveSendModeRef.current === "safe" && !isHoldRecordingRef.current) {
      return;
    }
    const lm = localModelsRef.current;
    const engine = lm.llmEngine;
    const engineReady =
      lm.nativeAvailable && Boolean(lm.activeModelId) && engine.getStatus() === "ready";
    const engineBusy = typeof engine.isBusy === "function" && engine.isBusy();
    if (!engineReady || engineBusy) {
      return;
    }

    const batch = selectNextPolishBatch(win.rawDraft, win.consumedLen, {
      minChars: POLISH_BATCH_MIN_CHARS,
      maxChars: POLISH_BATCH_MAX_CHARS,
      flush: false,
    });
    if (!batch) {
      return;
    }

    const batchEpoch = win.epoch;
    win.inFlight = true;
    setIsRollingPolishing(true);
    const polishInput = {
      input: batch.text,
      draft: "",
      provider: activeProviderRef.current,
      contextFiles: sessionRef.current.contextFiles,
    };

    const task = (async () => {
      let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        const timeoutSentinel = Symbol("batch_timeout");
        const polishPromise =
          typeof engine.polishLiveTranscript === "function"
            ? engine.polishLiveTranscript(polishInput, {
                onToken: (accumulated) => {
                  if (!mountedRef.current || win.epoch !== batchEpoch) {
                    return;
                  }
                  const preview = resolveStreamingPolishPreview(accumulated, batch.text);
                  if (preview) {
                    const nextPrefix = mergePolishedDraft(win.polishedPrefix, preview, 0);
                    setStreamingPolishDraft(
                      mergePolishedDraft(nextPrefix, win.rawDraft, batch.nextConsumedLen),
                    );
                  }
                },
              })
            : engine.inferLiveVoice(polishInput);
        const raced = await Promise.race([
          polishPromise.catch((err) => {
            reportClientError("llm", "rollingPolishBatch", err, "warn");
            return null;
          }),
          new Promise<typeof timeoutSentinel>((resolve) => {
            timeoutTimer = setTimeout(
              () => resolve(timeoutSentinel),
              LIVE_POLISH_HARD_TIMEOUT_MS,
            );
          }),
        ]);

        if (!mountedRef.current || win.epoch !== batchEpoch) {
          return;
        }

        let chunkText = batch.text;
        if (raced === timeoutSentinel) {
          if (typeof engine.cancelActive === "function") {
            void engine.cancelActive();
          }
          reportClientLog("warn", "llm", "Rolling polish batch timed out — kept raw chunk");
        } else if (raced && raced.ok) {
          // Never wipe dictated text on a false NOOP during rolling polish.
          if (raced.result.intent === "no_op") {
            chunkText = batch.text;
          } else if (raced.result.output.trim()) {
            chunkText = raced.result.output.trim();
          }
        }

        win.polishedPrefix = mergePolishedDraft(win.polishedPrefix, chunkText, 0);
        win.consumedLen = batch.nextConsumedLen;
        const merged = mergePolishedDraft(win.polishedPrefix, win.rawDraft, win.consumedLen);
        setStreamingPolishDraft(null);
        setDraftRef.current(merged);
        setVoiceFlow((prev) => ({ ...prev, draft: merged }));
      } finally {
        if (timeoutTimer !== null) {
          clearTimeout(timeoutTimer);
        }
        if (win.epoch === batchEpoch) {
          win.inFlight = false;
          win.inFlightPromise = null;
          if (mountedRef.current) {
            setIsRollingPolishing(false);
            setStreamingPolishDraft(null);
          }
          pumpRollingPolishBatch();
        }
      }
    })();

    win.inFlightPromise = task;
  }, []);
  const mountedRef = useRef(true);
  const spokenTaskIdsRef = useRef<Set<string>>(new Set());
  const spokenTurnsByTabRef = useRef<Record<string, Set<string>>>({});
  const seededTabsRef = useRef<Set<string>>(new Set());
  const readbackCandidateRef = useRef<
    import("../types/protocol").ChatTurnEntry | null
  >(null);

  const getActiveOrRecentSpokenText = useCallback((): string => {
    const speaker = speakerRef.current;
    if (speaker?.isSpeaking) {
      return speaker.currentSpokenText || lastSpokenRef.current.text;
    }
    const { text, endedAt } = lastSpokenRef.current;
    if (text && endedAt > 0 && Date.now() - endedAt <= TTS_ECHO_TAIL_MS) {
      return text;
    }
    return "";
  }, []);

  const warmLocalLlmInBackground = useCallback((source: string) => {
    const lm = localModelsRef.current;
    if (!lm.nativeAvailable || !lm.activeModelId) {
      return;
    }
    void lm.ensureRuntimeLoaded().catch((err) => {
      reportClientError("voice", source, err, "warn");
      if (mountedRef.current) {
        setModelLoadError(
          err instanceof Error ? err.message : "Could not load local AI model.",
        );
      }
    });
  }, []);

  useEffect(() => {
    setLiveSendMode(settings.liveSendMode);
  }, [settings.liveSendMode]);

  const handleManualDraftChange = useCallback(
    (nextDraft: string) => {
      const cleared = nextDraft.trim().length === 0;
      if (!cleared && recorderRef.current?.isListening) {
        void recorderRef.current.pause();
      }
      isRestructuringRef.current = false;
      setIsRestructuring(false);
      resetPolishWindow(nextDraft);
      draftMinConfidenceRef.current = -1;
      setFailedAutoSendDraft(null);
      setDraftRef.current(nextDraft);
      setVoiceFlow((prev) => ({
        ...prev,
        draft: nextDraft,
        flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
        confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
      }));
    },
    [resetPolishWindow],
  );

  const handleEditLiveDraft = useCallback(
    (nextDraft: string) => {
      isRestructuringRef.current = false;
      setIsRestructuring(false);
      resetPolishWindow(nextDraft);
      draftMinConfidenceRef.current = -1;
      setFailedAutoSendDraft(null);
      setDraftRef.current(nextDraft);
      setVoiceFlow((prev) => ({
        ...prev,
        draft: nextDraft,
        flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
        confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
      }));
    },
    [resetPolishWindow],
  );

  const handleToggleLiveSendMode = useCallback(() => {
    const next: LiveSendMode = liveSendModeRef.current === "auto" ? "safe" : "auto";
    liveSendModeRef.current = next;
    setLiveSendMode(next);
    if (next === "safe") {
      cancelSpeculativePolish();
    } else {
      pumpRollingPolishBatch();
    }
    onSaveLiveSendModeRef.current?.(next);
    setVoiceNotice(
      next === "safe"
        ? "Safe mode — edit prompt or tap Send"
        : "Auto-send mode — sends after pause",
    );
  }, [cancelSpeculativePolish, pumpRollingPolishBatch]);

  const handleSendLiveDraft = useCallback(() => {
    const rawInterim = visibleInterimTranscriptRef.current;
    const preview = buildLiveDraftPreview(
      draftRef.current,
      rawInterim,
      sessionRef.current.contextFiles,
    );
    const finalText = preview.full.trim();
    if (!finalText) {
      return;
    }
    flushEpochRef.current += 1;
    isRestructuringRef.current = false;
    setIsRestructuring(false);
    const sent = onSendToActiveTabRef.current(finalText);
    if (sent) {
      resetPolishWindow("");
      setDraftRef.current("");
      setVoiceFlow((prev) => ({ ...prev, draft: "" }));
      draftMinConfidenceRef.current = -1;
      setFailedAutoSendDraft(null);
      if (rawInterim.trim() && liveSessionActiveRef.current) {
        recorderRef.current.setPausedForProcessing(true);
        recorderRef.current.setPausedForProcessing(false);
      }
      setVoiceNotice("Sent to active session.");
    } else {
      resetPolishWindow(finalText);
      setDraftRef.current(finalText);
      setVoiceFlow((prev) => ({ ...prev, draft: finalText }));
      setFailedAutoSendDraft(finalText);
      setVoiceNotice("Could not send — check connection or active tab.");
    }
  }, [resetPolishWindow]);

  const handleModeChange = useCallback(
    (nextMode: CommandMode) => {
      setMode(nextMode);
      setVoiceFlow((prev) => ({
        ...prev,
        mode: nextMode,
      }));
    },
    [setMode],
  );

  const applyConfirmEffects = useCallback(
    (effects: readonly VoiceConfirmEffect[]) => {
      for (const effect of effects) {
        if (effect.type === "dispatch_command") {
          if (sessionRef.current.activeTaskId !== null) {
            setDraftRef.current(effect.text);
            setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
            setVoiceNotice(VOICE_CUES.taskAlreadyRunning);
            continue;
          }
          const check = validateCommand(effect.text, effect.mode);
          if (!check.valid) {
            setDraftRef.current(effect.text);
            setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
            setVoiceNotice(check.error ?? "Command failed validation.");
          } else {
            const sent = sessionRef.current.sendCommand(
              check.cleaned,
              effect.mode,
              agentModeRef.current,
            );
            if (!sent) {
              setDraftRef.current(effect.text);
              setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
              setVoiceNotice("Not connected to laptop host. Draft kept.");
            } else {
              setDraftRef.current("");
              setVoiceNotice(null);
            }
          }
        } else if (effect.type === "end_session_now") {
          void speakerRef.current?.dispose();
          void recorderRef.current.stop();
          onEndSession();
        }
      }
    },
    [onEndSession],
  );

  const endLiveSession = useCallback(() => {
    flushEpochRef.current += 1;
    isRestructuringRef.current = false;
    setIsRestructuring(false);
    isHoldRecordingRef.current = false;
    setIsHoldRecording(false);
    wasPausedBeforeHoldRef.current = false;
    holdResumePromiseRef.current = null;
    resetPolishWindow("");
    draftMinConfidenceRef.current = -1;
    setFailedAutoSendDraft(null);
    liveSessionActiveRef.current = false;
    setLiveSessionActive(false);
    setVoiceNotice(null);
    void speakerRef.current?.interrupt();
    void recorderRef.current.stop();
  }, [resetPolishWindow]);

  const flushLiveDraftForSend = useCallback(
    async (
      candidateDraft: string,
      options?: { forcePolish?: boolean; sendAfterPolish?: boolean },
    ) => {
      const forcePolish = options?.forcePolish === true;
      const sendAfterPolish = options?.sendAfterPolish ?? true;
      const pending = candidateDraft.trim();
      if (!pending || !liveSessionActiveRef.current || isRestructuringRef.current) {
        return;
      }

      const sendDraftImmediately = (text: string) => {
        const sent = onSendToActiveTabRef.current(text);
        if (sent) {
          resetPolishWindow("");
          setDraftRef.current("");
          setVoiceFlow((prev) => ({ ...prev, draft: "" }));
          draftMinConfidenceRef.current = -1;
          setFailedAutoSendDraft(null);
          setVoiceNotice("Sent to active session.");
        } else {
          resetPolishWindow(text);
          setDraftRef.current(text);
          setVoiceFlow((prev) => ({ ...prev, draft: text }));
          setFailedAutoSendDraft(text);
          setVoiceNotice("Could not send — check connection or active tab.");
        }
      };

      const finishWithoutSend = (text: string) => {
        resetPolishWindow(text);
        setDraftRef.current(text);
        setVoiceFlow((prev) => ({ ...prev, draft: text }));
        draftMinConfidenceRef.current = -1;
        setFailedAutoSendDraft(null);
        setVoiceNotice("Polished — edit or tap Send.");
      };

      const win = polishWindowRef.current;
      if (win.inFlightPromise) {
        let waitTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            win.inFlightPromise,
            new Promise<void>((resolve) => {
              waitTimer = setTimeout(() => {
                const engine = localModelsRef.current.llmEngine;
                if (typeof engine.cancelActive === "function") {
                  void engine.cancelActive();
                }
                resolve();
              }, LIVE_POLISH_HARD_TIMEOUT_MS);
            }),
          ]);
        } finally {
          if (waitTimer !== null) {
            clearTimeout(waitTimer);
          }
        }
        if (!mountedRef.current || !liveSessionActiveRef.current) {
          return;
        }
      }

      const hasRollingState = win.rawDraft.trim().length > 0;
      const tailBatch = hasRollingState
        ? selectNextPolishBatch(win.rawDraft, win.consumedLen, {
            maxChars: POLISH_BATCH_MAX_CHARS,
            flush: true,
          })
        : null;
      const currentMerged = hasRollingState
        ? mergePolishedDraft(win.polishedPrefix, win.rawDraft, win.consumedLen)
        : pending;
      const polishTarget = tailBatch ? tailBatch.text : currentMerged;

      const shouldPolish =
        Boolean(polishTarget) &&
        (forcePolish
          ? polishTarget.length <= POLISH_BATCH_MAX_CHARS
          : needsLiveLlmPolish({
              text: polishTarget,
              minConfidence: draftMinConfidenceRef.current,
              provider: activeProviderRef.current,
            }));

      if (!shouldPolish) {
        cancelSpeculativePolish();
        reportClientLog("info", "voice", "Live voice fast-send (0ms)");
        if (sendAfterPolish) {
          sendDraftImmediately(currentMerged);
        } else {
          finishWithoutSend(currentMerged);
        }
        return;
      }

      const claimedSpec =
        !hasRollingState && speculativePolishRef.current?.draft === polishTarget
          ? speculativePolishRef.current
          : null;
      speculativePolishRef.current = null;

      if (claimedSpec?.settled && claimedSpec.result?.ok) {
        const specResult = claimedSpec.result.result;
        reportClientLog("info", "llm", "Live voice speculative polish hit (0ms)");
        if (specResult.intent === "no_op") {
          resetPolishWindow("");
          setDraftRef.current("");
          setVoiceFlow((prev) => ({ ...prev, draft: "" }));
          draftMinConfidenceRef.current = -1;
          setFailedAutoSendDraft(null);
          setVoiceNotice("Ignored background speech.");
          return;
        }
        const finalText = (specResult.output || currentMerged).trim();
        if (!finalText) {
          resetPolishWindow("");
          setDraftRef.current("");
          setVoiceFlow((prev) => ({ ...prev, draft: "" }));
          draftMinConfidenceRef.current = -1;
          setFailedAutoSendDraft(null);
          return;
        }
        if (sendAfterPolish) {
          setDraftRef.current(finalText);
          sendDraftImmediately(finalText);
        } else {
          finishWithoutSend(finalText);
        }
        return;
      }

      const lm = localModelsRef.current;
      const engine = lm.llmEngine;
      if (!claimedSpec) {
        const hasConfiguredModel = lm.nativeAvailable && Boolean(lm.activeModelId);
        const engineReady = hasConfiguredModel && engine.getStatus() === "ready";
        const engineBusy = typeof engine.isBusy === "function" && engine.isBusy();
        if (!engineReady || engineBusy) {
          if (hasConfiguredModel && engine.getStatus() === "unloaded") {
            warmLocalLlmInBackground("flushLiveDraftForSend.warmLlm");
          }
          reportClientLog(
            "info",
            "voice",
            engineBusy
              ? "Live voice fast-send (LLM busy)"
              : "Live voice fast-send (LLM not ready)",
          );
          if (sendAfterPolish) {
            sendDraftImmediately(currentMerged);
          } else {
            finishWithoutSend(currentMerged);
          }
          return;
        }
      }

      const remainingMs = computeRemainingPolishTimeoutMs(
        claimedSpec ? claimedSpec.startedAt : null,
        Date.now(),
        LIVE_POLISH_HARD_TIMEOUT_MS,
      );
      if (remainingMs <= 0) {
        if (typeof engine.cancelActive === "function") {
          void engine.cancelActive();
        }
        reportClientLog(
          "warn",
          "llm",
          "Live voice polish timed out — sending cleaned draft",
        );
        if (sendAfterPolish) {
          sendDraftImmediately(currentMerged);
        } else {
          finishWithoutSend(currentMerged);
        }
        return;
      }

      const epoch = ++flushEpochRef.current;
      isRestructuringRef.current = true;
      setIsRestructuring(true);
      let stoppedListening = false;
      recorderRef.current.setPausedForProcessing(true);

      const combinePolished = (chunk: string): string => {
        if (!hasRollingState || !tailBatch) {
          return chunk.trim();
        }
        const nextPrefix = mergePolishedDraft(win.polishedPrefix, chunk, 0);
        return mergePolishedDraft(nextPrefix, win.rawDraft, tailBatch.nextConsumedLen);
      };

      try {
        const startedAt = Date.now();
        let liveResult: LiveVoiceResult = { intent: "send", output: polishTarget };

        let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          let polishPromise: Promise<ParseLiveVoiceResult | null>;
          if (claimedSpec) {
            polishPromise = claimedSpec.promise;
          } else {
            const polishInput = {
              input: polishTarget,
              draft: "",
              provider: activeProviderRef.current,
              contextFiles: sessionRef.current.contextFiles,
            };
            const basePromise =
              typeof engine.polishLiveTranscript === "function"
                ? engine.polishLiveTranscript(polishInput, {
                    onToken: (accumulated) => {
                      if (
                        !mountedRef.current ||
                        !liveSessionActiveRef.current ||
                        flushEpochRef.current !== epoch
                      ) {
                        return;
                      }
                      const preview = resolveStreamingPolishPreview(
                        accumulated,
                        polishTarget,
                      );
                      if (preview) {
                        setStreamingPolishDraft(combinePolished(preview));
                      }
                    },
                  })
                : engine.inferLiveVoice(polishInput);
            polishPromise = basePromise.catch((err) => {
              reportClientError("llm", "polishLiveTranscript", err, "warn");
              return null;
            });
          }

          const timeoutSentinel = Symbol("polish_timeout");
          const raced = await Promise.race([
            polishPromise,
            new Promise<typeof timeoutSentinel>((resolve) => {
              timeoutTimer = setTimeout(
                () => resolve(timeoutSentinel),
                remainingMs,
              );
            }),
          ]);
          if (
            !mountedRef.current ||
            !liveSessionActiveRef.current ||
            flushEpochRef.current !== epoch
          ) {
            return;
          }
          if (raced === timeoutSentinel) {
            reportClientLog(
              "warn",
              "llm",
              "Live voice polish timed out — sending cleaned draft",
            );
            if (typeof engine.cancelActive === "function") {
              void engine.cancelActive();
            }
          } else if (raced && raced.ok) {
            liveResult = raced.result;
            reportClientLog(
              "info",
              "llm",
              `Live voice polish (${Date.now() - startedAt}ms): ${raced.result.intent}`,
            );
          } else if (raced && !raced.ok) {
            reportClientLog(
              "warn",
              "llm",
              `Live voice parse fallback: ${raced.error}`,
            );
          }
        } catch (err) {
          reportClientError("llm", "polishLiveTranscript", err, "warn");
        } finally {
          if (timeoutTimer !== null) {
            clearTimeout(timeoutTimer);
          }
        }

        if (
          !mountedRef.current ||
          !liveSessionActiveRef.current ||
          flushEpochRef.current !== epoch
        ) {
          return;
        }

        switch (liveResult.intent) {
          case "no_op":
            if (
              forcePolish ||
              (hasRollingState && win.polishedPrefix.trim().length > 0)
            ) {
              const kept = combinePolished(polishTarget);
              if (sendAfterPolish) {
                sendDraftImmediately(kept);
              } else {
                finishWithoutSend(kept);
              }
              return;
            }
            resetPolishWindow("");
            setDraftRef.current("");
            setVoiceFlow((prev) => ({ ...prev, draft: "" }));
            draftMinConfidenceRef.current = -1;
            setFailedAutoSendDraft(null);
            setVoiceNotice("Ignored background speech.");
            return;
          case "clear":
            resetPolishWindow("");
            setDraftRef.current("");
            setVoiceFlow((prev) => ({ ...prev, draft: "" }));
            draftMinConfidenceRef.current = -1;
            setFailedAutoSendDraft(null);
            setVoiceNotice("Draft cleared.");
            return;
          case "cancel": {
            resetPolishWindow("");
            setDraftRef.current("");
            setVoiceFlow((prev) => ({ ...prev, draft: "" }));
            draftMinConfidenceRef.current = -1;
            setFailedAutoSendDraft(null);
            const ok = onCancelActiveTabRef.current();
            setVoiceNotice(ok ? "Sent Ctrl+C to cancel." : "No active tab to cancel.");
            return;
          }
          case "stop_live":
            stoppedListening = true;
            endLiveSession();
            setVoiceNotice("Live voice ended.");
            return;
          case "send":
          case "draft": {
            const finalText = combinePolished(liveResult.output || polishTarget);
            if (!finalText) {
              resetPolishWindow("");
              setDraftRef.current("");
              setVoiceFlow((prev) => ({ ...prev, draft: "" }));
              draftMinConfidenceRef.current = -1;
              setFailedAutoSendDraft(null);
              return;
            }
            if (sendAfterPolish) {
              setDraftRef.current(finalText);
              sendDraftImmediately(finalText);
            } else {
              finishWithoutSend(finalText);
            }
            return;
          }
        }
      } catch (err) {
        reportClientError("llm", "flushLiveDraftForSend", err);
        if (mountedRef.current && flushEpochRef.current === epoch) {
          setVoiceNotice(
            err instanceof Error ? err.message : "Local voice inference failed.",
          );
        }
      } finally {
        if (flushEpochRef.current === epoch) {
          isRestructuringRef.current = false;
          setIsRestructuring(false);
          if (mountedRef.current) {
            setStreamingPolishDraft(null);
          }
        }
        if (
          !stoppedListening &&
          liveSessionActiveRef.current &&
          mountedRef.current
        ) {
          recorderRef.current.setPausedForProcessing(false);
        }
      }
    },
    [cancelSpeculativePolish, endLiveSession, resetPolishWindow, warmLocalLlmInBackground],
  );
  const flushLiveDraftForSendRef = useRef(flushLiveDraftForSend);
  flushLiveDraftForSendRef.current = flushLiveDraftForSend;

  const handleToggleLivePause = useCallback(() => {
    if (!liveSessionActiveRef.current || isHoldRecordingRef.current) {
      return;
    }
    if (recorderRef.current.isPaused) {
      void recorderRef.current.resume().then((resumed) => {
        if (resumed && mountedRef.current) {
          setVoiceNotice("Resumed listening.");
          pumpRollingPolishBatch();
        }
      });
    } else {
      cancelSpeculativePolish();
      void recorderRef.current.pause().then((paused) => {
        if (paused && mountedRef.current) {
          setVoiceNotice("Paused — tap orb to resume or hold to talk.");
        }
      });
    }
  }, [cancelSpeculativePolish, pumpRollingPolishBatch]);

  const handleStartHoldRecording = useCallback(() => {
    if (!liveSessionActiveRef.current || isHoldRecordingRef.current) {
      return;
    }
    wasPausedBeforeHoldRef.current = recorderRef.current.isPaused;
    isHoldRecordingRef.current = true;
    setIsHoldRecording(true);
    if (speakerRef.current?.isSpeaking) {
      setSpeakingEntryId(null);
      void speakerRef.current.interrupt({ flushMic: true });
    }
    if (recorderRef.current.isPaused) {
      const resumeTask = recorderRef.current
        .resume()
        .then(() => undefined)
        .catch((err) => {
          reportClientError("stt", "holdResume", err, "warn");
        });
      holdResumePromiseRef.current = resumeTask;
      void resumeTask.finally(() => {
        if (holdResumePromiseRef.current === resumeTask) {
          holdResumePromiseRef.current = null;
        }
      });
    }
  }, []);

  const handleReleaseHoldRecording = useCallback(() => {
    if (!isHoldRecordingRef.current) {
      return;
    }
    isHoldRecordingRef.current = false;
    setIsHoldRecording(false);
    const shouldRestorePause = wasPausedBeforeHoldRef.current;
    wasPausedBeforeHoldRef.current = false;
    const rawInterim = visibleInterimTranscriptRef.current;
    const cleanedInterim = cleanSpokenTranscript(
      rawInterim,
      sessionRef.current.contextFiles,
    );
    const win = polishWindowRef.current;
    if (cleanedInterim) {
      win.rawDraft = win.rawDraft.trim()
        ? `${win.rawDraft.trim()} ${cleanedInterim}`
        : cleanedInterim;
      const merged = mergePolishedDraft(win.polishedPrefix, win.rawDraft, win.consumedLen);
      setDraftRef.current(merged);
      setVoiceFlow((prev) => ({ ...prev, draft: merged }));
    }
    if (rawInterim.trim() && liveSessionActiveRef.current) {
      recorderRef.current.setPausedForProcessing(true);
    }

    const pendingResume = holdResumePromiseRef.current;
    void (async () => {
      if (pendingResume) {
        await pendingResume;
      }
      const combined = mergePolishedDraft(win.polishedPrefix, win.rawDraft, win.consumedLen);
      if (combined.trim() && liveSessionActiveRef.current) {
        await flushLiveDraftForSend(combined, {
          forcePolish: true,
          sendAfterPolish: liveSendModeRef.current === "auto",
        });
      }
      if (!mountedRef.current || !liveSessionActiveRef.current) {
        return;
      }
      if (shouldRestorePause) {
        await recorderRef.current.pause();
      } else {
        recorderRef.current.setPausedForProcessing(false);
      }
    })();
  }, [flushLiveDraftForSend]);

  const handleVoiceUtterance = useCallback(
    async (result: SttTranscriptionResult) => {
      const current = voiceFlowRef.current;

      if (
        current.flowState === "confirm_send" ||
        current.flowState === "confirm_end_session"
      ) {
        recorderRef.current.setPausedForProcessing(true);
        try {
          const startedAt = Date.now();
          let decision: VoiceConfirmationDecision | null = tryFastRouteConfirmation(
            result.text,
          );
          if (decision !== null) {
            reportClientLog(
              "info",
              "llm",
              `Fast confirm (${Date.now() - startedAt}ms): ${decision}`,
            );
          } else {
            await localModelsRef.current.ensureRuntimeLoaded();
            const confirmTarget: Exclude<VoiceConfirmTarget, "none"> =
              current.flowState === "confirm_end_session"
                ? "end_session"
                : "send_message";
            const parsedConfirm =
              await localModelsRef.current.llmEngine.inferConfirmation(
                confirmTarget,
                current.draft,
                result.text,
              );
            if (!mountedRef.current) {
              return;
            }
            if (!parsedConfirm.ok) {
              reportClientLog(
                "warn",
                "llm",
                `Confirmation parse failed: ${parsedConfirm.error}`,
              );
              setVoiceNotice(parsedConfirm.error);
              return;
            }
            decision = parsedConfirm.decision;
            reportClientLog(
              "info",
              "llm",
              `Confirm decision (${Date.now() - startedAt}ms): ${decision}`,
            );
          }

          const transition = applyConfirmationDecision(
            current,
            decision,
            sessionRef.current.activeTaskId !== null,
          );
          setVoiceFlow(transition.nextState);
          if (transition.notice !== undefined) {
            setVoiceNotice(transition.notice);
          }
          applyConfirmEffects(transition.effects);
          if (transition.spokenCue) {
            void speakerRef.current?.speak(transition.spokenCue);
          }
        } catch (err) {
          reportClientError("llm", "handleVoiceUtterance", err);
          if (mountedRef.current) {
            setVoiceNotice(
              err instanceof Error ? err.message : "Local voice inference failed.",
            );
          }
        } finally {
          if (liveSessionActiveRef.current && mountedRef.current) {
            recorderRef.current.setPausedForProcessing(false);
          }
        }
        return;
      }

      const cleaned = cleanSpokenTranscript(
        result.text,
        sessionRef.current.contextFiles,
      );
      if (!cleaned) {
        return;
      }

      // Drop any stray utterance arriving while TTS playback is active.
      if (speakerRef.current?.isSpeaking) {
        return;
      }

      const echoRef = getActiveOrRecentSpokenText();
      if (echoRef && isLikelyTtsEcho(cleaned, echoRef)) {
        reportClientLog("info", "voice", "Ignored TTS echo utterance");
        return;
      }

      const deterministic = resolveDeterministicLiveVoice(cleaned, draftRef.current, {
        allowVoiceSend: liveSendModeRef.current === "auto" && !isHoldRecordingRef.current,
      });
      switch (deterministic.intent) {
        case "no_op":
          return;
        case "stop_live":
          flushEpochRef.current += 1;
          endLiveSession();
          setVoiceNotice("Live voice ended.");
          return;
        case "cancel": {
          flushEpochRef.current += 1;
          cancelSpeculativePolish();
          draftMinConfidenceRef.current = -1;
          const ok = onCancelActiveTabRef.current();
          setVoiceNotice(ok ? "Sent Ctrl+C to cancel." : "No active tab to cancel.");
          return;
        }
        case "clear":
          flushEpochRef.current += 1;
          resetPolishWindow("");
          setDraftRef.current("");
          setVoiceFlow((prev) => ({ ...prev, draft: "" }));
          draftMinConfidenceRef.current = -1;
          setFailedAutoSendDraft(null);
          setVoiceNotice("Draft cleared.");
          return;
        case "send":
          void flushLiveDraftForSend(deterministic.output);
          return;
        case "draft": {
          if (result.confidence >= 0) {
            draftMinConfidenceRef.current =
              draftMinConfidenceRef.current < 0
                ? result.confidence
                : Math.min(draftMinConfidenceRef.current, result.confidence);
          }
          const win = polishWindowRef.current;
          win.rawDraft = win.rawDraft.trim()
            ? `${win.rawDraft.trim()} ${cleaned}`
            : cleaned;
          const merged = mergePolishedDraft(win.polishedPrefix, win.rawDraft, win.consumedLen);
          setDraftRef.current(merged);
          setVoiceFlow((prev) => ({ ...prev, draft: merged }));
          setFailedAutoSendDraft(null);
          pumpRollingPolishBatch();
          return;
        }
      }
    },
    [
      applyConfirmEffects,
      cancelSpeculativePolish,
      endLiveSession,
      flushLiveDraftForSend,
      getActiveOrRecentSpokenText,
      pumpRollingPolishBatch,
      resetPolishWindow,
    ],
  );

  const recorder = useVoiceRecorder(
    (result) => {
      void handleVoiceUtterance(result);
    },
    {
      continuous: true,
      requireOfflineSpeech: settings.requireOfflineSpeech,
      onSttFallback: (message) => {
        if (mountedRef.current) {
          setVoiceNotice(message);
        }
      },
    },
  );
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  const echoRefForUi = liveSessionActive ? getActiveOrRecentSpokenText() : "";
  const visibleInterimTranscript = speaking
    ? ""
    : echoRefForUi &&
        recorder.interimTranscript.trim() &&
        isLikelyTtsEcho(recorder.interimTranscript, echoRefForUi)
      ? ""
      : recorder.interimTranscript;
  const visibleInterimTranscriptRef = useRef(visibleInterimTranscript);
  visibleInterimTranscriptRef.current = visibleInterimTranscript;

  useEffect(() => {
    if (
      !shouldArmLiveSilenceTimer({
        liveSessionActive,
        draft,
        isSpeechActive: recorder.isSpeechActive,
        interimTranscript: visibleInterimTranscript,
        isRestructuring,
        speaking,
        flowState: voiceFlow.flowState,
        failedAutoSendDraft,
        autoSendEnabled: liveSendMode === "auto",
        isHoldRecording,
        isPaused: recorder.isPaused,
      })
    ) {
      if (!isRestructuring) {
        cancelSpeculativePolish();
      }
      return;
    }
    if (polishWindowRef.current.inFlight || polishWindowRef.current.consumedLen > 0) {
      return;
    }

    const trimmed = draft.trim();
    if (
      !needsLiveLlmPolish({
        text: trimmed,
        minConfidence: draftMinConfidenceRef.current,
        provider: activeProvider,
      })
    ) {
      return;
    }
    const lm = localModelsRef.current;
    if (
      !lm.nativeAvailable ||
      !lm.activeModelId ||
      lm.llmEngine.getStatus() !== "ready" ||
      (typeof lm.llmEngine.isBusy === "function" && lm.llmEngine.isBusy())
    ) {
      return;
    }
    if (speculativePolishRef.current?.draft === trimmed) {
      return;
    }
    cancelSpeculativePolish();

    const timer = setTimeout(() => {
      const latestEngine = localModelsRef.current.llmEngine;
      if (
        !mountedRef.current ||
        !liveSessionActiveRef.current ||
        isRestructuringRef.current ||
        draftRef.current.trim() !== trimmed ||
        recorderRef.current.isSpeechActive ||
        latestEngine.getStatus() !== "ready" ||
        (typeof latestEngine.isBusy === "function" && latestEngine.isBusy())
      ) {
        return;
      }
      const entry: {
        draft: string;
        startedAt: number;
        promise: Promise<ParseLiveVoiceResult | null>;
        settled: boolean;
        result: ParseLiveVoiceResult | null;
      } = {
        draft: trimmed,
        startedAt: Date.now(),
        promise: Promise.resolve(null),
        settled: false,
        result: null,
      };
      const runPolish =
        typeof latestEngine.polishLiveTranscript === "function"
          ? latestEngine.polishLiveTranscript.bind(latestEngine)
          : latestEngine.inferLiveVoice.bind(latestEngine);
      const promise = runPolish({
        input: trimmed,
        draft: "",
        provider: activeProviderRef.current,
        contextFiles: sessionRef.current.contextFiles,
      })
        .catch((err) => {
          reportClientError("llm", "speculativePolish", err, "warn");
          return null;
        })
        .then((res) => {
          entry.settled = true;
          entry.result = res;
          return res;
        });
      entry.promise = promise;
      speculativePolishRef.current = entry;
    }, LIVE_SPECULATIVE_POLISH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    liveSessionActive,
    draft,
    recorder.isSpeechActive,
    visibleInterimTranscript,
    isRestructuring,
    speaking,
    voiceFlow.flowState,
    failedAutoSendDraft,
    liveSendMode,
    isHoldRecording,
    recorder.isPaused,
    activeProvider,
    cancelSpeculativePolish,
  ]);

  useEffect(() => {
    if (
      !shouldArmLiveSilenceTimer({
        liveSessionActive,
        draft,
        isSpeechActive: recorder.isSpeechActive,
        interimTranscript: visibleInterimTranscript,
        isRestructuring,
        speaking,
        flowState: voiceFlow.flowState,
        failedAutoSendDraft,
        autoSendEnabled: liveSendMode === "auto",
        isHoldRecording,
        isPaused: recorder.isPaused,
      })
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void flushLiveDraftForSendRef.current(draftRef.current);
    }, LIVE_SILENCE_AUTO_SEND_MS);
    return () => clearTimeout(timer);
  }, [
    liveSessionActive,
    draft,
    recorder.isSpeechActive,
    visibleInterimTranscript,
    isRestructuring,
    speaking,
    voiceFlow.flowState,
    failedAutoSendDraft,
    liveSendMode,
    isHoldRecording,
    recorder.isPaused,
  ]);

  if (!speakerRef.current || !(speakerRef.current instanceof EchoGuardedSpeaker)) {
    // Recreate stale Fast Refresh instances that lack newly added getters/methods.
    void (speakerRef.current as Partial<EchoGuardedSpeaker> | null)?.dispose?.();
    speakerRef.current = new EchoGuardedSpeaker({
      setMicMutedForTts: (muted) => recorderRef.current.setMutedForTts(muted),
      onSpeakingChange: (nextSpeaking) => {
        if (nextSpeaking) {
          lastSpokenRef.current = {
            text: speakerRef.current?.currentSpokenText ?? "",
            endedAt: 0,
          };
        } else {
          lastSpokenRef.current = {
            text: lastSpokenRef.current.text,
            endedAt: Date.now(),
          };
        }
        setSpeaking(nextSpeaking);
        if (!nextSpeaking) {
          setSpeakingEntryId(null);
        }
      },
      onError: (err) => setVoiceNotice(err.message),
    });
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void speakerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    const newlyCompleted = session.entries.filter(
      (entry) => !entry.running && !spokenTaskIdsRef.current.has(entry.taskId),
    );
    if (newlyCompleted.length === 0) {
      return;
    }
    for (const entry of newlyCompleted) {
      spokenTaskIdsRef.current.add(entry.taskId);
    }
    const speakable = newlyCompleted.filter((entry) => !entry.localSystem);
    if (speakable.length === 0 || !speakerRef.current) {
      return;
    }
    const latestEntry = speakable[speakable.length - 1];
    void speakCompletedEntry({
      entry: latestEntry,
      spokenReadback: settingsRef.current.spokenReadback,
      speaker: speakerRef.current,
      llmEngine: localModelsRef.current.llmEngine,
      isStillActive: () =>
        mountedRef.current &&
        settingsRef.current.spokenReadback &&
        (!liveSessionActiveRef.current ||
          (!recorderRef.current.isSpeechActive &&
            !draftRef.current.trim() &&
            !recorderRef.current.interimTranscript.trim())),
    });
  }, [session.entries]);

  // Seed historical turns per tab so switching tabs never replays old replies.
  let readbackCandidate: import("../types/protocol").ChatTurnEntry | null = null;
  let readbackCandidateKey: string | null = null;
  if (activeTabId) {
    if (!spokenTurnsByTabRef.current[activeTabId]) {
      spokenTurnsByTabRef.current[activeTabId] = new Set<string>();
    }
    const turns = activeChatState?.turns ?? [];
    if (
      seededTabsRef.current.has(activeTabId) &&
      liveSessionActive &&
      settings.spokenReadback &&
      !recorder.isPaused
    ) {
      const spokenSet = spokenTurnsByTabRef.current[activeTabId];
      for (let i = turns.length - 1; i >= 0; i -= 1) {
        const turn = turns[i];
        if (spokenSet.has(turn.id)) {
          continue;
        }
        if (buildTerminalTurnSummaryInput(turn, activeProvider)) {
          readbackCandidate = turn;
          const outText = turn.output?.kind === "output" ? turn.output.text : "";
          readbackCandidateKey = `${turn.id}:${outText}`;
          break;
        }
      }
    }
  }
  readbackCandidateRef.current = readbackCandidate;

  useEffect(() => {
    if (!activeTabId || !activeChatState || seededTabsRef.current.has(activeTabId)) {
      return;
    }
    if (!spokenTurnsByTabRef.current[activeTabId]) {
      spokenTurnsByTabRef.current[activeTabId] = new Set<string>();
    }
    for (const turn of activeChatState.turns) {
      spokenTurnsByTabRef.current[activeTabId].add(turn.id);
    }
    seededTabsRef.current.add(activeTabId);
  }, [activeTabId, activeChatState]);

  useEffect(() => {
    if (
      !activeTabId ||
      !readbackCandidateKey ||
      !liveSessionActive ||
      !settings.spokenReadback ||
      recorder.isPaused
    ) {
      return;
    }
    const targetTurn = readbackCandidateRef.current;
    if (!targetTurn) {
      return;
    }
    const spokenSet = spokenTurnsByTabRef.current[activeTabId];
    const timer = setTimeout(() => {
      if (!mountedRef.current || !liveSessionActiveRef.current || recorderRef.current.isPaused) {
        return;
      }
      if (spokenSet.has(targetTurn.id) || !speakerRef.current || speakerRef.current.isMuted) {
        return;
      }
      spokenSet.add(targetTurn.id);
      void speakCompletedTerminalTurn({
        turn: targetTurn,
        provider: activeProviderRef.current,
        spokenReadback: settingsRef.current.spokenReadback,
        speaker: speakerRef.current,
        llmEngine: localModelsRef.current.llmEngine,
        isStillActive: () =>
          mountedRef.current &&
          liveSessionActiveRef.current &&
          !recorderRef.current.isPaused &&
          !recorderRef.current.isSpeechActive &&
          !draftRef.current.trim() &&
          !recorderRef.current.interimTranscript.trim(),
      });
    }, TERMINAL_READBACK_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [activeTabId, readbackCandidateKey, liveSessionActive, settings.spokenReadback, recorder.isPaused]);

  useEffect(() => {
    if (recorder.error !== null && recorder.status === "idle" && liveSessionActiveRef.current) {
      liveSessionActiveRef.current = false;
      setLiveSessionActive(false);
    }
  }, [recorder.error, recorder.status]);

  useEffect(() => {
    if (!autoStartListening || autoStartedRef.current) {
      return;
    }
    autoStartedRef.current = true;
    const lm = localModelsRef.current;
    const decision = resolveAutoListenDecision({
      nativeSttAvailable: isNativeSttAvailable(),
      nativeLlmAvailable: lm.nativeAvailable,
      offlinePackMissing: recorderRef.current.offlinePackMissing,
      activeModelId: lm.activeModelId,
      downloadInProgress:
        lm.downloadState === "downloading" ||
        lm.downloadState === "verifying" ||
        lm.downloadState === "preparing_speech",
    });

    if (decision.action === "notice") {
      setVoiceNotice(decision.message);
      return;
    }

    liveSessionActiveRef.current = true;
    setLiveSessionActive(true);
    setVoiceNotice(decision.notice ?? null);

    void (async () => {
      try {
        if (decision.warmLlm) {
          warmLocalLlmInBackground("autoStartListening.ensureLlm");
        }
        await recorderRef.current.start();
        if (
          mountedRef.current &&
          liveSessionActiveRef.current &&
          settingsRef.current.spokenReadback
        ) {
          void speakerRef.current?.speak(
            formatPairingGreeting(settingsRef.current.displayName),
          );
        }
      } catch (err) {
        reportClientError("voice", "autoStartListening", err);
        if (mountedRef.current) {
          liveSessionActiveRef.current = false;
          setLiveSessionActive(false);
          setVoiceNotice(
            err instanceof Error ? err.message : "Could not start local AI voice.",
          );
        }
      }
    })();
  }, [autoStartListening, warmLocalLlmInBackground]);

  useEffect(() => {
    if (voiceFlow.confirmExpiresAt === null) {
      return;
    }
    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const deltaMs = Math.max(0, now - lastTick);
      lastTick = now;
      if (recorderRef.current.status === "transcribing") {
        setVoiceFlow((prev) =>
          prev.confirmExpiresAt !== null
            ? { ...prev, confirmExpiresAt: prev.confirmExpiresAt + deltaMs }
            : prev,
        );
        return;
      }
      const expired = expireVoiceConfirmation(voiceFlowRef.current, now);
      if (expired) {
        setVoiceFlow(expired.nextState);
        setVoiceNotice(expired.notice ?? null);
        if (expired.spokenCue) {
          void speakerRef.current?.speak(expired.spokenCue);
        }
      }
    }, 250);
    return () => clearInterval(timer);
  }, [voiceFlow.confirmExpiresAt]);

  useEffect(() => {
    setModelLoadError(null);
  }, [localModels.activeModelId]);

  useEffect(() => {
    if (
      voiceNotice === null ||
      voiceFlow.flowState !== "normal" ||
      modelLoadError !== null ||
      recorder.offlinePackMissing
    ) {
      return;
    }
    const timer = setTimeout(() => {
      setVoiceNotice(null);
    }, ACTION_BANNER_AUTO_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [voiceNotice, voiceFlow.flowState, modelLoadError, recorder.offlinePackMissing]);

  const startLiveSession = useCallback(() => {
    const lm = localModelsRef.current;
    const decision = resolveMicTapDecision({
      flowState: voiceFlowRef.current.flowState,
      recorderStatus: recorder.status,
      isListening: recorder.isListening,
      nativeSttAvailable: isNativeSttAvailable(),
      nativeLlmAvailable: lm.nativeAvailable,
      offlinePackMissing: recorder.offlinePackMissing,
      activeModelId: lm.activeModelId,
      downloadInProgress:
        lm.downloadState === "downloading" ||
        lm.downloadState === "verifying" ||
        lm.downloadState === "preparing_speech",
    });

    switch (decision.action) {
      case "confirm_send": {
        const confirmed = confirmSendManually(
          voiceFlowRef.current,
          sessionRef.current.activeTaskId !== null,
        );
        setVoiceFlow(confirmed.nextState);
        setVoiceNotice(confirmed.notice ?? null);
        applyConfirmEffects(confirmed.effects);
        if (confirmed.spokenCue) {
          void speakerRef.current?.speak(confirmed.spokenCue);
        }
        return;
      }
      case "confirm_end_session": {
        const confirmed = applyConfirmationDecision(
          voiceFlowRef.current,
          "approve",
          sessionRef.current.activeTaskId !== null,
        );
        setVoiceFlow(confirmed.nextState);
        setVoiceNotice(confirmed.notice ?? null);
        applyConfirmEffects(confirmed.effects);
        return;
      }
      case "pause":
        endLiveSession();
        return;
      case "open_model_settings":
        setModelLoadError(null);
        setVoiceNotice(decision.message);
        onOpenModal("settings");
        return;
      case "prompt_offline_pack":
        setModelLoadError(null);
        void (async () => {
          try {
            const ok = await recorder.recheckOfflinePack();
            if (!mountedRef.current) {
              return;
            }
            if (ok) {
              liveSessionActiveRef.current = true;
              setLiveSessionActive(true);
              warmLocalLlmInBackground("startLiveSession.recheckLlm");
              await recorder.start();
            } else {
              setVoiceNotice(decision.message);
            }
          } catch (err) {
            reportClientError("voice", "startLiveSession.recheckOfflinePack", err);
            if (mountedRef.current) {
              liveSessionActiveRef.current = false;
              setLiveSessionActive(false);
              setVoiceNotice(
                err instanceof Error ? err.message : "Could not start live voice.",
              );
            }
          }
        })();
        return;
      case "notice":
        setVoiceNotice(decision.message);
        return;
      case "resume":
      case "start": {
        const isResume = decision.action === "resume";
        setModelLoadError(null);
        setVoiceNotice(decision.notice ?? null);
        liveSessionActiveRef.current = true;
        setLiveSessionActive(true);
        void (async () => {
          warmLocalLlmInBackground("startLiveSession.ensureLlm");
          try {
            if (isResume) {
              await recorder.resume();
            } else {
              await recorder.start();
            }
          } catch (err) {
            reportClientError("voice", "startLiveSession.start", err);
            if (mountedRef.current) {
              liveSessionActiveRef.current = false;
              setLiveSessionActive(false);
              setVoiceNotice(
                err instanceof Error ? err.message : "Could not start live voice.",
              );
            }
          }
        })();
      }
    }
  }, [recorder, applyConfirmEffects, endLiveSession, onOpenModal, warmLocalLlmInBackground]);

  const handleToggleMic = useCallback(() => {
    if (liveSessionActiveRef.current) {
      endLiveSession();
      return;
    }
    startLiveSession();
  }, [endLiveSession, startLiveSession]);

  const handleCancelConfirmation = useCallback(() => {
    const cancelled = applyConfirmationDecision(
      voiceFlowRef.current,
      "cancel",
      sessionRef.current.activeTaskId !== null,
    );
    setVoiceFlow(cancelled.nextState);
    setVoiceNotice(cancelled.notice ?? "Cancelled.");
    void speakerRef.current?.interrupt();
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    void speakerRef.current?.setMuted(nextMuted);
  }, [speakerMuted]);

  const handleInstallOfflineSpeechPack = useCallback(async () => {
    const res = await recorder.installOfflineSpeechPack();
    if (mountedRef.current) {
      setVoiceNotice(res.ok ? res.message : res.error);
    }
    return res;
  }, [recorder]);

  const handleReadAloudEntry = useCallback(
    (entry: FeedEntry) => {
      if (speakerMuted) {
        setVoiceNotice("Speaker is muted — turn on Speaker in ≡ menu.");
        return;
      }
      const text = buildDirectReadAloudText(entry);
      setSpeakingEntryId(entry.taskId);
      void speakerRef.current?.speak(text, {
        onFinished: () =>
          setSpeakingEntryId((cur) => (cur === entry.taskId ? null : cur)),
      });
    },
    [speakerMuted],
  );

  const handleStopReadAloud = useCallback(() => {
    setSpeakingEntryId(null);
    void speakerRef.current?.interrupt();
  }, []);

  const handleInterruptTalkback = useCallback(() => {
    setSpeakingEntryId(null);
    void speakerRef.current?.interrupt({ flushMic: true });
  }, []);

  const handleCancelLiveCommand = useCallback(() => {
    const action = resolveLiveCancelAction({
      draft: draftRef.current,
      interimTranscript: visibleInterimTranscriptRef.current,
      isRestructuring: isRestructuringRef.current,
      activeTaskId: sessionRef.current.activeTaskId,
      activeProvider: activeProviderRef.current,
      activeChatState: activeChatStateRef.current,
    });
    if (action === "clear_draft") {
      flushEpochRef.current += 1;
      resetPolishWindow("");
      isRestructuringRef.current = false;
      setIsRestructuring(false);
      setDraftRef.current("");
      setVoiceFlow((prev) => ({ ...prev, draft: "" }));
      draftMinConfidenceRef.current = -1;
      setFailedAutoSendDraft(null);
      if (liveSessionActiveRef.current && !recorderRef.current.isPaused) {
        recorderRef.current.setPausedForProcessing(false);
      }
      setVoiceNotice("Draft cleared.");
      return;
    }

    if (action === "end_live") {
      endLiveSession();
      return;
    }

    flushEpochRef.current += 1;
    cancelSpeculativePolish();
    if (speakerRef.current?.isSpeaking) {
      setSpeakingEntryId(null);
      void speakerRef.current.interrupt({ flushMic: true });
    }
    const ok = onCancelActiveTabRef.current();
    setVoiceNotice(ok ? "Sent Ctrl+C to cancel." : "No active tab to cancel.");
  }, [cancelSpeculativePolish, endLiveSession, resetPolishWindow]);

  const loadPromptIntoDraft = useCallback(
    (text: string, targetMode: CommandMode) => {
      if (targetMode !== mode) {
        setMode(targetMode);
      }
      setDraftRef.current(text);
      setVoiceFlow((prev) => ({
        ...prev,
        mode: targetMode,
        draft: text,
      }));
    },
    [mode, setMode],
  );

  const prepareStartPlanDraft = useCallback(() => {
    if (mode !== "agent") {
      setMode("agent");
    }
    setDraftRef.current("/plan ");
    setVoiceFlow((prev) => ({
      ...prev,
      mode: "agent",
      draft: "/plan ",
      flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
      confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
    }));
  }, [mode, setMode]);

  const resetAfterCommandSend = useCallback(() => {
    flushEpochRef.current += 1;
    isRestructuringRef.current = false;
    setIsRestructuring(false);
    resetPolishWindow("");
    draftMinConfidenceRef.current = -1;
    setFailedAutoSendDraft(null);
    setVoiceNotice(null);
    setVoiceFlow((prev) => ({
      ...prev,
      draft: "",
      flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
      confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
    }));
  }, [resetPolishWindow]);

  const stopVoiceResources = useCallback(() => {
    flushEpochRef.current += 1;
    isRestructuringRef.current = false;
    setIsRestructuring(false);
    isHoldRecordingRef.current = false;
    setIsHoldRecording(false);
    wasPausedBeforeHoldRef.current = false;
    holdResumePromiseRef.current = null;
    resetPolishWindow("");
    draftMinConfidenceRef.current = -1;
    setFailedAutoSendDraft(null);
    liveSessionActiveRef.current = false;
    setLiveSessionActive(false);
    void speakerRef.current?.dispose();
    void recorderRef.current.stop();
  }, [resetPolishWindow]);

  const remainingSec =
    voiceFlow.confirmExpiresAt !== null
      ? Math.max(0, Math.ceil((voiceFlow.confirmExpiresAt - nowMs) / 1000))
      : 0;
  const micPill = getMicStatusPill({
    recorderStatus: recorder.status,
    flowState: voiceFlow.flowState,
    speaking,
    remainingSec,
    isSpeechActive: recorder.isSpeechActive,
    interimTranscript: visibleInterimTranscript,
  });

  const liveCancelAction = resolveLiveCancelAction({
    draft,
    interimTranscript: visibleInterimTranscript,
    isRestructuring,
    activeTaskId: session.activeTaskId,
    activeProvider,
    activeChatState,
  });
  const liveRightButtonMode = resolveLiveRightButtonMode({
    sendMode: liveSendMode,
    draft,
    interimTranscript: visibleInterimTranscript,
  });

  return {
    voiceFlow,
    liveSessionActive,
    isListening: recorder.isListening,
    isPaused: recorder.isPaused,
    isHoldRecording,
    isSpeechActive: recorder.isSpeechActive,
    isRestructuring,
    isPolishing: isRestructuring || isRollingPolishing,
    streamingPolishDraft,
    interimTranscript: visibleInterimTranscript,
    speakerMuted,
    speaking,
    speakingEntryId,
    voiceNotice,
    modelLoadError,
    recorderStatus: recorder.status,
    recorderError: recorder.error,
    offlinePackMissing: recorder.offlinePackMissing,
    offlinePackReason: recorder.offlinePackReason,
    offlinePackStatus: recorder.offlinePackStatus,
    micPill,
    liveCancelAction,
    liveSendMode,
    liveRightButtonMode,
    handleManualDraftChange,
    handleEditLiveDraft,
    handleSendLiveDraft,
    handleToggleLiveSendMode,
    handleToggleLivePause,
    handleStartHoldRecording,
    handleReleaseHoldRecording,
    handleModeChange,
    handleToggleMic,
    startLiveSession,
    endLiveSession,
    handleCancelConfirmation,
    handleToggleMute,
    handleInstallOfflineSpeechPack,
    handleReadAloudEntry,
    handleStopReadAloud,
    handleInterruptTalkback,
    handleCancelLiveCommand,
    loadPromptIntoDraft,
    prepareStartPlanDraft,
    resetAfterCommandSend,
    stopVoiceResources,
  };
}
