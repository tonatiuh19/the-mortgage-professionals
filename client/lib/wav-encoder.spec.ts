import { describe, it, expect } from "vitest";
import {
  encodeWavPcm16,
  encodeWavPcm16Bytes,
  downmixToMono,
  resampleLinear,
  normalizePeak,
  channelsToGreetingWav,
} from "./wav-encoder";
import { sniffGreetingAudio } from "@shared/phone-lines";

const ascii = (bytes: Uint8Array, start: number, len: number) =>
  String.fromCharCode(...Array.from(bytes.slice(start, start + len)));

describe("encodeWavPcm16", () => {
  it("writes a valid RIFF/WAVE PCM header", () => {
    const bytes = encodeWavPcm16Bytes(new Float32Array(100), 16000);
    const view = new DataView(bytes.buffer);
    expect(ascii(bytes, 0, 4)).toBe("RIFF");
    expect(ascii(bytes, 8, 4)).toBe("WAVE");
    expect(ascii(bytes, 12, 4)).toBe("fmt ");
    expect(ascii(bytes, 36, 4)).toBe("data");
    expect(view.getUint32(16, true)).toBe(16); // fmt chunk size
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000); // sample rate
    expect(view.getUint32(28, true)).toBe(32000); // byte rate
    expect(view.getUint16(32, true)).toBe(2); // block align
    expect(view.getUint16(34, true)).toBe(16); // bits per sample
  });

  it("sets RIFF and data lengths from the sample count", () => {
    const bytes = encodeWavPcm16Bytes(new Float32Array(250), 8000);
    const view = new DataView(bytes.buffer);
    expect(bytes.byteLength).toBe(44 + 500);
    expect(view.getUint32(4, true)).toBe(36 + 500);
    expect(view.getUint32(40, true)).toBe(500);
    expect(view.getUint32(24, true)).toBe(8000);
  });

  it("clips out-of-range samples and maps the full scale", () => {
    const bytes = encodeWavPcm16Bytes(
      new Float32Array([0, 1, -1, 2.5, -3, 0.5, Number.NaN]),
      8000,
    );
    const view = new DataView(bytes.buffer);
    const s = (i: number) => view.getInt16(44 + i * 2, true);
    expect(s(0)).toBe(0);
    expect(s(1)).toBe(32767);
    expect(s(2)).toBe(-32768);
    expect(s(3)).toBe(32767); // clipped
    expect(s(4)).toBe(-32768); // clipped
    expect(s(5)).toBe(Math.round(0.5 * 0x7fff));
    expect(s(6)).toBe(0); // NaN → silence
  });

  it("handles an empty recording", () => {
    const bytes = encodeWavPcm16Bytes(new Float32Array(0), 16000);
    expect(bytes.byteLength).toBe(44);
    expect(new DataView(bytes.buffer).getUint32(40, true)).toBe(0);
  });

  it("rejects an invalid sample rate", () => {
    expect(() => encodeWavPcm16Bytes(new Float32Array(1), 0)).toThrow();
  });

  it("returns an audio/wav Blob the server sniffer accepts", async () => {
    const blob = encodeWavPcm16(new Float32Array(16), 16000);
    expect(blob.type).toBe("audio/wav");
    expect(blob.size).toBe(44 + 32);
    const head = new Uint8Array(await blob.arrayBuffer());
    expect(sniffGreetingAudio(head)).toBe("wav");
  });
});

describe("DSP helpers", () => {
  it("downmixes channels by averaging", () => {
    const mono = downmixToMono([
      new Float32Array([1, 0.5, 0]),
      new Float32Array([0, 0.5, 1]),
    ]);
    expect(Array.from(mono)).toEqual([0.5, 0.5, 0.5]);
    expect(downmixToMono([]).length).toBe(0);
  });

  it("resamples 48k → 16k to a third of the length", () => {
    const input = new Float32Array(48000).fill(0.25);
    const out = resampleLinear(input, 48000, 16000);
    expect(out.length).toBe(16000);
    expect(out[100]).toBeCloseTo(0.25);
  });

  it("upsamples with linear interpolation", () => {
    const out = resampleLinear(new Float32Array([0, 1]), 8000, 16000);
    expect(out.length).toBe(4);
    expect(out[1]).toBeCloseTo(0.5);
  });

  it("normalizes quiet audio but leaves silence alone", () => {
    const out = normalizePeak(new Float32Array([0.1, -0.2]));
    expect(Math.max(...Array.from(out).map(Math.abs))).toBeCloseTo(0.89);
    expect(Array.from(normalizePeak(new Float32Array(3)))).toEqual([0, 0, 0]);
  });

  it("runs the full pipeline to a 16 kHz mono WAV", async () => {
    const left = new Float32Array(44100).fill(0.3);
    const blob = channelsToGreetingWav([left, left], 44100);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(40, true)).toBe(16000 * 2);
  });
});
