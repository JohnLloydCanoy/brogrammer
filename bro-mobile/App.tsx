import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { CommandComposer } from "./src/components/CommandComposer";
import { ConfirmActionModal } from "./src/components/ConfirmActionModal";
import { EditSummaryCard } from "./src/components/EditSummaryCard";
import { EndSessionModal } from "./src/components/EndSessionModal";
import { FileTreeModal } from "./src/components/FileTreeModal";
import { ModeToolbar } from "./src/components/ModeToolbar";
import { ModelPickerModal } from "./src/components/ModelPickerModal";
import { OutputStreamView } from "./src/components/OutputStreamView";
import { PlanDrawerModal } from "./src/components/PlanDrawerModal";
import { QrScannerScreen } from "./src/components/QrScannerScreen";
import { SessionPickerModal } from "./src/components/SessionPickerModal";
import { SettingsModal } from "./src/components/SettingsModal";
import { SlashCommandsModal, type SlashModalTab } from "./src/components/SlashCommandsModal";
import { useBrogrammerSession, type FeedEntry } from "./src/hooks/useBrogrammerSession";
import { useKeyboardVisible } from "./src/hooks/useKeyboardVisible";
import { useVoiceRecorder } from "./src/hooks/useVoiceRecorder";
import { verifyPairing } from "./src/services/api";
import {
  insertFileMentionsIntoDraft,
  type FileMentionTemplate,
} from "./src/services/fileTree";
import {
  IDLE_POLISH_DEBOUNCE_MS,
  buildDirectReadAloudText,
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
  groupModelOptions,
  resolveEffortShortcut,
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
import {
  PLAN_APPROVE_PROMPT,
  buildPlanRevisionPrompt,
} from "./src/services/planDrawerHelpers";
import { shouldRenderEditSummary } from "./src/services/reviewHelpers";
import {
  applySlashCommandToDraft,
  matchLocalSlashAction,
  mergeSlashCommands,
} from "./src/services/slashCommands";
import type { ConversationPlanRecord } from "./src/services/sessionState";
import { EchoGuardedSpeaker } from "./src/services/speechCue";
import { clearPairing, loadPairing } from "./src/services/storage";
import { OFFLINE_STT_UNAVAILABLE_MESSAGE, isNativeSttAvailable } from "./src/services/stt";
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
  settingsLoadError,
  autoStartListening,
  onUnpair,
  onSaveSettings,
  onClearApiKey,
  onClearBackupApiKey,
}: {
  paired: PairedState;
  settings: AppSettings;
  settingsLoadError: string | null;
  autoStartListening: boolean;
  onUnpair: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onClearApiKey: () => Promise<void>;
  onClearBackupApiKey: () => Promise<void>;
}) {
  const session = useBrogrammerSession(
    paired.qr,
    paired.host,
    onUnpair,
    settings.conversationRetentionHours,
  );
  const [mode, setMode] = useState<CommandMode>("agent");
  const [agentMode, setAgentMode] = useState<AgentMode>("safe");
  const [draft, setDraft] = useState("");
  const [voiceFlow, setVoiceFlow] = useState(() => createVoiceState("agent"));
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingEntryId, setSpeakingEntryId] = useState<string | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [plansDrawerOpen, setPlansDrawerOpen] = useState(false);
  const [fileTreeOpen, setFileTreeOpen] = useState(false);
  const [slashModal, setSlashModal] = useState<{ open: boolean; tab: SlashModalTab }>({
    open: false,
    tab: "browse",
  });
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
  const composerInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const modelFamilies = useMemo(() => groupModelOptions(session.models), [session.models]);
  const slashCommands = useMemo(
    () => mergeSlashCommands(session.commands),
    [session.commands],
  );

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
      const cleared = nextDraft.trim().length === 0;
      setVoiceFlow((prev) => ({
        ...prev,
        draft: nextDraft,
        flowState:
          prev.flowState === "polishing_send" || (cleared && prev.flowState === "confirm_send")
            ? "normal"
            : prev.flowState,
        confirmExpiresAt: cleared && prev.flowState === "confirm_send" ? null : prev.confirmExpiresAt,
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
      if (focusTimerRef.current !== null) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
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

  function handleToggleMic() {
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
  }

  function handleToggleMute() {
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    void speakerRef.current?.setMuted(nextMuted);
  }

  function handleReadAloudEntry(entry: FeedEntry) {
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
  }

  function handleStopReadAloud() {
    setSpeakingEntryId(null);
    void speakerRef.current?.interrupt();
  }

  function handleReusePrompt(text: string, entryMode: CommandMode) {
    if (entryMode !== mode) {
      setMode(entryMode);
    }
    cancelPendingPolish({ resetLastPolished: true });
    draftUpdatedByVoiceRef.current = false;
    setDraft(text);
    setVoiceFlow((prev) => ({
      ...prev,
      mode: entryMode,
      draft: text,
      flowState: prev.flowState === "polishing_send" ? "normal" : prev.flowState,
    }));
  }

  function handleRetryEntry(entry: FeedEntry) {
    if (session.activeTaskId !== null) {
      return;
    }
    session.sendCommand(entry.commandText, entry.mode, agentMode);
  }

  function scheduleComposerFocus() {
    if (focusTimerRef.current !== null) {
      clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      if (mountedRef.current) {
        composerInputRef.current?.focus();
      }
    }, 150);
  }

  function handleStartPlanFromDrawer() {
    setPlansDrawerOpen(false);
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
    scheduleComposerFocus();
  }

  function handleOpenFileTree() {
    void session.refreshMetadata();
    setFileTreeOpen(true);
  }

  function handleApplyFileMentions(paths: string[], template: FileMentionTemplate) {
    const mentionPrefix = mode === "shell" ? "" : "@";
    const nextDraft = insertFileMentionsIntoDraft(draft, paths, template, mentionPrefix);
    setFileTreeOpen(false);
    handleManualDraftChange(nextDraft);
    scheduleComposerFocus();
  }

  function handleSelectSlashCommand(trigger: string) {
    setSlashModal((prev) => ({ ...prev, open: false }));
    if (mode !== "agent") {
      setMode("agent");
    }
    handleManualDraftChange(applySlashCommandToDraft(draft, trigger));
    scheduleComposerFocus();
  }

  function handleApprovePlan(plan: ConversationPlanRecord): boolean {
    if (session.activeTaskId !== null) {
      return false;
    }
    const sent = session.sendCommand(PLAN_APPROVE_PROMPT, "agent", agentMode);
    if (!sent) {
      return false;
    }
    session.setPlanStatus(plan.id, "approved");
    setPlansDrawerOpen(false);
    return true;
  }

  function handleRequestPlanChange(plan: ConversationPlanRecord, comment: string): boolean {
    if (session.activeTaskId !== null) {
      return false;
    }
    const prompt = buildPlanRevisionPrompt(plan.title, comment);
    if (!prompt) {
      return false;
    }
    const sent = session.sendCommand(prompt, "agent", agentMode);
    if (!sent) {
      return false;
    }
    session.setPlanStatus(plan.id, "changes_requested");
    setPlansDrawerOpen(false);
    return true;
  }

  function handleDisregardPlan(plan: ConversationPlanRecord) {
    session.setPlanStatus(plan.id, "disregarded");
  }

  const activeChatLabel = formatActiveChatLabel(
    session.activeConversationId,
    session.sessions,
  );
  const activeModelLabel = formatModelSelectionLabel(session.modelSelection);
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

  return (
    <KeyboardAvoidingView
      style={styles.workspace}
      behavior={keyboardConfig.behavior}
      keyboardVerticalOffset={keyboardConfig.keyboardVerticalOffset}
    >
      <View style={[styles.topBar, { paddingTop: safeArea.paddingTop }]}>
        <Pressable
          style={styles.topIconBtn}
          accessibilityRole="button"
          accessibilityLabel="Open menu and settings"
          onPress={() => {
            void session.refreshUsage();
            void session.refreshMetadata();
            setMenuOpen(true);
          }}
        >
          <Ionicons name="menu" size={22} color="#E2E8F0" />
        </Pressable>

        {mode === "agent" ? (
          <Pressable
            style={[
              styles.modelPill,
              session.activeTaskId !== null ? styles.topBtnDisabled : undefined,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Model: ${activeModelLabel}`}
            onPress={() => {
              void session.refreshModels(false);
              setModelPickerOpen(true);
            }}
            disabled={session.activeTaskId !== null}
          >
            <Text style={styles.modelPillText} numberOfLines={1}>
              {activeModelLabel}
            </Text>
            <Ionicons name="chevron-down" size={14} color="#94A3B8" />
          </Pressable>
        ) : (
          <View style={styles.shellModePill}>
            <Text style={styles.shellModePillText}>Shell Mode</Text>
          </View>
        )}

        <Pressable
          style={[
            styles.topIconBtn,
            session.activeTaskId !== null ? styles.topBtnDisabled : undefined,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Start new chat"
          onPress={session.startNewChat}
          disabled={session.activeTaskId !== null}
        >
          <Ionicons name="add" size={22} color="#E2E8F0" />
        </Pressable>
      </View>

      <View style={styles.floatingProjectRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Browse files in ${paired.host.project_name}`}
          onPress={handleOpenFileTree}
        >
          <Text style={styles.floatingProjectTitle} numberOfLines={1} ellipsizeMode="tail">
            {paired.host.project_name} ▾
          </Text>
        </Pressable>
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
      />

      <OutputStreamView
        entries={session.entries}
        displayName={settings.displayName}
        taskRunning={session.activeTaskId !== null}
        isVoiceMenuActive={isModelSelectionState(voiceFlow.flowState)}
        speakingEntryId={speakingEntryId}
        onReadAloud={handleReadAloudEntry}
        onStopReadAloud={handleStopReadAloud}
        onReusePrompt={handleReusePrompt}
        onRetryEntry={handleRetryEntry}
        renderEditCard={(entry) =>
          shouldRenderEditSummary(entry.editSummary) && entry.editSummary ? (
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
        micPill={micPill}
        voiceFlowState={voiceFlow.flowState}
        speaking={speaking}
        contextFiles={session.contextFiles}
        slashCommands={slashCommands}
        bottomInset={bottomInset}
        voiceStatus={recorder.status}
        voiceError={recorder.error}
        voiceNotice={voiceNotice}
        planCount={session.activePlans.length}
        onOpenPlans={() => setPlansDrawerOpen(true)}
        onOpenSlashCommands={(tab = "browse") => {
          void session.refreshCommands();
          setSlashModal({ open: true, tab });
        }}
        onOpenFileTree={handleOpenFileTree}
        inputRef={composerInputRef}
        onToggleMic={handleToggleMic}
        onSend={(text) => {
          if (mode === "agent") {
            const localAction = matchLocalSlashAction(text);
            if (localAction) {
              draftUpdatedByVoiceRef.current = false;
              cancelPendingPolish({ resetLastPolished: true });
              setVoiceNotice(null);
              setVoiceFlow((prev) => ({ ...prev, draft: "", flowState: "normal", confirmExpiresAt: null }));
              if (localAction === "new_chat") {
                session.startNewChat();
              } else if (localAction === "open_models") {
                void session.refreshModels(false);
                setModelPickerOpen(true);
              } else {
                void session.refreshUsage();
                void session.refreshMetadata();
                setMenuOpen(true);
              }
              return true;
            }
          }
          const sent = session.sendCommand(text, mode, agentMode);
          if (!sent) {
            return false;
          }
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
          return true;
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

      <SettingsModal
        visible={menuOpen}
        settings={settings}
        loadError={settingsLoadError}
        pairedSession={{
          hostAddress: `${paired.qr.ip}:${paired.qr.port}`,
          connectionStatus: session.status,
          statusColor,
          speakerMuted,
          onToggleSpeaker: handleToggleMute,
          usage: session.usage,
          usageLoading: session.usageLoading,
          usageError: session.usageError,
          onRefreshUsage: () => void session.refreshUsage(),
          activeChatLabel,
          onOpenSessions: () => {
            void session.refreshMetadata();
            setPickerOpen(true);
          },
          onRequestEndSession: () => setEndModalOpen(true),
          taskRunning: session.activeTaskId !== null,
        }}
        onSave={onSaveSettings}
        onClearApiKey={onClearApiKey}
        onClearBackupApiKey={onClearBackupApiKey}
        onClose={() => setMenuOpen(false)}
      />

      <ConfirmActionModal
        request={session.pendingConfirm}
        onRespond={session.respondConfirm}
      />

      <PlanDrawerModal
        visible={plansDrawerOpen}
        plans={session.activePlans}
        taskRunning={session.activeTaskId !== null}
        onStartPlan={handleStartPlanFromDrawer}
        onApprovePlan={handleApprovePlan}
        onRequestPlanChange={handleRequestPlanChange}
        onDisregardPlan={handleDisregardPlan}
        onClose={() => setPlansDrawerOpen(false)}
      />

      <FileTreeModal
        visible={fileTreeOpen}
        projectName={paired.host.project_name}
        files={session.contextFiles}
        mode={mode}
        onRefresh={() => void session.refreshMetadata()}
        onApplyMentions={handleApplyFileMentions}
        onClose={() => setFileTreeOpen(false)}
      />

      <SlashCommandsModal
        visible={slashModal.open}
        commands={slashCommands}
        loading={session.commandsLoading}
        loadError={session.commandsError}
        initialTab={slashModal.tab}
        onRefresh={() => void session.refreshCommands()}
        onSelectCommand={handleSelectSlashCommand}
        onCreateSkill={session.createSkill}
        onClose={() => setSlashModal((prev) => ({ ...prev, open: false }))}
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
      let retentionHours = DEFAULT_APP_SETTINGS.conversationRetentionHours;
      try {
        const storedSettings = await loadSettings();
        retentionHours = storedSettings.conversationRetentionHours;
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
        const host = await verifyPairing(stored, 3000, fetch, retentionHours);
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
            retentionHours={settings.conversationRetentionHours}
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
          <SettingsModal
            visible={settingsOpen}
            settings={settings}
            loadError={settingsLoadError}
            onSave={handleSaveSettings}
            onClearApiKey={handleClearApiKey}
            onClearBackupApiKey={handleClearBackupApiKey}
            onClose={() => setSettingsOpen(false)}
          />
          <StatusBar style="light" />
        </>
      ) : (
        <SessionWorkspace
          paired={paired}
          settings={settings}
          settingsLoadError={settingsLoadError}
          autoStartListening={shouldAutoStartListening(paired.pairingConfirmed, settings)}
          onUnpair={() => void handleUnpair()}
          onSaveSettings={handleSaveSettings}
          onClearApiKey={handleClearApiKey}
          onClearBackupApiKey={handleClearBackupApiKey}
        />
      )}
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
  topBar: {
    paddingBottom: 6,
    paddingHorizontal: 14,
    backgroundColor: "#0B0F17",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  topIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  topBtnDisabled: {
    opacity: 0.45,
  },
  modelPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#111827",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: "62%",
  },
  modelPillText: {
    color: "#E2E8F0",
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  shellModePill: {
    backgroundColor: "#111827",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  shellModePillText: {
    color: "#94A3B8",
    fontSize: 12,
    fontWeight: "600",
  },
  floatingProjectRow: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingBottom: 6,
    backgroundColor: "#0B0F17",
  },
  floatingProjectTitle: {
    color: "#94A3B8",
    fontSize: 13,
    fontWeight: "600",
  },
  subtitle: {
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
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
});
