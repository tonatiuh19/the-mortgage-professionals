/**
 * GreetingEditor — regular or after-hours greeting: text-to-speech (EN + ES)
 * or an uploaded / browser-recorded MP3/WAV. Text + mode live in the line
 * settings Formik form; audio upload/removal save immediately via thunks.
 */
import React, { useEffect, useRef, useState } from "react";
import { useFormikContext } from "formik";
import {
  AudioLines,
  FileAudio,
  Info,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import type { PhoneLine, PhoneLineGreetingKind } from "@shared/api";
import {
  DEFAULT_AFTER_HOURS_EN,
  DEFAULT_GREETING_EN,
  PHONE_LINE_LIMITS,
  sniffGreetingAudio,
} from "@shared/phone-lines";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { logger } from "@/lib/logger";
import { useAppDispatch } from "@/store/hooks";
import {
  deleteLineGreeting,
  uploadLineGreeting,
} from "@/store/slices/phoneLinesSlice";
import GreetingRecorder from "./GreetingRecorder";
import type { LineSettingsValues } from "./line-settings-form";

const FIELDS = {
  regular: {
    mode: "greeting_mode",
    en: "greeting_text_en",
    es: "greeting_text_es",
    url: "greeting_audio_url",
    fallback: DEFAULT_GREETING_EN,
  },
  after_hours: {
    mode: "after_hours_greeting_mode",
    en: "after_hours_text_en",
    es: "after_hours_text_es",
    url: "after_hours_audio_url",
    fallback: DEFAULT_AFTER_HOURS_EN,
  },
} as const;

const MAX_MB = PHONE_LINE_LIMITS.greetingAudioMaxBytes / (1024 * 1024);

/** Speak EN then (optional) ES with the browser's voices. */
function useSpeechPreview() {
  const [speaking, setSpeaking] = useState(false);
  const supported =
    typeof window !== "undefined" && "speechSynthesis" in window;
  useEffect(
    () => () => {
      if (supported) window.speechSynthesis.cancel();
    },
    [supported],
  );
  const speak = (en: string, es: string) => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const parts = [
      { text: en, lang: "en-US" },
      ...(es.trim() ? [{ text: es, lang: "es-US" }] : []),
    ];
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.text);
      u.lang = p.lang;
      u.rate = 0.95;
      if (i === 0) u.onstart = () => setSpeaking(true);
      if (i === parts.length - 1) {
        u.onend = () => setSpeaking(false);
        u.onerror = () => setSpeaking(false);
      }
      synth.speak(u);
    });
  };
  const stop = () => {
    if (supported) window.speechSynthesis.cancel();
    setSpeaking(false);
  };
  return { supported, speaking, speak, stop };
}

const CharCounter: React.FC<{ value: string }> = ({ value }) => {
  const n = value.length;
  const max = PHONE_LINE_LIMITS.greetingTextMax;
  return (
    <span
      className={cn(
        "text-[10px] tabular-nums",
        n > max
          ? "text-destructive font-semibold"
          : n > max * 0.9
            ? "text-amber-600"
            : "text-muted-foreground",
      )}
    >
      {n}/{max}
    </span>
  );
};

interface GreetingEditorProps {
  line: PhoneLine;
  kind: PhoneLineGreetingKind;
  disabled?: boolean;
}

const GreetingEditor: React.FC<GreetingEditorProps> = ({
  line,
  kind,
  disabled,
}) => {
  const dispatch = useAppDispatch();
  const { toast } = useToast();
  const {
    values,
    errors,
    touched,
    setFieldValue,
    setFieldTouched,
    submitCount,
  } = useFormikContext<LineSettingsValues>();
  const f = FIELDS[kind];
  const audioUrl = line[f.url];
  const mode = values[f.mode];

  const [panel, setPanel] = useState<"tts" | "audio">(mode);
  const [source, setSource] = useState<"upload" | "record">("record");
  const [replacing, setReplacing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const speech = useSpeechPreview();

  // Keep the visible panel in sync when the mode changes outside this
  // component (discard, save normalization, upload/remove).
  useEffect(() => {
    if (mode === "audio") setPanel("audio");
    else if (audioUrl) setPanel("tts");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const en = values[f.en];
  const es = values[f.es];
  const enErr =
    (touched[f.en] || submitCount > 0) && (errors[f.en] as string | undefined);
  const esErr =
    (touched[f.es] || submitCount > 0) && (errors[f.es] as string | undefined);

  const chooseTts = () => {
    setPanel("tts");
    setFieldValue(f.mode, "tts");
  };
  const chooseAudio = () => {
    setPanel("audio");
    if (audioUrl) setFieldValue(f.mode, "audio");
  };

  const upload = async (file: Blob, filename: string) => {
    setUploading(true);
    try {
      await dispatch(
        uploadLineGreeting({ id: line.id, kind, file, filename }),
      ).unwrap();
      setFieldValue(f.mode, "audio");
      setReplacing(false);
      toast({
        title: "Greeting saved",
        description: "Callers now hear your recording.",
      });
    } catch (err) {
      logger.error("[GreetingEditor] upload failed", err);
      toast({
        title: "Upload failed",
        description:
          typeof err === "string" ? err : "Failed to upload greeting",
        variant: "destructive",
      });
      throw err;
    } finally {
      setUploading(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > PHONE_LINE_LIMITS.greetingAudioMaxBytes) {
      toast({
        title: "File too large",
        description: `Greetings must be under ${MAX_MB} MB.`,
        variant: "destructive",
      });
      return;
    }
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (!sniffGreetingAudio(head)) {
      toast({
        title: "Unsupported audio",
        description: "Phone systems can only play MP3 or WAV files.",
        variant: "destructive",
      });
      return;
    }
    await upload(file, file.name).catch(() => undefined);
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await dispatch(deleteLineGreeting({ id: line.id, kind })).unwrap();
      setFieldValue(f.mode, "tts");
      setPanel("tts");
      toast({
        title: "Recording removed",
        description: "Callers hear the text-to-speech greeting again.",
      });
    } catch (err) {
      logger.error("[GreetingEditor] remove failed", err);
      toast({
        title: "Couldn't remove greeting",
        description:
          typeof err === "string" ? err : "Failed to remove greeting",
        variant: "destructive",
      });
    } finally {
      setRemoving(false);
    }
  };

  const busy = disabled || uploading || removing;
  const showUploader = panel === "audio" && (!audioUrl || replacing);

  return (
    <div className="space-y-4">
      {/* Mode segmented control */}
      <div
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
        role="radiogroup"
      >
        {(
          [
            {
              key: "tts",
              label: "Text-to-speech",
              icon: Type,
              onClick: chooseTts,
            },
            {
              key: "audio",
              label: "Audio",
              icon: AudioLines,
              onClick: chooseAudio,
            },
          ] as const
        ).map((opt) => (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={panel === opt.key}
            onClick={opt.onClick}
            disabled={busy}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-200",
              panel === opt.key
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <opt.icon className="h-3.5 w-3.5" />
            {opt.label}
          </button>
        ))}
      </div>

      {panel === "tts" ? (
        <div
          key="tts"
          className="space-y-3 animate-in fade-in-0 slide-in-from-left-2"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium">English</label>
              <div className="flex items-center gap-2">
                {en.trim() !== f.fallback && (
                  <button
                    type="button"
                    onClick={() => setFieldValue(f.en, f.fallback)}
                    disabled={busy}
                    className="flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Use default
                  </button>
                )}
                <CharCounter value={en} />
              </div>
            </div>
            <Textarea
              value={en}
              onChange={(e) => setFieldValue(f.en, e.target.value)}
              onBlur={() => setFieldTouched(f.en, true)}
              rows={4}
              disabled={busy}
              className={cn(
                "text-sm resize-none",
                enErr && "border-destructive",
              )}
            />
            {enErr && <p className="text-[11px] text-destructive">{enErr}</p>}
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium">
                Spanish{" "}
                <span className="font-normal text-muted-foreground">
                  (optional, played after English)
                </span>
              </label>
              <CharCounter value={es} />
            </div>
            <Textarea
              value={es}
              onChange={(e) => setFieldValue(f.es, e.target.value)}
              onBlur={() => setFieldTouched(f.es, true)}
              rows={3}
              disabled={busy}
              placeholder="Gracias por llamar…"
              className={cn(
                "text-sm resize-none",
                esErr && "border-destructive",
              )}
            />
            {esErr && <p className="text-[11px] text-destructive">{esErr}</p>}
          </div>
          {speech.supported && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs w-full sm:w-auto"
                onClick={() =>
                  speech.speaking ? speech.stop() : speech.speak(en, es)
                }
                disabled={!en.trim()}
              >
                {speech.speaking ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {speech.speaking ? "Stop preview" : "Preview"}
              </Button>
              <p className="flex items-start gap-1 text-[11px] text-muted-foreground">
                <Info className="h-3 w-3 mt-0.5 flex-shrink-0" />
                Approximate preview — callers hear a natural Amazon Polly voice.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div
          key="audio"
          className="space-y-3 animate-in fade-in-0 slide-in-from-right-2"
        >
          {audioUrl && !replacing && (
            <div className="space-y-2 rounded-xl border bg-background p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium">
                <FileAudio className="h-3.5 w-3.5 text-primary" />
                Current recording
                {mode === "audio" && (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700 dark:bg-green-500/15 dark:text-green-400">
                    Live
                  </span>
                )}
              </p>
              <audio
                controls
                src={audioUrl}
                preload="none"
                className="w-full h-10"
              />
              <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={remove}
                  disabled={busy}
                >
                  {removing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Remove (back to text-to-speech)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => setReplacing(true)}
                  disabled={busy}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Replace
                </Button>
              </div>
            </div>
          )}

          {showUploader && (
            <>
              {!audioUrl && (
                <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-400">
                  <Info className="h-3.5 w-3.5 mt-px flex-shrink-0" />
                  Callers keep hearing text-to-speech until you record or upload
                  a greeting. It goes live as soon as it's saved.
                </p>
              )}
              <div className="flex gap-1 text-xs">
                {(
                  [
                    { key: "record", label: "Record", icon: Mic },
                    { key: "upload", label: "Upload file", icon: Upload },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setSource(s.key)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors",
                      source === s.key
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    <s.icon className="h-3.5 w-3.5" />
                    {s.label}
                  </button>
                ))}
                {replacing && (
                  <button
                    type="button"
                    onClick={() => setReplacing(false)}
                    className="ml-auto text-[11px] text-muted-foreground hover:underline"
                  >
                    Cancel
                  </button>
                )}
              </div>

              {source === "record" ? (
                <GreetingRecorder
                  onUse={(wav) => upload(wav, `greeting-${kind}.wav`)}
                  uploading={uploading}
                  disabled={busy}
                />
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    if (!busy) handleFile(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => !busy && fileRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !busy)
                      fileRef.current?.click();
                  }}
                  className={cn(
                    "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-all duration-200",
                    dragOver
                      ? "border-primary bg-primary/5 scale-[1.01]"
                      : "border-border hover:border-primary/40 hover:bg-muted/40",
                    busy && "opacity-60 cursor-not-allowed",
                  )}
                >
                  {uploading ? (
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  ) : (
                    <Upload className="h-6 w-6 text-primary" />
                  )}
                  <p className="text-sm font-medium">
                    {uploading
                      ? "Uploading…"
                      : "Drop an MP3 or WAV here, or click to browse"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Max {MAX_MB} MB
                  </p>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,.mp3,.wav"
                    className="hidden"
                    onChange={(e) => {
                      handleFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default GreetingEditor;
