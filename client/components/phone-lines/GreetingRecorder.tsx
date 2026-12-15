/**
 * GreetingRecorder — record a voicemail greeting in the browser.
 *
 * MediaRecorder captures webm/ogg/mp4 (whatever the browser supports), which
 * Twilio <Play> can't use, so on stop we decode with Web Audio, downmix to
 * mono, resample to 16 kHz and encode a 16-bit PCM WAV (client/lib/wav-encoder).
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { logger } from "@/lib/logger";
import { channelsToGreetingWav } from "@/lib/wav-encoder";

const MAX_SECONDS = 60;
const MIN_SECONDS = 1;

type Phase = "idle" | "recording" | "processing" | "ready";

interface GreetingRecorderProps {
  /** Upload the encoded WAV. Resolve when done (reject to keep the take). */
  onUse: (wav: Blob) => Promise<void>;
  uploading?: boolean;
  disabled?: boolean;
}

const fmt = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

const GreetingRecorder: React.FC<GreetingRecorderProps> = ({
  onUse,
  uploading,
  disabled,
}) => {
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [wav, setWav] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);

  const supported =
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    !!getAudioContextCtor();

  const teardown = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    meterCtxRef.current?.close().catch(() => undefined);
    meterCtxRef.current = null;
    setLevel(0);
  }, []);

  useEffect(
    () => () => {
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      teardown();
    },
    [teardown],
  );

  useEffect(() => {
    if (!wav) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(wav);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [wav]);

  const processRecording = useCallback(async (mime: string) => {
    setPhase("processing");
    const Ctor = getAudioContextCtor();
    let ctx: AudioContext | null = null;
    try {
      const raw = new Blob(chunksRef.current, { type: mime });
      chunksRef.current = [];
      ctx = new Ctor!();
      const decoded = await ctx.decodeAudioData(await raw.arrayBuffer());
      if (decoded.duration < MIN_SECONDS) {
        setError("That was too short — record at least a second.");
        setPhase("idle");
        return;
      }
      const channels = Array.from(
        { length: decoded.numberOfChannels },
        (_, i) => decoded.getChannelData(i),
      );
      setWav(channelsToGreetingWav(channels, decoded.sampleRate));
      setPhase("ready");
    } catch (err) {
      logger.error("[GreetingRecorder] decode failed", err);
      setError(
        "Couldn't process the recording. Try again or upload an MP3/WAV file.",
      );
      setPhase("idle");
    } finally {
      ctx?.close().catch(() => undefined);
    }
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const start = async () => {
    setError(null);
    setWav(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      // Level meter
      const Ctor = getAudioContextCtor()!;
      const meterCtx = new Ctor();
      meterCtxRef.current = meterCtx;
      const analyser = meterCtx.createAnalyser();
      analyser.fftSize = 512;
      meterCtx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++)
          peak = Math.max(peak, Math.abs(buf[i] - 128));
        setLevel(Math.min(1, peak / 100));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        teardown();
        processRecording(recorder.mimeType || "audio/webm");
      };
      recorder.start(250);
      startedAtRef.current = Date.now();
      setElapsed(0);
      setPhase("recording");
      timerRef.current = window.setInterval(() => {
        const s = (Date.now() - startedAtRef.current) / 1000;
        setElapsed(s);
        if (s >= MAX_SECONDS) stop();
      }, 200);
    } catch (err: any) {
      logger.warn("[GreetingRecorder] mic unavailable", err);
      teardown();
      setError(
        err?.name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it in your browser's site settings and try again."
          : "No microphone found. Plug one in or upload an audio file instead.",
      );
    }
  };

  const reset = () => {
    setWav(null);
    setElapsed(0);
    setPhase("idle");
  };

  if (!supported) {
    return (
      <p className="rounded-lg bg-muted/50 px-3 py-3 text-xs text-muted-foreground">
        This browser can't record audio. Use a recent Chrome, Edge, Safari or
        Firefox — or upload an MP3/WAV file.
      </p>
    );
  }

  const recording = phase === "recording";
  const progress = Math.min(1, elapsed / MAX_SECONDS);

  return (
    <div className="rounded-xl border bg-gradient-to-br from-primary/5 to-transparent p-4">
      {phase !== "ready" ? (
        <div className="flex flex-col items-center gap-3 py-2">
          <div className="relative">
            {recording && (
              <>
                <span className="absolute inset-0 rounded-full bg-destructive/30 animate-ping" />
                <span
                  className="absolute -inset-2 rounded-full bg-destructive/15 transition-transform duration-75"
                  style={{ transform: `scale(${1 + level * 0.35})` }}
                />
              </>
            )}
            <button
              type="button"
              onClick={recording ? stop : start}
              disabled={disabled || phase === "processing"}
              className={cn(
                "relative flex h-16 w-16 items-center justify-center rounded-full text-white shadow-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-destructive/30 active:scale-95 disabled:opacity-50",
                recording
                  ? "bg-destructive"
                  : "bg-destructive/90 hover:bg-destructive hover:scale-105",
              )}
              aria-label={recording ? "Stop recording" : "Start recording"}
            >
              {phase === "processing" ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : recording ? (
                <Square className="h-5 w-5 fill-current" />
              ) : (
                <Mic className="h-6 w-6" />
              )}
            </button>
          </div>
          <div className="text-center">
            <p className="text-sm font-semibold tabular-nums">
              {recording
                ? `${fmt(elapsed)} / ${fmt(MAX_SECONDS)}`
                : phase === "processing"
                  ? "Preparing audio…"
                  : "Tap to record"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {recording
                ? "Tap again to stop"
                : `Up to ${MAX_SECONDS} seconds · speak clearly, close to the mic`}
            </p>
          </div>
          {recording && (
            <div className="h-1 w-full max-w-xs overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-destructive transition-[width] duration-200"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 animate-in fade-in-0 zoom-in-95">
          <p className="text-xs font-medium text-foreground">
            Listen back ({fmt(elapsed)})
          </p>
          {previewUrl && (
            <audio controls src={previewUrl} className="w-full h-10" />
          )}
          <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={reset}
              disabled={uploading}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Record again
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={uploading || disabled || !wav}
              onClick={async () => {
                if (!wav) return;
                try {
                  await onUse(wav);
                  reset();
                } catch {
                  // keep the take so the user can retry
                }
              }}
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {uploading ? "Uploading…" : "Use this greeting"}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p className="mt-2 text-center text-[11px] text-destructive">{error}</p>
      )}
    </div>
  );
};

export default GreetingRecorder;
