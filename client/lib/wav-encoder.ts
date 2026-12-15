/**
 * WAV (RIFF, 16-bit PCM) encoder + tiny DSP helpers for browser-recorded
 * greetings. Pure functions — no DOM / Web Audio access — so they are unit
 * testable under vitest.
 *
 * Why: MediaRecorder produces webm/ogg/mp4, but Twilio <Play> only accepts
 * MP3 or WAV. We decode the recording with Web Audio, then run the samples
 * through `downmixToMono` → `resampleLinear` → `normalizePeak` →
 * `encodeWavPcm16`.
 */

/** Telephony-friendly default output rate (Twilio plays 8 kHz μ-law anyway). */
export const GREETING_WAV_SAMPLE_RATE = 16000;

const WAV_HEADER_BYTES = 44;

/** Encode mono float samples (-1…1) as a 16-bit PCM WAV byte array. */
export function encodeWavPcm16Bytes(
  samples: Float32Array,
  sampleRate: number,
): Uint8Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error("sampleRate must be a positive number");
  }
  const rate = Math.round(sampleRate);
  const numChannels = 1;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  // fmt sub-chunk
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // audio format 1 = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true); // bits per sample
  // data sub-chunk
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < samples.length; i++) {
    const raw = samples[i];
    const s = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    view.setInt16(
      offset,
      s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff),
      true,
    );
    offset += bytesPerSample;
  }
  return new Uint8Array(buffer);
}

/** Encode mono float samples (-1…1) as a 16-bit PCM WAV Blob (`audio/wav`). */
export function encodeWavPcm16(
  samples: Float32Array,
  sampleRate: number,
): Blob {
  const bytes = encodeWavPcm16Bytes(samples, sampleRate);
  return new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
}

/** Average N channels into one. Channels shorter than the first are zero-padded. */
export function downmixToMono(channels: Float32Array[]): Float32Array {
  if (!channels.length) return new Float32Array(0);
  if (channels.length === 1) return channels[0].slice();
  const length = channels[0].length;
  const out = new Float32Array(length);
  for (const ch of channels) {
    const n = Math.min(length, ch.length);
    for (let i = 0; i < n; i++) out[i] += ch[i];
  }
  for (let i = 0; i < length; i++) out[i] /= channels.length;
  return out;
}

/**
 * Resample with a box-filter average when downsampling (cheap anti-aliasing,
 * fine for speech) and linear interpolation when upsampling.
 */
export function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate || !input.length) return input.slice();
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);

  if (ratio > 1) {
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
        count++;
      }
      out[i] = count ? sum / count : input[Math.min(start, input.length - 1)];
    }
    return out;
  }

  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = pos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

/**
 * Scale so the loudest sample hits `targetPeak` (default ≈ -1 dBFS). Quiet
 * laptop-mic recordings become audible on a phone; silence is left untouched.
 */
export function normalizePeak(
  samples: Float32Array,
  targetPeak = 0.89,
  maxGain = 8,
): Float32Array {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 1e-4) return samples.slice();
  const gain = Math.min(maxGain, targetPeak / peak);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
  return out;
}

/** Full pipeline: channels at `fromRate` → normalized mono WAV at `toRate`. */
export function channelsToGreetingWav(
  channels: Float32Array[],
  fromRate: number,
  toRate: number = GREETING_WAV_SAMPLE_RATE,
): Blob {
  const mono = downmixToMono(channels);
  const resampled = resampleLinear(mono, fromRate, toRate);
  return encodeWavPcm16(normalizePeak(resampled), toRate);
}
