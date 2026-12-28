import {
  createVoiceAppActions,
  mapChatModalToVoiceModal,
} from "../services/voice/voiceAppActions";

describe("voiceAppActions", () => {
  it("maps ChatScreen modal names into VoiceActiveModal values", () => {
    expect(mapChatModalToVoiceModal("none")).toBe("none");
    expect(mapChatModalToVoiceModal("fileTree")).toBe("files");
    expect(mapChatModalToVoiceModal("endSession")).toBe("end_session");
    expect(mapChatModalToVoiceModal("plans")).toBe("plans");
    expect(mapChatModalToVoiceModal("models")).toBe("models");
    expect(mapChatModalToVoiceModal("settings")).toBe("settings");
    expect(mapChatModalToVoiceModal("sessions")).toBe("sessions");
    expect(mapChatModalToVoiceModal("slash")).toBe("slash");
  });

  it("registers all centralized app handlers in a frozen bridge", () => {
    const setDraft = jest.fn();
    const polishDraft = jest.fn();
    const clearDraft = jest.fn();
    const switchMode = jest.fn();
    const switchAgentMode = jest.fn();
    const openModal = jest.fn();
    const closeModal = jest.fn();
    const newChat = jest.fn();
    const sendMessage = jest.fn(() => true);
    const requestConfirmation = jest.fn();
    const cancelTask = jest.fn();
    const endSession = jest.fn();
    const stopListening = jest.fn();
    const toggleSpeaker = jest.fn();
    const stopSpeaking = jest.fn();

    const registry = createVoiceAppActions({
      setDraft,
      polishDraft,
      clearDraft,
      switchMode,
      switchAgentMode,
      openModal,
      closeModal,
      newChat,
      sendMessage,
      requestConfirmation,
      cancelTask,
      endSession,
      stopListening,
      toggleSpeaker,
      stopSpeaking,
    });

    expect(Object.isFrozen(registry)).toBe(true);
    registry.setDraft("hello");
    registry.polishDraft("Hello.");
    registry.clearDraft();
    registry.switchMode("shell");
    registry.switchAgentMode("auto");
    registry.openModal("files");
    registry.closeModal();
    registry.newChat();
    expect(registry.sendMessage("git status", "shell")).toBe(true);
    registry.requestConfirmation("send_message", "git status");
    registry.cancelTask();
    registry.endSession();
    registry.stopListening();
    registry.toggleSpeaker(true);
    registry.stopSpeaking();

    expect(setDraft).toHaveBeenCalledWith("hello");
    expect(polishDraft).toHaveBeenCalledWith("Hello.");
    expect(clearDraft).toHaveBeenCalledTimes(1);
    expect(switchMode).toHaveBeenCalledWith("shell");
    expect(switchAgentMode).toHaveBeenCalledWith("auto");
    expect(openModal).toHaveBeenCalledWith("files");
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(newChat).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith("git status", "shell");
    expect(requestConfirmation).toHaveBeenCalledWith("send_message", "git status");
    expect(cancelTask).toHaveBeenCalledTimes(1);
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(stopListening).toHaveBeenCalledTimes(1);
    expect(toggleSpeaker).toHaveBeenCalledWith(true);
    expect(stopSpeaking).toHaveBeenCalledTimes(1);
  });
});
