import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { CommandComposer } from "./src/components/CommandComposer";
import { ConfirmActionModal } from "./src/components/ConfirmActionModal";
import { EditSummaryCard } from "./src/components/EditSummaryCard";
import { EndSessionModal } from "./src/components/EndSessionModal";
import { ModeToolbar } from "./src/components/ModeToolbar";
import { ModelPickerModal } from "./src/components/ModelPickerModal";
import { OutputStreamView } from "./src/components/OutputStreamView";
import { QrScannerScreen } from "./src/components/QrScannerScreen";
import { SessionPickerModal } from "./src/components/SessionPickerModal";
import { SettingsModal } from "./src/components/SettingsModal";
import { UsageModal } from "./src/components/UsageModal";
import { useBrogrammerSession } from "./src/hooks/useBrogrammerSession";
import { useKeyboardVisible } from "./src/hooks/useKeyboardVisible";
import { useVoiceRecorder } from "./src/hooks/useVoiceRecorder";
import { verifyPairing } from "./src/services/api";
import {
  IDLE_POLISH_DEBOUNCE_MS,
  polishDraftForSend,
  resetGeminiFailoverState,
  reviseDraftWithGemini,
  speakCompletedEntry,
} from "./src/services/gemini";
import {
  getKeyboardAvoidingConfig,
  getKeyboardAwareBottomPadding,
  getSafeAreaPadding,
} from "./src/services/layout";
import {
  formatModelSelectionLabel,
  formatQuotaPill,
  groupModelOptions,
  resolveEffortShortcut,
  selectQuotaBucketForSelection,
  startVoiceModelMenu,
  stepVoiceModelMenu,
  type VoiceMenuStepOutput,
  type VoiceModelMenuContext,
} from "./src/services/models";
import {
  shouldAutoStartListening,
  shouldShowReconnectBanner,
} from "./src/services/pairingFlow";
import { formatActiveChatLabel } from "./src/services/sessions";
import {
  DEFAULT_APP_SETTINGS,
  clearGeminiApiKey,
  clearGeminiBackupApiKey,
  hasConfiguredGeminiKey,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "./src/services/settings";
import { EchoGuardedSpeaker } from "./src/services/speechCue";
import { clearPairing, loadPairing } from "./src/services/storage";
import { validateCommand } from "./src/services/validation";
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
} from "./src/services/voiceSignals";
import type {
  AgentMode,
  CommandMode,
  PairVerifyResponse,
  PairingQR,
} from "./src/types/protocol";

interface PairedState {
  qr: PairingQR;
  host: PairVerifyResponse;
  pairingConfirmed: boolean;
}

function SessionWorkspace({
  paired,
  settings,
  autoStartListening,
  onUnpair,
  onOpenSettings,
}: {
  paired: PairedState;
  settings: AppSettings;
  autoStartListening: boolean;
  onUnpair: () => void;
  onOpenSettings: () => void;
}) {
  const session = useBrogrammerSession(paired.qr, paired.host, onUnpair);
  const [mode, setMode] = useState<CommandMode>("agent");
  const [agentMode, setAgentMode] = useState<AgentMode>("safe");
  const [draft, setDraft] = useState("");
  const [voiceFlow, setVoiceFlow] = useState(() => createVoiceState("agent"));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [usageModalOpen, setUsageModalOpen] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);

  const voiceFlowRef = useRef(voiceFlow);
  voiceFlowRef.current = voiceFlow;
  const agentModeRef = useRef(agentMode);
  agentModeRef.current = agentMode;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const speakerRef = useRef<EchoGuardedSpeaker | null>(null);
  const autoStartedRef = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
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

  const modelFamilies = useMemo(() => groupModelOptions(session.models), [session.models]);

  const cancelPendingPolish = useCallback(
    (options?: { resetLastPolished?: boolean }) => {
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
    },
    [],
  );

  const handleManualDraftChange = useCallback(
    (nextDraft: string) => {
      draftUpdatedByVoiceRef.current = false;
      cancelPendingPolish({ resetLastPolished: true });
      setDraft(nextDraft);
      setVoiceFlow((prev) => ({
        ...prev,
        draft: nextDraft,
        flowState: prev.flowState === "polishing_send" ? "normal" : prev.flowState,
      }));
    },
    [cancelPendingPolish],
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
            projectName: paired.host.project_name,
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
    [cancelPendingPolish, paired.host.project_name, speakConfirmationCue],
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
            cancelPendingPolish({ resetLastPolished: true });
            draftUpdatedByVoiceRef.current = false;
            setDraft("");
            sessionRef.current.sendCommand(check.cleaned, effect.mode, agentModeRef.current);
            setVoiceNotice(null);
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
    [applyVoiceMenuStep, cancelPendingPolish, runDraftPolish, startVoiceModelMenuFlow],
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
      onSpeakingChange: setSpeaking,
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
    if (speakable.length === 0) {
      return;
    }
    const speaker = speakerRef.current;
    if (!speaker) {
      return;
    }
    const latestEntry = speakable[speakable.length - 1];
    void speakCompletedEntry({
      entry: latestEntry,
      settings: settingsRef.current,
      speaker,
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
      await recorderRef.current.start();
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
      setNowMs(now);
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

  function handleToggleMic() {
    if (recorder.status === "paused") {
      void recorder.resume();
    } else if (recorder.isListening) {
      void recorder.pause();
    } else if (recorder.status === "idle") {
      void recorder.start();
    }
  }

  function handleToggleMute() {
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    void speakerRef.current?.setMuted(nextMuted);
  }

  const remainingSec =
    voiceFlow.confirmExpiresAt !== null
      ? Math.max(1, Math.ceil((voiceFlow.confirmExpiresAt - nowMs) / 1000))
      : 0;
  const micPill = getMicStatusPill({
    recorderStatus: recorder.status,
    flowState: voiceFlow.flowState,
    speaking,
    remainingSec,
    polishing,
  });

  const activeChatLabel = formatActiveChatLabel(
    session.activeConversationId,
    session.sessions,
  );
  const activeModelLabel = formatModelSelectionLabel(session.modelSelection);
  const activeQuotaBucket = selectQuotaBucketForSelection(
    session.modelSelection,
    session.usage,
  );
  const quotaPill = mode === "agent" ? formatQuotaPill(activeQuotaBucket) : null;
  const statusColor =
    session.status === "connected"
      ? "#34D399"
      : session.status === "reconnecting"
        ? "#FBBF24"
        : "#94A3B8";
  const keyboardVisible = useKeyboardVisible();
  const keyboardConfig = getKeyboardAvoidingConfig(Platform.OS);
  const safeArea = getSafeAreaPadding(Platform.OS, RNStatusBar.currentHeight);
  const bottomInset = getKeyboardAwareBottomPadding(safeArea.paddingBottom, keyboardVisible);

  return (
    <KeyboardAvoidingView
      style={styles.workspace}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <View style={[styles.header, { paddingTop: safeArea.paddingTop }]}>
        <View style={styles.headerLeft}>
          <Text style={styles.projectTitle} numberOfLines={1} ellipsizeMode="tail">
            {paired.host.project_name}
          </Text>
          <Text style={[styles.statusText, { color: statusColor }]} numberOfLines={1} ellipsizeMode="tail">
            {session.status.toUpperCase()} • {paired.qr.ip}:{paired.qr.port}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable style={styles.settingsBtn} onPress={onOpenSettings}>
            <Text style={styles.settingsBtnText}>Settings</Text>
          </Pressable>
          <Pressable style={styles.endSessionBtn} onPress={() => setEndModalOpen(true)}>
            <Text style={styles.endSessionText}>End Session</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.voiceBar}>
        <Pressable
          style={[styles.statusPill, { backgroundColor: micPill.bgColor, borderColor: micPill.color }]}
          accessibilityLabel={
            speaking
              ? "Speaking. Tap to stop."
              : voiceFlow.flowState === "confirm_send"
                ? "Confirm Send. Tap to send now."
                : micPill.label
          }
          onPress={() => {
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
            }
          }}
        >
          <Text style={[styles.statusPillText, { color: micPill.color }]}>{micPill.label}</Text>
        </Pressable>
        <View style={styles.voiceBarRight}>
          {quotaPill ? (
            <Pressable
              style={[
                styles.quotaPill,
                { backgroundColor: quotaPill.bgColor, borderColor: quotaPill.color },
              ]}
              onPress={() => {
                void session.refreshUsage();
                setUsageModalOpen(true);
              }}
            >
              <Text style={[styles.quotaPillText, { color: quotaPill.color }]} numberOfLines={1}>
                {quotaPill.label}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            style={[styles.muteBtn, speakerMuted ? styles.muteBtnMuted : undefined]}
            onPress={handleToggleMute}
          >
            <Text style={styles.muteBtnText}>{speakerMuted ? "Muted" : "Speaker On"}</Text>
          </Pressable>
        </View>
      </View>

      {shouldShowReconnectBanner(session.status) ? (
        <View style={styles.reconnectBanner}>
          <Text style={styles.reconnectText}>
            {session.status === "reconnecting"
              ? "Reconnecting to laptop host..."
              : "Disconnected from laptop host."}
          </Text>
          <Pressable
            style={styles.reconnectUnpairBtn}
            onPress={() => {
              cancelPendingPolish({ resetLastPolished: true });
              void speakerRef.current?.dispose();
              void recorder.stop();
              session.disconnectLocally();
            }}
          >
            <Text style={styles.reconnectUnpairText}>Disconnect Locally</Text>
          </Pressable>
        </View>
      ) : null}

      <ModeToolbar
        mode={mode}
        agentMode={agentMode}
        activeChatLabel={activeChatLabel}
        activeModelLabel={activeModelLabel}
        disabled={session.activeTaskId !== null}
        onModeChange={(nextMode) => {
          cancelPendingPolish({ resetLastPolished: true });
          setMode(nextMode);
          setVoiceFlow((prev) => ({
            ...prev,
            mode: nextMode,
            flowState: prev.flowState === "polishing_send" ? "normal" : prev.flowState,
          }));
        }}
        onAgentModeChange={setAgentMode}
        onOpenSessions={() => {
          void session.refreshMetadata();
          setPickerOpen(true);
        }}
        onOpenModels={() => {
          void session.refreshModels(false);
          setModelPickerOpen(true);
        }}
      />

      <OutputStreamView
        entries={session.entries}
        renderEditCard={(entry) =>
          entry.editSummary ? (
            <EditSummaryCard
              summary={entry.editSummary}
              revertResult={entry.revertResult}
              reverting={session.revertingTaskIds.has(entry.taskId)}
              onRevert={session.revertTask}
            />
          ) : null
        }
      />

      <CommandComposer
        mode={mode}
        taskRunning={session.activeTaskId !== null}
        draft={draft}
        onDraftChange={handleManualDraftChange}
        contextFiles={session.contextFiles}
        bottomInset={bottomInset}
        voiceStatus={recorder.status}
        voiceError={recorder.error}
        voiceNotice={voiceNotice}
        keyboardVisible={keyboardVisible}
        onToggleMic={handleToggleMic}
        onSend={(text) => {
          draftUpdatedByVoiceRef.current = false;
          cancelPendingPolish({ resetLastPolished: true });
          setVoiceFlow((prev) => ({
            ...prev,
            flowState: prev.flowState === "polishing_send" ? "normal" : prev.flowState,
          }));
          session.sendCommand(text, mode, agentMode);
        }}
        onCancelTask={session.cancelActiveTask}
      />

      <SessionPickerModal
        visible={pickerOpen}
        sessions={session.sessions}
        activeConversationId={session.activeConversationId}
        onSelect={session.setActiveConversationId}
        onRefresh={() => void session.refreshMetadata()}
        onClose={() => setPickerOpen(false)}
      />

      <ModelPickerModal
        visible={modelPickerOpen}
        families={modelFamilies}
        selection={session.modelSelection}
        loading={session.modelsLoading}
        error={session.modelsError}
        onSelect={session.setModelSelection}
        onRefresh={() => void session.refreshModels(true)}
        onClose={() => setModelPickerOpen(false)}
      />

      <UsageModal
        visible={usageModalOpen}
        usage={session.usage}
        loading={session.usageLoading}
        error={session.usageError}
        onRefresh={() => void session.refreshUsage()}
        onClose={() => setUsageModalOpen(false)}
      />

      <ConfirmActionModal
        request={session.pendingConfirm}
        onRespond={session.respondConfirm}
      />

      <EndSessionModal
        visible={endModalOpen}
        projectName={paired.host.project_name}
        onCancel={() => setEndModalOpen(false)}
        onConfirmEnd={() => {
          setEndModalOpen(false);
          cancelPendingPolish({ resetLastPolished: true });
          void speakerRef.current?.dispose();
          void recorder.stop();
          session.endSession();
        }}
        onDisconnectLocally={() => {
          setEndModalOpen(false);
          cancelPendingPolish({ resetLastPolished: true });
          void speakerRef.current?.dispose();
          void recorder.stop();
          session.disconnectLocally();
        }}
      />
      <StatusBar style="light" />
    </KeyboardAvoidingView>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [paired, setPaired] = useState<PairedState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsLoadError, setSettingsLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const storedSettings = await loadSettings();
        if (active) {
          setSettings(storedSettings);
          setSettingsLoadError(null);
        }
      } catch (err) {
        if (active) {
          setSettingsLoadError(
            err instanceof Error ? err.message : "Could not load saved settings.",
          );
        }
      }

      try {
        const stored = await loadPairing();
        if (!stored || !active) {
          return;
        }
        const host = await verifyPairing(stored);
        if (active) {
          setPaired({ qr: stored, host, pairingConfirmed: false });
        }
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err.message : "Could not reconnect to host.");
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

  async function handleUnpair() {
    await clearPairing();
    setPaired(null);
    setBootError(null);
  }

  async function handleSaveSettings(next: AppSettings) {
    const saved = await saveSettings(next);
    setSettings(saved);
    setSettingsLoadError(null);
    resetGeminiFailoverState();
  }

  async function handleClearApiKey() {
    await clearGeminiApiKey();
    setSettings((prev) => ({ ...prev, geminiApiKey: "" }));
    resetGeminiFailoverState();
  }

  async function handleClearBackupApiKey() {
    await clearGeminiBackupApiKey();
    setSettings((prev) => ({ ...prev, geminiBackupApiKey: "" }));
    resetGeminiFailoverState();
  }

  if (booting) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#38BDF8" />
        <Text style={styles.subtitle}>Checking saved laptop pairing...</Text>
        <StatusBar style="light" />
      </View>
    );
  }

  return (
    <>
      {!paired ? (
        <>
          <QrScannerScreen
            initialError={bootError}
            onOpenSettings={() => setSettingsOpen(true)}
            onPaired={(qr, host, options) => {
              setBootError(null);
              setPaired({
                qr,
                host,
                pairingConfirmed: Boolean(options?.pairingConfirmed),
              });
            }}
          />
          <StatusBar style="light" />
        </>
      ) : (
        <SessionWorkspace
          paired={paired}
          settings={settings}
          autoStartListening={shouldAutoStartListening(paired.pairingConfirmed, settings)}
          onUnpair={() => void handleUnpair()}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <SettingsModal
        visible={settingsOpen}
        settings={settings}
        loadError={settingsLoadError}
        onSave={handleSaveSettings}
        onClearApiKey={handleClearApiKey}
        onClearBackupApiKey={handleClearBackupApiKey}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    backgroundColor: "#0B0F17",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  workspace: {
    flex: 1,
    backgroundColor: "#0B0F17",
  },
  header: {
    paddingBottom: 12,
    paddingHorizontal: 16,
    backgroundColor: "#111827",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  settingsBtn: {
    borderColor: "#334155",
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  settingsBtnText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "600",
  },
  projectTitle: {
    color: "#F8FAFC",
    fontSize: 18,
    fontWeight: "700",
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
  },
  subtitle: {
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
  },
  endSessionBtn: {
    borderColor: "#991B1B",
    backgroundColor: "#450A0A",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  endSessionText: {
    color: "#FECACA",
    fontSize: 12,
    fontWeight: "700",
  },
  reconnectBanner: {
    backgroundColor: "#422006",
    borderBottomColor: "#B45309",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  reconnectText: {
    flex: 1,
    color: "#FDE68A",
    fontSize: 12,
    fontWeight: "600",
  },
  reconnectUnpairBtn: {
    backgroundColor: "#450A0A",
    borderColor: "#991B1B",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  reconnectUnpairText: {
    color: "#FECACA",
    fontSize: 11,
    fontWeight: "700",
  },
  voiceBar: {
    backgroundColor: "#0F172A",
    borderBottomColor: "#1E293B",
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  voiceBarRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  quotaPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexShrink: 1,
  },
  quotaPillText: {
    fontSize: 10,
    fontWeight: "700",
  },
  muteBtn: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  muteBtnMuted: {
    backgroundColor: "#3F1D2B",
    borderColor: "#F43F5E",
  },
  muteBtnText: {
    color: "#E2E8F0",
    fontSize: 11,
    fontWeight: "600",
  },
});
