jest.mock("expo-speech");

import type { SpeechOptions } from "expo-speech";
import {
  ECHO_RESUME_BUFFER_MS,
  EchoGuardedSpeaker,
  type SpeechEngineAdapter,
} from "../services/speechCue";

describe("EchoGuardedSpeaker TTS echo-loop guard", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("pauses mic before speaking and resumes only after onDone + buffer", async () => {
    const events: string[] = [];
    let lastOpts: SpeechOptions | undefined;
    let listening = true;

    const speech: SpeechEngineAdapter = {
      speak: jest.fn((text, opts) => {
        events.push(`speak:${text}`);
        lastOpts = opts;
      }),
      stop: jest.fn(async () => {}),
    };

    const speaker = new EchoGuardedSpeaker({
      speech,
      isListening: () => listening,
      pauseMic: async () => {
        listening = false;
        events.push("pauseMic");
      },
      resumeMic: async () => {
        listening = true;
        events.push("resumeMic");
      },
      onSpeakingChange: (speaking) => events.push(`speaking:${speaking}`),
    });

    await speaker.speak("Are we confirming send?");
    expect(events).toEqual([
      "pauseMic",
      "speaking:true",
      "speak:Are we confirming send?",
    ]);
    expect(listening).toBe(false);
    expect(speaker.isSpeaking).toBe(true);

    // Finish TTS playback; mic must wait for the 400ms echo buffer.
    lastOpts?.onDone?.();
    expect(speaker.isSpeaking).toBe(false);
    expect(listening).toBe(false);

    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS - 1);
    expect(listening).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    expect(listening).toBe(true);
    expect(events[events.length - 1]).toBe("resumeMic");

    await speaker.dispose();
  });

  it("respects mute toggle and interrupts active playback cleanly", async () => {
    let lastOpts: SpeechOptions | undefined;
    let listening = true;
    const speakMock = jest.fn((_text: string, opts?: SpeechOptions) => {
      lastOpts = opts;
    });
    const stopMock = jest.fn(async () => {});
    const pauseMock = jest.fn(async () => {
      listening = false;
    });
    const resumeMock = jest.fn(async () => {
      listening = true;
    });

    const speaker = new EchoGuardedSpeaker({
      speech: { speak: speakMock, stop: stopMock },
      isListening: () => listening,
      pauseMic: pauseMock,
      resumeMic: resumeMock,
    });

    await speaker.setMuted(true);
    await speaker.speak("Should stay silent");
    expect(speakMock).not.toHaveBeenCalled();
    expect(pauseMock).not.toHaveBeenCalled();

    // Unmute, speak, then mute mid-utterance -> stops speech and resumes mic.
    await speaker.setMuted(false);
    await speaker.speak("Hello");
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(listening).toBe(false);

    await speaker.setMuted(true);
    expect(stopMock).toHaveBeenCalled();
    expect(speaker.isSpeaking).toBe(false);
    expect(listening).toBe(true);

    // Stale onDone from interrupted utterance does nothing.
    lastOpts?.onDone?.();
    await jest.advanceTimersByTimeAsync(1000);
    expect(resumeMock).toHaveBeenCalledTimes(1);

    await speaker.dispose();
  });

  it("recovers cleanly on TTS errors and cancels pending timers on dispose", async () => {
    let lastOpts: SpeechOptions | undefined;
    let listening = true;
    const resumeMock = jest.fn(async () => {
      listening = true;
    });

    const speaker = new EchoGuardedSpeaker({
      speech: {
        speak: (_text, opts) => {
          lastOpts = opts;
        },
        stop: async () => {},
      },
      isListening: () => listening,
      pauseMic: async () => {
        listening = false;
      },
      resumeMic: resumeMock,
    });

    await speaker.speak("Cue one");
    lastOpts?.onError?.(new Error("TTS failed"));
    expect(speaker.isSpeaking).toBe(false);
    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS);
    expect(resumeMock).toHaveBeenCalledTimes(1);

    // Dispose before buffer fires must not resume mic after unmount.
    await speaker.speak("Cue two");
    lastOpts?.onStopped?.();
    await speaker.dispose();
    await jest.advanceTimersByTimeAsync(ECHO_RESUME_BUFFER_MS * 2);
    expect(resumeMock).toHaveBeenCalledTimes(1);
  });
});
