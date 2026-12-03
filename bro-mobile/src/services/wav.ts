const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const BASE64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;

    out += BASE64_ALPHABET[(triplet >> 18) & 63];
    out += BASE64_ALPHABET[(triplet >> 12) & 63];
    out += i + 1 < len ? BASE64_ALPHABET[(triplet >> 6) & 63] : "=";
    out += i + 2 < len ? BASE64_ALPHABET[triplet & 63] : "=";
  }
  return out;
}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[\r\n\s]/g, "");
  if (clean.length === 0) {
    return new Uint8Array(0);
  }
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const outputLen = Math.floor((clean.length * 3) / 4) - padding;
  const out = new Uint8Array(outputLen);

  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c2 = clean[i + 2] === "=" ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 2)] ?? 0);
    const c3 = clean[i + 3] === "=" ? 0 : (BASE64_LOOKUP[clean.charCodeAt(i + 3)] ?? 0);
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;

    if (outIdx < outputLen) out[outIdx++] = (triplet >> 16) & 255;
    if (outIdx < outputLen) out[outIdx++] = (triplet >> 8) & 255;
    if (outIdx < outputLen) out[outIdx++] = triplet & 255;
  }
  return out;
}

export function buildWavBuffer(
  pcmChunks: readonly Uint8Array[],
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array {
  const dataSize = pcmChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // PCM linear quantization
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (const chunk of pcmChunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function buildWavDataUri(
  pcmChunks: readonly Uint8Array[],
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): string {
  const wav = buildWavBuffer(pcmChunks, sampleRate, channels, bitsPerSample);
  return `data:audio/wav;base64,${bytesToBase64(wav)}`;
}
