jest.mock("expo-speech");

import type { SpeechOptions } from "expo-speech";
import {
  ECHO_INTERRUPT_BUFFER_MS,
  ECHO_RESUME_BUFFER_MS,
  EchoGuardedSpeaker,
  type SpeechEngineAdapter,
} from "../services/voice/speechCue";

describe("EchoGuardedSpeaker TTS echo-loop guard", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("mutes mic synchronously before stop/speak and unmutes + calls onFinished after 600ms tail", async () => {
    expect(ECHO_RESUME_BUFFER_MS).toBe(600);
    expect(ECHO_INTERRUPT_BUFFER_MS).toBe(300);
    const events: string[] = [];
    let lastOpts: SpeechOptions | undefined;
    let micMuted = false;

    const speech: SpeechEngineAdapter = {
      speak: jest.fn((text, opts) => {
        events.push(`speak:${text}`);
        lastOpts = opts;
      }),
      stop: jest.fn(async () => {
        events.push("speech.stop");
      }),
    };

    const speaker = new EchoGuardedSpeaker({
      speech,
      setMicMutedForTts: (muted) => {
        micMuted = muted;
        events.push(`mute:${muted}`);
      },
      onSpeakingChange: (speaking) => events.push(`speaking:${speaking}`),
    });

    const onFinished = jest.fn(() => events.push("onFinished"));
    await speaker.speak("Are we confirming send?", { onFinished });

    expect(events).toEqual([
      "mute:true",
      "speech.stop",
      "speaking:true",
      "speak:Are we confirming send?",
    ]);
    expect(micMuted).toBe(true);
    expect(speaker.isSpeaking).toBe(true);
    expect(onFinished).not.toHaveBeenCalled();

    lastOpts?.onDone?.();
    expect(speaker.isSpeaking).toBe(false);
    expect(micMuted).toBe(true);
    expect(onFinished).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS - 1);
    expect(micMuted).toBe(true);
    expect(onFinished).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(micMuted).toBe(false);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(events.slice(-2)).toEqual(["mute:false", "onFinished"]);

    await speaker.dispose();
  });

  it("uses 300ms tail guard on interrupt(), preserves onFinished, and handles muted speech immediately", async () => {
    let lastOpts: SpeechOptions | undefined;
    let micMuted = false;
    const speakMock = jest.fn((_text: string, opts?: SpeechOptions) => {
      lastOpts = opts;
    });
    const stopMock = jest.fn(async () => {});
    const setMutedMock = jest.fn((muted: boolean) => {
      micMuted = muted;
    });

    const speaker = new EchoGuardedSpeaker({
      speech: { speak: speakMock, stop: stopMock },
      setMicMutedForTts: setMutedMock,
    });

    // When speaker is muted, speak() fires onFinished immediately without muting mic.
    await speaker.setMuted(true);
    const mutedFinished = jest.fn();
    await speaker.speak("Should stay silent", { onFinished: mutedFinished });
    expect(speakMock).not.toHaveBeenCalled();
    expect(setMutedMock).not.toHaveBeenCalled();
    expect(mutedFinished).toHaveBeenCalledTimes(1);

    // Unmute, speak, then mute mid-utterance -> stops speech and unmutes after 300ms interrupt tail.
    await speaker.setMuted(false);
    const interruptedFinished = jest.fn();
    await speaker.speak("Are we confirming send?", { onFinished: interruptedFinished });
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(micMuted).toBe(true);

    await speaker.setMuted(true);
    expect(stopMock).toHaveBeenCalled();
    expect(speaker.isSpeaking).toBe(false);
    expect(micMuted).toBe(true);
    expect(interruptedFinished).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(ECHO_INTERRUPT_BUFFER_MS - 1);
    expect(micMuted).toBe(true);
    expect(interruptedFinished).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(micMuted).toBe(false);
    expect(interruptedFinished).toHaveBeenCalledTimes(1);

    // Stale onDone from interrupted utterance does nothing.
    lastOpts?.onDone?.();
    await jest.advanceTimersByTimeAsync(1000);
    expect(setMutedMock).toHaveBeenCalledTimes(2);
    expect(interruptedFinished).toHaveBeenCalledTimes(1);

    await speaker.dispose();
  });

  it("discards superseded cue callback, recovers on TTS error, and cancels timers on dispose", async () => {
    const callbacks: SpeechOptions[] = [];
    let micMuted = false;
    const setMutedMock = jest.fn((muted: boolean) => {
      micMuted = muted;
    });

    const speaker = new EchoGuardedSpeaker({
      speech: {
        speak: (_text, opts) => {
          if (opts) callbacks.push(opts);
        },
        stop: async () => {},
      },
      setMicMutedForTts: setMutedMock,
    });

    // Supersede Cue A with Cue B before Cue A finishes.
    const finishedA = jest.fn();
    const finishedB = jest.fn();
    await speaker.speak("Cue A", { onFinished: finishedA });
    await speaker.speak("Cue B", { onFinished: finishedB });
    expect(micMuted).toBe(true);

    callbacks[0]?.onDone?.();
    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS);
    expect(finishedA).not.toHaveBeenCalled();
    expect(micMuted).toBe(true);

    callbacks[1]?.onError?.(new Error("TTS failed"));
    expect(speaker.isSpeaking).toBe(false);
    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS);
    expect(micMuted).toBe(false);
    expect(finishedA).not.toHaveBeenCalled();
    expect(finishedB).toHaveBeenCalledTimes(1);

    // Dispose before buffer fires must unmute cleanly without calling pending onFinished.
    const finishedC = jest.fn();
    await speaker.speak("Cue C", { onFinished: finishedC });
    callbacks[2]?.onStopped?.();
    await speaker.dispose();
    expect(micMuted).toBe(false);
    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS * 2);
    expect(finishedC).not.toHaveBeenCalled();
  });

  it("keeps mic unmuted, tracks currentSpokenText, and interrupts immediately when allowBargeIn is true", async () => {
    let lastOpts: SpeechOptions | undefined;
    const stopMock = jest.fn(async () => {});
    const setMutedMock = jest.fn();
    const onFinished = jest.fn();

    const speaker = new EchoGuardedSpeaker({
      speech: {
        speak: (_text, opts) => {
          lastOpts = opts;
        },
        stop: stopMock,
      },
      setMicMutedForTts: setMutedMock,
    });

    await speaker.speak("All tests passed cleanly.", {
      allowBargeIn: true,
      onFinished,
    });
    expect(setMutedMock).not.toHaveBeenCalled();
    expect(speaker.isSpeaking).toBe(true);
    expect(speaker.currentSpokenText).toBe("All tests passed cleanly.");

    await speaker.interrupt();
    expect(stopMock).toHaveBeenCalled();
    expect(speaker.isSpeaking).toBe(false);
    expect(speaker.currentSpokenText).toBe("");
    expect(setMutedMock).not.toHaveBeenCalled();
    expect(onFinished).toHaveBeenCalledTimes(1);

    // Normal completion also clears currentSpokenText and calls onFinished immediately.
    const onDoneFinished = jest.fn();
    await speaker.speak("Ready for next command.", {
      allowBargeIn: true,
      onFinished: onDoneFinished,
    });
    expect(speaker.currentSpokenText).toBe("Ready for next command.");
    lastOpts?.onDone?.();
    expect(speaker.currentSpokenText).toBe("");
    expect(onDoneFinished).toHaveBeenCalledTimes(1);

    // interrupt({ flushMic: true }) synchronously mutes for 300ms to flush Android STT buffer.
    const flushedFinished = jest.fn();
    await speaker.speak("Flushing mixed buffer.", {
      allowBargeIn: true,
      onFinished: flushedFinished,
    });
    expect(setMutedMock).not.toHaveBeenCalled();

    await speaker.interrupt({ flushMic: true });
    expect(speaker.isSpeaking).toBe(false);
    expect(speaker.currentSpokenText).toBe("");
    expect(setMutedMock).toHaveBeenNthCalledWith(1, true);
    expect(flushedFinished).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(ECHO_INTERRUPT_BUFFER_MS - 1);
    expect(setMutedMock).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(setMutedMock).toHaveBeenNthCalledWith(2, false);
    expect(flushedFinished).toHaveBeenCalledTimes(1);

    await speaker.dispose();
  });
});
