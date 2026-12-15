/**
 * Voicemail + call-status pieces for conversation bubbles.
 *
 *  • VoicemailBadge     — "Voicemail" pill, with a pulsing "New" state until heard
 *  • VoicemailTranscript — transcript / pending / failed (with admin retry)
 *  • CallStatusChip     — Missed / After hours / Answered … for non-recorded calls
 */
import React, { useEffect, useState } from "react";
import {
  Voicemail,
  Loader2,
  RotateCw,
  PhoneMissed,
  PhoneIncoming,
  PhoneOutgoing,
  Moon,
  PhoneOff,
  Ban,
  Download,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  retranscribeVoicemail,
  fetchRecordingLink,
} from "@/store/slices/phoneLinesSlice";
import { CALL_STATUS_LABELS } from "@shared/phone-lines";
import { logger } from "@/lib/logger";

export function VoicemailBadge({
  commId,
  heardAt,
  afterHours,
  onDark,
}: {
  commId: number;
  heardAt: string | null | undefined;
  afterHours?: boolean;
  onDark?: boolean;
}) {
  const heardLocally = useAppSelector((s) =>
    s.phoneLines.heardIds.includes(commId),
  );
  const isNew = !heardAt && !heardLocally;
  return (
    <div className="flex items-center gap-1.5 self-start">
      <div
        className={cn(
          "inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5",
          onDark ? "bg-amber-400/20 text-amber-200" : "bg-amber-100 text-amber-700",
        )}
      >
        {afterHours ? <Moon className="h-3 w-3" /> : <Voicemail className="h-3 w-3" />}
        {afterHours ? "After-hours voicemail" : "Voicemail"}
      </div>
      {isNew && (
        <span
          className="relative inline-flex items-center rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground animate-in fade-in zoom-in-95"
          aria-label="Not listened to yet"
        >
          <span className="absolute inset-0 rounded-full bg-primary/60 animate-ping" />
          <span className="relative">New</span>
        </span>
      )}
    </div>
  );
}

export function VoicemailTranscript({
  commId,
  text,
  status,
  language,
  canRetry,
  onDark,
}: {
  commId: number;
  text: string | null | undefined;
  status: string | null | undefined;
  language?: string | null;
  canRetry?: boolean;
  onDark?: boolean;
}) {
  const dispatch = useAppDispatch();
  const [retrying, setRetrying] = useState(false);
  const [retryNote, setRetryNote] = useState<string | null>(null);

  if (text) {
    return (
      <div
        className={cn(
          "rounded-lg px-2.5 py-2 text-xs italic leading-relaxed",
          onDark
            ? "bg-white/10 text-white/85"
            : "bg-amber-50 text-amber-900 border border-amber-200",
        )}
      >
        “{text}”
        {language === "es" && (
          <span className="ml-1.5 not-italic text-[10px] font-semibold uppercase opacity-70">
            ES
          </span>
        )}
      </div>
    );
  }

  const muted = onDark ? "text-white/60" : "text-muted-foreground";
  if (status === "pending" || !status) {
    return (
      <div className={cn("flex items-center gap-1.5 text-[11px] italic", muted)}>
        <Loader2 className="h-3 w-3 animate-spin" />
        Transcribing…
      </div>
    );
  }

  const retry = async () => {
    setRetrying(true);
    setRetryNote(null);
    try {
      const res = await dispatch(retranscribeVoicemail(commId)).unwrap();
      setRetryNote(
        res.transcript_status === "pending" || res.transcript_status === "completed"
          ? "Transcription restarted — it'll appear here shortly."
          : "Transcription is still unavailable. Check Voice Intelligence in Twilio.",
      );
    } catch (e) {
      logger.warn("Voicemail retranscribe failed", e);
      setRetryNote("Couldn't restart transcription.");
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-[11px] italic", muted)}>
      {status === "unavailable"
        ? "No transcript (transcription not enabled)"
        : "No transcript — the message may be silent or unclear."}
      {canRetry && (
        <button
          type="button"
          onClick={retry}
          disabled={retrying}
          className={cn(
            "not-italic inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition-colors",
            onDark ? "hover:bg-white/10" : "hover:bg-muted-foreground/10",
          )}
        >
          <RotateCw className={cn("h-3 w-3", retrying && "animate-spin")} />
          Retry
        </button>
      )}
      {retryNote && <span className="not-italic w-full">{retryNote}</span>}
    </div>
  );
}

const STATUS_STYLE: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; light: string; dark: string }
> = {
  missed: { icon: PhoneMissed, light: "bg-red-50 text-red-700 border-red-200", dark: "bg-red-400/15 text-red-200 border-transparent" },
  after_hours: { icon: Moon, light: "bg-indigo-50 text-indigo-700 border-indigo-200", dark: "bg-indigo-400/15 text-indigo-200 border-transparent" },
  ringing: { icon: PhoneIncoming, light: "bg-sky-50 text-sky-700 border-sky-200", dark: "bg-sky-400/15 text-sky-200 border-transparent" },
  answered: { icon: PhoneIncoming, light: "bg-emerald-50 text-emerald-700 border-emerald-200", dark: "bg-emerald-400/15 text-emerald-200 border-transparent" },
  completed: { icon: PhoneOutgoing, light: "bg-emerald-50 text-emerald-700 border-emerald-200", dark: "bg-emerald-400/15 text-emerald-200 border-transparent" },
  voicemail: { icon: Voicemail, light: "bg-amber-50 text-amber-700 border-amber-200", dark: "bg-amber-400/15 text-amber-200 border-transparent" },
  blocked: { icon: Ban, light: "bg-muted text-muted-foreground border-border", dark: "bg-white/10 text-white/70 border-transparent" },
  failed: { icon: PhoneOff, light: "bg-muted text-muted-foreground border-border", dark: "bg-white/10 text-white/70 border-transparent" },
};

export function CallStatusChip({
  status,
  onDark,
}: {
  status: string | null | undefined;
  onDark?: boolean;
}) {
  if (!status || !STATUS_STYLE[status]) return null;
  const s = STATUS_STYLE[status];
  const Icon = s.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 self-start rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        onDark ? s.dark : s.light,
      )}
    >
      <Icon className="h-3 w-3" />
      {CALL_STATUS_LABELS[status] ?? status}
    </span>
  );
}


/**
 * Call/voicemail audio player + download. Fetches a short-lived,
 * recording-scoped URL (the CRM session token never goes into a URL) and
 * refreshes it automatically if it expires mid-session.
 */
export function RecordingPlayer({
  callSid,
  isVoicemail,
  onDark,
  onPlay,
}: {
  callSid: string;
  isVoicemail: boolean;
  onDark?: boolean;
  onPlay?: () => void;
}) {
  const dispatch = useAppDispatch();
  const link = useAppSelector((s) => s.phoneLines.recordingLinks[callSid]);
  const error = useAppSelector((s) => s.phoneLines.recordingLinkErrors[callSid]);
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    dispatch(fetchRecordingLink(callSid));
  }, [callSid, dispatch]);

  if (error) {
    return (
      <div
        className={cn(
          "flex items-center gap-2 text-xs",
          onDark ? "text-white/80" : "text-muted-foreground",
        )}
      >
        <AlertCircle className="h-3.5 w-3.5" />
        <span>{error}</span>
        <button
          type="button"
          className="underline underline-offset-2"
          onClick={() => dispatch(fetchRecordingLink(callSid))}
        >
          Retry
        </button>
      </div>
    );
  }
  if (!link) {
    return (
      <div className="h-8 w-full rounded bg-muted/50 animate-pulse" aria-label="Loading recording" />
    );
  }
  const label = isVoicemail ? "voicemail" : "recording";
  return (
    <>
      <audio
        controls
        preload="metadata"
        className="w-full h-8 rounded"
        style={{ colorScheme: onDark ? "dark" : "light" }}
        src={link.url}
        onPlay={onPlay}
        onError={() => {
          // Link likely expired (tab left open > 15 min) — mint a new one once.
          if (retried) {
            logger.warn("[RecordingPlayer] audio failed after refresh", callSid);
            return;
          }
          setRetried(true);
          dispatch(fetchRecordingLink(callSid));
        }}
      />
      <a
        href={link.download_url}
        download={`${isVoicemail ? "voicemail" : "call"}-${callSid}.mp3`}
        className={cn(
          "flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 font-medium transition-colors",
          onDark
            ? "bg-white/10 text-white/80 hover:bg-white/20"
            : "bg-muted-foreground/10 text-muted-foreground hover:bg-muted-foreground/20",
        )}
      >
        <Download className="h-3.5 w-3.5" />
        Download {label}
      </a>
    </>
  );
}
