declare module "@fugood/react-native-audio-pcm-stream" {
  export interface AudioPcmInitOptions {
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    audioSource?: number;
    bufferSize?: number;
  }

  export interface AudioPcmSubscription {
    remove(): void;
  }

  export interface AudioPcmStreamModule {
    init(options: AudioPcmInitOptions): Promise<void> | void;
    start(): void;
    stop(): void;
    on(event: "data", callback: (base64Chunk: string) => void): AudioPcmSubscription;
  }

  const AudioRecord: AudioPcmStreamModule;
  export default AudioRecord;
}

declare module "*.bin" {
  const assetModuleId: number;
  export default assetModuleId;
}
