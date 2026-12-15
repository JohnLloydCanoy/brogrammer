import { useCallback, useEffect, useRef, useState } from "react";
import {
  IDLE_POLISH_DEBOUNCE_MS,
  buildDirectReadAloudText,
  polishDraftForSend,
  reviseDraftWithGemini,
  speakCompletedEntry,
} from "../services/gemini";
import {
  formatModelSelectionLabel,
  groupModelOptions,
  resolveEffortShortcut,
  startVoiceModelMenu,
  stepVoiceModelMenu,
  type VoiceMenuStepOutput,
  type VoiceModelMenuContext,
} from "../services/models";
import { hasConfiguredGeminiKey, type AppSettings } from "../services/settings";
import { EchoGuardedSpeaker } from "../services/speechCue";
import { OFFLINE_STT_UNAVAILABLE_MESSAGE, isNativeSttAvailable } from "../services/stt";
import { validateCommand } from "../services/validation";
import {
  VOICE_CUES,
  armVoiceConfirmation,
  confirmSendManually,
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
  getWhisperPrompt,
  isModelSelectionState,
  processVoiceUtterance,
  type VoiceEffect,
  type VoiceFlowState,
  type VoiceStateSnapshot,
} from "../services/voiceSignals";
import type { AgentMode, CommandMode } from "../types/protocol";
import type { FeedEntry, UseBrogrammerSessionResult } from "./useBrogrammerSession";
import { useVoiceRecorder, type RecorderStatus } from "./useVoiceRecorder";

export interface UseVoiceAssistantOptions {
  projectName: string;
  session: UseBrogrammerSessionResult;
  settings: AppSettings;
  autoStartListening: boolean;
  mode: CommandMode;
  setMode: (next: CommandMode) => void;
  agentMode: AgentMode;
  draft: string;
  setDraft: (next: string) => void;
}

export interface UseVoiceAssistantResult {
  voiceFlow: VoiceStateSnapshot;
  speakerMuted: boolean;
  speaking: boolean;
  speakingEntryId: string | null;
  polishing: boolean;
  voiceNotice: string | null;
  recorderStatus: RecorderStatus;
  recorderError: string | null;
  micPill: ReturnType<typeof getMicStatusPill>;
  handleManualDraftChange: (nextDraft: string) => void;
  handleModeChange: (nextMode: CommandMode) => void;
  handleToggleMic: () => void;
  handleToggleMute: () => void;
  handleReadAloudEntry: (entry: FeedEntry) => void;
  handleStopReadAloud: () => void;
  loadPromptIntoDraft: (text: string, targetMode: CommandMode) => void;
  prepareStartPlanDraft: () => void;
  resetAfterCommandSend: () => void;
  stopVoiceResources: () => void;
}

/**
 * Orchestrate continuous STT recording, TTS cues, Gemini draft polish/revision,
 * voice confirmation countdowns, and spoken reply readback.
 */
export function useVoiceAssistant({
  projectName,
  session,
  settings,
  autoStartListening,
  mode,
  setMode,
  agentMode,
  draft,
  setDraft,
}: UseVoiceAssistantOptions): UseVoiceAssistantResult {
  const [voiceFlow, setVoiceFlow] = useState(() => createVoiceState("agent"));
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingEntryId, setSpeakingEntryId] = useState<string | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const voiceFlowRef = useRef(voiceFlow);
  voiceFlowRef.current = voiceFlow;
  const agentModeRef = useRef(agentMode);
  agentModeRef.current = agentMode;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const speakerRef = useRef<EchoGuardedSpeaker | null>(null);
  const autoStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const editRequestIdRef = useRef(0);
  const polishRequestIdRef = useRef(0);
  const polishAbortRef = useRef<AbortController | null>(null);
  const idlePolishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPolishedDraftRef = useRef<string | null>(null);
  const lastPolishedModeRef = useRef<CommandMode | null>(null);
  const draftUpdatedByVoiceRef = useRef(false);
  const spokenTaskIdsRef = useRef<Set<string>>(new Set());
  const voiceMenuRef = useRef<VoiceModelMenuContext | null>(null);

  const cancelPendingPolish = useCallback((options?: { resetLastPolished?: boolean }) => {
    if (idlePolishTimerRef.current !== null) {
      clearTimeout(idlePolishTimerRef.current);
      idlePolishTimerRef.current = null;
    }
    if (polishAbortRef.current) {
      polishAbortRef.current.abort();
      polishAbortRef.current = null;
    }
    polishRequestIdRef.current += 1;
    setPolishing(false);
    if (options?.resetLastPolished) {
      lastPolishedDraftRef.current = null;
      lastPolishedModeRef.current = null;
    }
  }, []);

  const handleManualDraftChange = useCallback(
    (nextDraft: string) => {
      draftUpdatedByVoiceRef.current = false;
      cancelPendingPolish({ resetLastPolished: true });
      const cleared = nextDraft.trim().length === 0;
      if (!cleared && recorderRef.current?.isListening) {
        void recorderRef.current.pause();
      }
      setDraft(nextDraft);
      setVoiceFlow((prev) => ({
        ...prev,
        draft: nextDraft,
        flowState:
          prev.flowState === "polishing_send" || prev.flowState === "confirm_send"
            ? "normal"
            : prev.flowState,
        confirmExpiresAt:
          prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
      }));
    },
    [cancelPendingPolish, setDraft],
  );

  const handleModeChange = useCallback(
    (nextMode: CommandMode) => {
      cancelPendingPolish({ resetLastPolished: true });
      setMode(nextMode);
      setVoiceFlow((prev) => ({
        ...prev,
        mode: nextMode,
        flowState: prev.flowState === "polishing_send" ? "normal" : prev.flowState,
      }));
    },
    [cancelPendingPolish, setMode],
  );

  const speakConfirmationCue = useCallback((cue: string, expectedFlow: VoiceFlowState) => {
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
  }, []);

  const runDraftPolish = useCallback(
    async (baseDraft: string, targetMode: CommandMode, forSend: boolean) => {
      cancelPendingPolish();
      const requestId = polishRequestIdRef.current;
      const controller = new AbortController();
      polishAbortRef.current = controller;
      setPolishing(true);
      let failoverNotice: string | null = null;
      try {
        const res = await polishDraftForSend(
          {
            rawDraft: baseDraft,
            mode: targetMode,
            projectName,
            contextFiles: sessionRef.current.contextFiles,
            settings: settingsRef.current,
          },
          {
            signal: controller.signal,
            onFailover: (notice) => {
              failoverNotice = notice;
              if (mountedRef.current && requestId === polishRequestIdRef.current) {
                setVoiceNotice(notice);
              }
            },
          },
        );
        if (
          !mountedRef.current ||
          requestId !== polishRequestIdRef.current ||
          voiceFlowRef.current.draft !== baseDraft ||
          voiceFlowRef.current.mode !== targetMode
        ) {
          return;
        }
        if (res.ok && res.status === "no_command") {
          lastPolishedDraftRef.current = null;
          lastPolishedModeRef.current = null;
          draftUpdatedByVoiceRef.current = false;
          setDraft("");
          setVoiceFlow((prev) => ({
            ...prev,
            flowState: "normal",
            draft: "",
            planPrefixArmed: false,
            confirmExpiresAt: null,
          }));
          setVoiceNotice(forSend ? VOICE_CUES.noShellCommand : res.notice);
          if (forSend) {
            void speakerRef.current?.speak(VOICE_CUES.noShellCommand);
          }
          return;
        }
        if (res.ok) {
          lastPolishedDraftRef.current = res.draft;
          lastPolishedModeRef.current = targetMode;
          draftUpdatedByVoiceRef.current = false;
          setDraft(res.draft);
          if (forSend) {
            setVoiceFlow((prev) => ({
              ...prev,
              flowState: "confirm_send",
              draft: res.draft,
              planPrefixArmed: false,
              confirmExpiresAt: null,
            }));
            setVoiceNotice(failoverNotice ?? "Prompt polished.");
            speakConfirmationCue(VOICE_CUES.sendConfirmPolished, "confirm_send");
          } else {
            setVoiceFlow((prev) => ({ ...prev, draft: res.draft, planPrefixArmed: false }));
            setVoiceNotice(failoverNotice ?? "Prompt revised.");
          }
          return;
        }
        if (res.reason !== "aborted") {
          draftUpdatedByVoiceRef.current = false;
          setVoiceNotice(res.notice);
          if (forSend) {
            setVoiceFlow((prev) => ({
              ...prev,
              flowState: "confirm_send",
              confirmExpiresAt: null,
            }));
            speakConfirmationCue(VOICE_CUES.sendConfirm, "confirm_send");
          }
        }
      } finally {
        if (polishAbortRef.current === controller) {
          polishAbortRef.current = null;
        }
        if (mountedRef.current && requestId === polishRequestIdRef.current) {
          setPolishing(false);
        }
      }
    },
    [cancelPendingPolish, projectName, setDraft, speakConfirmationCue],
  );

  const applyVoiceMenuStep = useCallback(
    (out: VoiceMenuStepOutput) => {
      voiceMenuRef.current = out.context;
      if (out.feedTitle && out.feedBody) {
        sessionRef.current.appendLocalInfo(out.feedTitle, out.feedBody);
      }
      if (out.appliedSelection) {
        sessionRef.current.setModelSelection(out.appliedSelection);
        setVoiceNotice(`Model: ${formatModelSelectionLabel(out.appliedSelection)}`);
      }
      setVoiceFlow((prev) => ({
        ...prev,
        flowState: out.nextFlowState,
        confirmExpiresAt: null,
      }));
      if (isModelSelectionState(out.nextFlowState)) {
        speakConfirmationCue(out.spokenCue, out.nextFlowState);
      } else if (out.spokenCue) {
        void speakerRef.current?.speak(out.spokenCue);
      }
    },
    [speakConfirmationCue],
  );

  const startVoiceModelMenuFlow = useCallback(async () => {
    setVoiceNotice("Fetching live agy models...");
    const rawModels = await sessionRef.current.refreshModels(true);
    if (!mountedRef.current) {
      return;
    }
    const families = groupModelOptions(rawModels);
    if (families.length === 0) {
      voiceMenuRef.current = null;
      setVoiceFlow((prev) => ({ ...prev, flowState: "normal", confirmExpiresAt: null }));
      setVoiceNotice(VOICE_CUES.modelsUnavailable);
      void speakerRef.current?.speak(VOICE_CUES.modelsUnavailable);
      return;
    }
    setVoiceNotice(null);
    applyVoiceMenuStep(startVoiceModelMenu(families));
  }, [applyVoiceMenuStep]);

  const applyEffects = useCallback(
    (effects: readonly VoiceEffect[]) => {
      for (const effect of effects) {
        if (effect.type === "set_draft") {
          setDraft(effect.draft);
          const hasText = effect.draft.trim().length > 0;
          draftUpdatedByVoiceRef.current = hasText;
          if (!hasText) {
            cancelPendingPolish({ resetLastPolished: true });
          }
        } else if (effect.type === "set_mode") {
          cancelPendingPolish({ resetLastPolished: true });
          setMode(effect.mode);
        } else if (effect.type === "cancel_polish") {
          cancelPendingPolish();
        } else if (effect.type === "request_polish_for_send") {
          void runDraftPolish(effect.draft, effect.mode, true);
        } else if (effect.type === "dispatch_command") {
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
              cancelPendingPolish({ resetLastPolished: true });
              draftUpdatedByVoiceRef.current = false;
              setDraft("");
              setVoiceNotice(null);
            }
          }
        } else if (effect.type === "request_edit_revision") {
          const requestId = ++editRequestIdRef.current;
          const baseDraft = effect.currentDraft;
          const activeMode = voiceFlowRef.current.mode;
          setVoiceNotice("Revising draft with Gemini...");
          let failoverNotice: string | null = null;
          void reviseDraftWithGemini(
            {
              currentDraft: baseDraft,
              editInstruction: effect.editInstruction,
              mode: activeMode,
              settings: settingsRef.current,
            },
            {
              onFailover: (notice) => {
                failoverNotice = notice;
              },
            },
          ).then((res) => {
            if (
              !mountedRef.current ||
              requestId !== editRequestIdRef.current ||
              voiceFlowRef.current.draft !== baseDraft
            ) {
              return;
            }
            if (res.ok) {
              draftUpdatedByVoiceRef.current = false;
              lastPolishedDraftRef.current = res.draft;
              lastPolishedModeRef.current = activeMode;
              setDraft(res.draft);
              setVoiceFlow((prev) => ({ ...prev, draft: res.draft }));
              setVoiceNotice(failoverNotice ?? "Draft updated. Review or say Send.");
              void speakerRef.current?.speak("Draft updated. Review or say Send.");
            } else {
              setVoiceNotice(res.notice);
            }
          });
        } else if (effect.type === "request_change_model") {
          cancelPendingPolish({ resetLastPolished: true });
          void startVoiceModelMenuFlow();
        } else if (effect.type === "request_effort_shortcut") {
          const families = groupModelOptions(sessionRef.current.models);
          const resolved = resolveEffortShortcut(
            sessionRef.current.modelSelection,
            families,
            effect.effort,
          );
          if (resolved.ok) {
            sessionRef.current.setModelSelection(resolved.nextSelection);
            setVoiceNotice(`Model: ${formatModelSelectionLabel(resolved.nextSelection)}`);
          } else {
            setVoiceNotice(resolved.spokenCue);
          }
          void speakerRef.current?.speak(resolved.spokenCue);
        } else if (effect.type === "select_voice_choice") {
          const ctx = voiceMenuRef.current;
          if (!ctx) {
            setVoiceFlow((prev) => ({ ...prev, flowState: "normal", confirmExpiresAt: null }));
            continue;
          }
          applyVoiceMenuStep(
            stepVoiceModelMenu(
              ctx,
              sessionRef.current.modelSelection,
              effect.step,
              effect.choiceIndex,
            ),
          );
        } else if (effect.type === "timeout_voice_choice") {
          const ctx = voiceMenuRef.current;
          if (ctx) {
            applyVoiceMenuStep(
              stepVoiceModelMenu(ctx, sessionRef.current.modelSelection, effect.step, null),
            );
          }
        } else if (effect.type === "stop_active") {
          if (sessionRef.current.activeTaskId !== null) {
            sessionRef.current.cancelActiveTask();
          } else {
            void recorderRef.current.stop();
          }
        } else if (effect.type === "stop_session_now") {
          cancelPendingPolish({ resetLastPolished: true });
          void speakerRef.current?.dispose();
          void recorderRef.current.stop();
          if (sessionRef.current.status === "connected") {
            sessionRef.current.endSession();
          } else {
            sessionRef.current.disconnectLocally();
          }
        }
      }
    },
    [
      applyVoiceMenuStep,
      cancelPendingPolish,
      runDraftPolish,
      setDraft,
      setMode,
      startVoiceModelMenuFlow,
    ],
  );

  const handleVoiceUtterance = useCallback(
    (utterance: string) => {
      const now = Date.now();
      setNowMs(now);
      const current = voiceFlowRef.current;
      const alreadyPolished =
        lastPolishedDraftRef.current === current.draft &&
        lastPolishedModeRef.current === current.mode;
      const shouldPolishOnSend =
        settingsRef.current.autoReviseBeforeSend &&
        hasConfiguredGeminiKey(settingsRef.current) &&
        !alreadyPolished;
      const transition = processVoiceUtterance(current, utterance, now, {
        taskRunning: sessionRef.current.activeTaskId !== null,
        shouldPolishOnSend,
        deferConfirmTimer: true,
        pauseExpiry: recorderRef.current.status === "transcribing",
        maxChoiceCount: voiceMenuRef.current?.maxChoiceCount,
      });
      setVoiceFlow(transition.nextState);
      setVoiceNotice(transition.notice ?? null);
      if (transition.nextState.flowState === "normal" && !isModelSelectionState(current.flowState)) {
        voiceMenuRef.current = null;
      }
      applyEffects(transition.effects);
      if (transition.spokenCue) {
        const nextFlow = transition.nextState.flowState;
        if (
          nextFlow === "confirm_send" ||
          nextFlow === "confirm_stop" ||
          nextFlow === "confirm_stop_session" ||
          isModelSelectionState(nextFlow)
        ) {
          speakConfirmationCue(transition.spokenCue, nextFlow);
        } else {
          void speakerRef.current?.speak(transition.spokenCue);
        }
      }
    },
    [applyEffects, speakConfirmationCue],
  );

  const recorder = useVoiceRecorder(handleVoiceUtterance, {
    continuous: true,
    getPrompt: () => getWhisperPrompt(voiceFlowRef.current.flowState),
  });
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
      cancelPendingPolish();
      void speakerRef.current?.dispose();
    };
  }, [cancelPendingPolish]);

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
      settings: settingsRef.current,
      speaker: speakerRef.current,
      isStillActive: () => mountedRef.current && settingsRef.current.spokenReadback,
      onNotice: (msg) => setVoiceNotice(msg),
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
      } else {
        await recorderRef.current.start();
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
        applyEffects(expired.effects);
        if (expired.spokenCue) {
          void speakerRef.current?.speak(expired.spokenCue);
        }
      }
    }, 250);
    return () => clearInterval(timer);
  }, [voiceFlow.confirmExpiresAt, applyEffects]);

  useEffect(() => {
    if (recorder.isSpeechActive || recorder.status === "transcribing") {
      if (voiceFlowRef.current.flowState !== "polishing_send") {
        cancelPendingPolish();
      }
      return;
    }
    const alreadyPolished =
      lastPolishedDraftRef.current === draft && lastPolishedModeRef.current === mode;
    if (
      !draftUpdatedByVoiceRef.current ||
      voiceFlow.flowState !== "normal" ||
      !settings.autoReviseBeforeSend ||
      !hasConfiguredGeminiKey(settings) ||
      !draft.trim() ||
      alreadyPolished ||
      polishing
    ) {
      return;
    }
    idlePolishTimerRef.current = setTimeout(() => {
      idlePolishTimerRef.current = null;
      void runDraftPolish(draft, mode, false);
    }, IDLE_POLISH_DEBOUNCE_MS);
    return () => {
      if (idlePolishTimerRef.current !== null) {
        clearTimeout(idlePolishTimerRef.current);
        idlePolishTimerRef.current = null;
      }
    };
  }, [
    draft,
    mode,
    voiceFlow.flowState,
    recorder.isSpeechActive,
    recorder.status,
    settings.autoReviseBeforeSend,
    settings.geminiApiKey,
    settings.geminiBackupApiKey,
    polishing,
    cancelPendingPolish,
    runDraftPolish,
  ]);

  const handleToggleMic = useCallback(() => {
    if (speaking) {
      void speakerRef.current?.interrupt();
      return;
    }
    if (voiceFlowRef.current.flowState === "confirm_send") {
      const confirmed = confirmSendManually(
        voiceFlowRef.current,
        sessionRef.current.activeTaskId !== null,
      );
      setVoiceFlow(confirmed.nextState);
      setVoiceNotice(null);
      applyEffects(confirmed.effects);
      if (confirmed.spokenCue) {
        void speakerRef.current?.speak(confirmed.spokenCue);
      }
      return;
    }
    if (recorder.status === "paused") {
      if (!isNativeSttAvailable()) {
        setVoiceNotice(OFFLINE_STT_UNAVAILABLE_MESSAGE);
        return;
      }
      void recorder.resume();
    } else if (recorder.isListening) {
      void recorder.pause();
    } else if (recorder.status === "idle") {
      if (!isNativeSttAvailable()) {
        setVoiceNotice(OFFLINE_STT_UNAVAILABLE_MESSAGE);
        return;
      }
      void recorder.start();
    }
  }, [speaking, recorder, applyEffects]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    void speakerRef.current?.setMuted(nextMuted);
  }, [speakerMuted]);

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
      cancelPendingPolish({ resetLastPolished: true });
      draftUpdatedByVoiceRef.current = false;
      setDraft(text);
      setVoiceFlow((prev) => ({
        ...prev,
        mode: targetMode,
        draft: text,
        flowState: prev.flowState === "polishing_send" ? "normal" : prev.flowState,
      }));
    },
    [cancelPendingPolish, mode, setDraft, setMode],
  );

  const prepareStartPlanDraft = useCallback(() => {
    cancelPendingPolish({ resetLastPolished: true });
    draftUpdatedByVoiceRef.current = false;
    if (mode !== "agent") {
      setMode("agent");
    }
    setDraft("/plan ");
    setVoiceFlow((prev) => ({
      ...prev,
      mode: "agent",
      draft: "/plan ",
      planPrefixArmed: false,
      flowState:
        prev.flowState === "polishing_send" || prev.flowState === "confirm_send"
          ? "normal"
          : prev.flowState,
      confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
    }));
  }, [cancelPendingPolish, mode, setDraft, setMode]);

  const resetAfterCommandSend = useCallback(() => {
    draftUpdatedByVoiceRef.current = false;
    cancelPendingPolish({ resetLastPolished: true });
    setVoiceNotice(null);
    setVoiceFlow((prev) => ({
      ...prev,
      draft: "",
      flowState:
        prev.flowState === "polishing_send" || prev.flowState === "confirm_send"
          ? "normal"
          : prev.flowState,
      confirmExpiresAt: prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
    }));
  }, [cancelPendingPolish]);

  const stopVoiceResources = useCallback(() => {
    cancelPendingPolish({ resetLastPolished: true });
    void speakerRef.current?.dispose();
    void recorderRef.current.stop();
  }, [cancelPendingPolish]);

  const remainingSec =
    voiceFlow.confirmExpiresAt !== null
      ? Math.max(0, Math.ceil((voiceFlow.confirmExpiresAt - nowMs) / 1000))
      : 0;
  const micPill = getMicStatusPill({
    recorderStatus: recorder.status,
    flowState: voiceFlow.flowState,
    speaking,
    remainingSec,
    polishing,
  });

  return {
    voiceFlow,
    speakerMuted,
    speaking,
    speakingEntryId,
    polishing,
    voiceNotice,
    recorderStatus: recorder.status,
    recorderError: recorder.error,
    micPill,
    handleManualDraftChange,
    handleModeChange,
    handleToggleMic,
    handleToggleMute,
    handleReadAloudEntry,
    handleStopReadAloud,
    loadPromptIntoDraft,
    prepareStartPlanDraft,
    resetAfterCommandSend,
    stopVoiceResources,
  };
}
