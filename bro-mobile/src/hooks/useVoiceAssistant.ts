import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildVoiceLiveStateSnapshot,
  type VoiceActiveModal,
  type VoiceAgentAction,
  type VoiceConfirmTarget,
  type VoiceConfirmationDecision,
  type VoiceModalTarget,
} from "../constants/voiceAgentRules";
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from "../services/speech/localLlm";
import {
  buildDirectReadAloudText,
  speakCompletedEntry,
} from "../services/voice/replyReadback";
import type { AppSettings } from "../services/core/settings";
import { EchoGuardedSpeaker } from "../services/voice/speechCue";
import {
  OFFLINE_STT_UNAVAILABLE_MESSAGE,
  isNativeSttAvailable,
  type OfflinePackInstallResult,
  type SttTranscriptionResult,
} from "../services/speech/stt";
import { validateCommand } from "../services/ui/validation";
import { executeVoiceActions } from "../services/voice/voiceAgentExecutor";
import { createVoiceAppActions } from "../services/voice/voiceAppActions";
import {
  ACTION_BANNER_AUTO_CLEAR_MS,
  resolveMicTapDecision,
} from "../services/voice/voiceMicGate";
import { reportClientError, reportClientLog } from "../services/core/clientLogger";
import {
  formatActionLogSummary,
  sanitizeLlmVoiceActions,
  tryFastRouteConfirmation,
  tryFastRouteVoiceActions,
} from "../services/voice/voiceFastRouter";
import {
  VOICE_CUES,
  applyConfirmationDecision,
  armVoiceConfirmation,
  confirmSendManually,
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
  type VoiceConfirmEffect,
  type VoiceFlowState,
  type VoiceStateSnapshot,
} from "../services/voice/voiceSignals";
import type { AgentMode, CommandMode } from "../types/protocol";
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
}

export interface UseVoiceAssistantResult {
  voiceFlow: VoiceStateSnapshot;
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
  handleManualDraftChange: (nextDraft: string) => void;
  handleModeChange: (nextMode: CommandMode) => void;
  handleToggleMic: () => void;
  handleCancelConfirmation: () => void;
  handleToggleMute: () => void;
  handleInstallOfflineSpeechPack: () => Promise<OfflinePackInstallResult>;
  handleReadAloudEntry: (entry: FeedEntry) => void;
  handleStopReadAloud: () => void;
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
  activeModal,
  mode,
  setMode,
  agentMode,
  setAgentMode,
  draft,
  setDraft,
  onOpenModal,
  onCloseModal,
  onEndSession,
}: UseVoiceAssistantOptions): UseVoiceAssistantResult {
  const [voiceFlow, setVoiceFlow] = useState(() => createVoiceState("shell"));
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingEntryId, setSpeakingEntryId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [modelLoadError, setModelLoadError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const voiceFlowRef = useRef(voiceFlow);
  voiceFlowRef.current = voiceFlow;
  const agentModeRef = useRef(agentMode);
  agentModeRef.current = agentMode;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeModalRef = useRef(activeModal);
  activeModalRef.current = activeModal;
  const localModelsRef = useRef(localModels);
  localModelsRef.current = localModels;
  const speakerMutedRef = useRef(speakerMuted);
  speakerMutedRef.current = speakerMuted;

  const speakerRef = useRef<EchoGuardedSpeaker | null>(null);
  const autoStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const spokenTaskIdsRef = useRef<Set<string>>(new Set());

  const handleManualDraftChange = useCallback(
    (nextDraft: string) => {
      const cleared = nextDraft.trim().length === 0;
      if (!cleared && recorderRef.current?.isListening) {
        void recorderRef.current.pause();
      }
      setDraft(nextDraft);
      setVoiceFlow((prev) => ({
        ...prev,
        draft: nextDraft,
        flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
        confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
      }));
    },
    [setDraft],
  );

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

  const speakConfirmationCue = useCallback(
    (cue: string, expectedFlow: VoiceFlowState) => {
      void speakerRef.current?.speak(cue, {
        onFinished: () => {
          if (!mountedRef.current || voiceFlowRef.current.flowState !== expectedFlow) {
            return;
          }
          const armedAt = Date.now();
          setNowMs(armedAt);
          setVoiceFlow((prev) =>
            prev.flowState === expectedFlow ? armVoiceConfirmation(prev, armedAt) : prev,
          );
        },
      });
    },
    [],
  );

  const applyConfirmEffects = useCallback(
    (effects: readonly VoiceConfirmEffect[]) => {
      for (const effect of effects) {
        if (effect.type === "dispatch_command") {
          if (sessionRef.current.activeTaskId !== null) {
            setDraft(effect.text);
            setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
            setVoiceNotice(VOICE_CUES.taskAlreadyRunning);
            continue;
          }
          const check = validateCommand(effect.text, effect.mode);
          if (!check.valid) {
            setDraft(effect.text);
            setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
            setVoiceNotice(check.error ?? "Command failed validation.");
          } else {
            const sent = sessionRef.current.sendCommand(
              check.cleaned,
              effect.mode,
              agentModeRef.current,
            );
            if (!sent) {
              setDraft(effect.text);
              setVoiceFlow((prev) => ({ ...prev, draft: effect.text }));
              setVoiceNotice("Not connected to laptop host. Draft kept.");
            } else {
              setDraft("");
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
    [onEndSession, setDraft],
  );

  const voiceAppActions = useMemo(
    () =>
      createVoiceAppActions({
        setDraft: (nextText) => {
          setDraft(nextText);
          setVoiceFlow((prev) => ({ ...prev, draft: nextText }));
        },
        polishDraft: (nextText) => {
          setDraft(nextText);
          setVoiceFlow((prev) => ({ ...prev, draft: nextText }));
        },
        clearDraft: () => {
          setDraft("");
          setVoiceFlow((prev) => ({ ...prev, draft: "" }));
        },
        switchMode: (nextMode) => {
          setMode(nextMode);
          setVoiceFlow((prev) => ({ ...prev, mode: nextMode }));
        },
        switchAgentMode: (nextAgentMode) => {
          setAgentMode(nextAgentMode);
        },
        openModal: (modal) => {
          onOpenModal(modal);
        },
        closeModal: () => {
          onCloseModal();
        },
        newChat: () => {
          setDraft("");
          setVoiceFlow((prev) => ({ ...prev, draft: "" }));
          sessionRef.current.startNewChat();
        },
        sendMessage: (nextDraft, nextMode) =>
          sessionRef.current.sendCommand(nextDraft, nextMode, agentModeRef.current),
        requestConfirmation: (target, nextDraft) => {
          const nextFlow: VoiceFlowState =
            target === "end_session" ? "confirm_end_session" : "confirm_send";
          setVoiceFlow((prev) => ({
            ...prev,
            flowState: nextFlow,
            draft: nextDraft,
            confirmExpiresAt: null,
          }));
        },
        cancelTask: () => {
          sessionRef.current.cancelActiveTask();
        },
        endSession: () => {
          onEndSession();
        },
        stopListening: () => {
          void recorderRef.current.pause();
        },
        toggleSpeaker: (muted) => {
          const nextMuted = muted ?? !speakerMutedRef.current;
          setSpeakerMuted(nextMuted);
          void speakerRef.current?.setMuted(nextMuted);
        },
        stopSpeaking: () => {
          setSpeakingEntryId(null);
          void speakerRef.current?.interrupt();
        },
      }),
    [onCloseModal, onEndSession, onOpenModal, setAgentMode, setDraft, setMode],
  );

  const handleVoiceUtterance = useCallback(
    async (result: SttTranscriptionResult) => {
      const current = voiceFlowRef.current;
      let stoppedListening = false;
      recorderRef.current.setPausedForProcessing(true);

      try {
        const startedAt = Date.now();

        if (
          current.flowState === "confirm_send" ||
          current.flowState === "confirm_end_session"
        ) {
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
          return;
        }

        const fastMatch = tryFastRouteVoiceActions({
          transcript: result.text,
          mode: current.mode,
          draft: current.draft,
          activeModal: activeModalRef.current,
          taskRunning: sessionRef.current.activeTaskId !== null,
        });

        let actions: VoiceAgentAction[];
        if (fastMatch !== null) {
          actions = fastMatch.actions;
          reportClientLog(
            "info",
            "llm",
            `Fast-route [${fastMatch.reason}] (${Date.now() - startedAt}ms): ${formatActionLogSummary(actions)}`,
          );
        } else if (current.mode === "shell") {
          // Literal dictation in terminal/PTY mode: skip local-LLM shell translation
          // and keep the existing confirmation flow before sending.
          const literal = result.text.trim();
          actions = literal ? [{ type: "set_draft", text: literal }] : [];
          reportClientLog(
            "info",
            "voice",
            `Literal terminal dictation (${Date.now() - startedAt}ms)`,
          );
        } else {
          await localModelsRef.current.ensureRuntimeLoaded();
          const snapshot = buildVoiceLiveStateSnapshot({
            mode: current.mode,
            agentMode: agentModeRef.current,
            draft: current.draft,
            activeModal: activeModalRef.current,
            speakerMuted: speakerMutedRef.current,
            taskRunning: sessionRef.current.activeTaskId !== null,
            awaitingConfirm: "none",
            contextFiles: sessionRef.current.contextFiles,
            transcript: result.text,
          });

          const parsed = await localModelsRef.current.llmEngine.inferActions(
            snapshot,
            result.text,
          );
          if (!mountedRef.current) {
            return;
          }
          if (!parsed.ok) {
            reportClientLog("warn", "llm", `Action parse failed: ${parsed.error}`);
            setVoiceNotice(parsed.error);
            return;
          }
          actions = sanitizeLlmVoiceActions(parsed.actions, result.text);
          reportClientLog(
            "info",
            "llm",
            `LLM actions (${Date.now() - startedAt}ms): ${formatActionLogSummary(actions)}`,
          );
        }

        const summary = executeVoiceActions(
          actions,
          {
            mode: current.mode,
            agentMode: agentModeRef.current,
            draft: current.draft,
            taskRunning: sessionRef.current.activeTaskId !== null,
            sttConfidence: result.confidence,
          },
          voiceAppActions,
        );
        stoppedListening = summary.stoppedListening;

        if (!summary.silent) {
          setVoiceNotice(summary.statusBanner);
          if (summary.spokenCue) {
            if (summary.pendingConfirmation === "send_message") {
              speakConfirmationCue(summary.spokenCue, "confirm_send");
            } else if (summary.pendingConfirmation === "end_session") {
              speakConfirmationCue(summary.spokenCue, "confirm_end_session");
            } else {
              void speakerRef.current?.speak(summary.spokenCue);
            }
          }
        }
      } catch (err) {
        reportClientError("llm", "handleVoiceUtterance", err);
        if (mountedRef.current) {
          setVoiceNotice(
            err instanceof Error ? err.message : "Local voice inference failed.",
          );
        }
      } finally {
        if (!stoppedListening) {
          recorderRef.current.setPausedForProcessing(false);
        }
      }
    },
    [applyConfirmEffects, speakConfirmationCue, voiceAppActions],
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

  if (!speakerRef.current) {
    speakerRef.current = new EchoGuardedSpeaker({
      setMicMutedForTts: (muted) => recorderRef.current.setMutedForTts(muted),
      onSpeakingChange: (nextSpeaking) => {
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
      isStillActive: () => mountedRef.current && settingsRef.current.spokenReadback,
    });
  }, [session.entries]);

  useEffect(() => {
    if (!autoStartListening || autoStartedRef.current) {
      return;
    }
    autoStartedRef.current = true;
    void (async () => {
      if (!isNativeSttAvailable()) {
        setVoiceNotice(OFFLINE_STT_UNAVAILABLE_MESSAGE);
      } else if (!localModelsRef.current.nativeAvailable) {
        setVoiceNotice(LOCAL_LLM_UNAVAILABLE_MESSAGE);
      } else if (!localModelsRef.current.activeModelId) {
        setVoiceNotice("Download a local AI model in Settings to use hands-free voice.");
      } else {
        try {
          await localModelsRef.current.ensureRuntimeLoaded();
          await recorderRef.current.start();
        } catch (err) {
          reportClientError("voice", "autoStartListening", err);
          if (mountedRef.current) {
            setVoiceNotice(
              err instanceof Error ? err.message : "Could not start local AI voice.",
            );
          }
        }
      }
      await speakerRef.current?.speak(formatPairingGreeting(settings.displayName));
    })();
  }, [autoStartListening, settings.displayName]);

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

  const handleToggleMic = useCallback(() => {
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
        void recorder.pause();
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
              await lm.ensureRuntimeLoaded();
              await recorder.start();
            } else {
              setVoiceNotice(decision.message);
            }
          } catch (err) {
            reportClientError("voice", "handleToggleMic.recheckOfflinePack", err);
            if (mountedRef.current) {
              setModelLoadError(
                err instanceof Error ? err.message : "Could not load local AI model.",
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
        setVoiceNotice(null);
        void (async () => {
          try {
            await lm.ensureRuntimeLoaded();
            if (isResume) {
              await recorder.resume();
            } else {
              await recorder.start();
            }
          } catch (err) {
            reportClientError("voice", "handleToggleMic.start", err);
            if (mountedRef.current) {
              setModelLoadError(
                err instanceof Error ? err.message : "Could not load local AI model.",
              );
            }
          }
        })();
      }
    }
  }, [recorder, applyConfirmEffects, onOpenModal]);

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

  const loadPromptIntoDraft = useCallback(
    (text: string, targetMode: CommandMode) => {
      if (targetMode !== mode) {
        setMode(targetMode);
      }
      setDraft(text);
      setVoiceFlow((prev) => ({
        ...prev,
        mode: targetMode,
        draft: text,
      }));
    },
    [mode, setDraft, setMode],
  );

  const prepareStartPlanDraft = useCallback(() => {
    if (mode !== "agent") {
      setMode("agent");
    }
    setDraft("/plan ");
    setVoiceFlow((prev) => ({
      ...prev,
      mode: "agent",
      draft: "/plan ",
      flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
      confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
    }));
  }, [mode, setDraft, setMode]);

  const resetAfterCommandSend = useCallback(() => {
    setVoiceNotice(null);
    setVoiceFlow((prev) => ({
      ...prev,
      draft: "",
      flowState: prev.flowState === "confirm_send" ? "normal" : prev.flowState,
      confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
    }));
  }, []);

  const stopVoiceResources = useCallback(() => {
    void speakerRef.current?.dispose();
    void recorderRef.current.stop();
  }, []);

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
    interimTranscript: recorder.interimTranscript,
  });

  return {
    voiceFlow,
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
    handleManualDraftChange,
    handleModeChange,
    handleToggleMic,
    handleCancelConfirmation,
    handleToggleMute,
    handleInstallOfflineSpeechPack,
    handleReadAloudEntry,
    handleStopReadAloud,
    loadPromptIntoDraft,
    prepareStartPlanDraft,
    resetAfterCommandSend,
    stopVoiceResources,
  };
}
