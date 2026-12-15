/**
 * SetupChecklist — health of a phone line: Twilio account, number, the four
 * webhooks, browser-calling API key, cron secret and transcription mode.
 * "Connect number" points the webhooks here; a 409 (number wired to another
 * app) opens a take-over confirmation.
 */
import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  ConnectPhoneLineResponse,
  PhoneLinesSetupStatus,
  PhoneLineWithDetails,
} from "@shared/api";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { logger } from "@/lib/logger";
import { useAppDispatch } from "@/store/hooks";
import { connectPhoneLine } from "@/store/slices/phoneLinesSlice";

type CheckLevel = "ok" | "error" | "warn";

interface CheckItem {
  key: string;
  label: string;
  level: CheckLevel;
  detail?: string;
}

/** Build the checklist rows (exported for reuse in summaries). */
export function buildSetupChecks(
  line: PhoneLineWithDetails,
  setup: PhoneLinesSetupStatus | null,
): CheckItem[] {
  const checks = line.twilio?.checks;
  const items: CheckItem[] = [
    {
      key: "twilio",
      label: "Twilio account connected",
      level: setup?.twilio_configured ? "ok" : "error",
      detail: setup?.twilio_configured
        ? undefined
        : setup?.twilio_error || "Set TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN",
    },
    {
      key: "found",
      label: "Number found in Twilio account",
      level: line.twilio?.found ? "ok" : "error",
      detail: line.twilio?.found
        ? undefined
        : "Buy or port this number into the Twilio account",
    },
    {
      key: "voice",
      label: "Incoming call webhook",
      level: checks?.voice ? "ok" : "error",
    },
    {
      key: "fallback",
      label: "Fallback webhook (if the app is down)",
      level: checks?.fallback ? "ok" : "error",
    },
    {
      key: "status",
      label: "Call status callback",
      level: checks?.status ? "ok" : "error",
    },
    {
      key: "sms",
      label: "SMS webhook",
      level: checks?.sms ? "ok" : "error",
    },
    {
      key: "api_key",
      label: "Browser calling credentials",
      level: setup?.api_key_configured ? "ok" : "warn",
      detail: setup?.api_key_configured
        ? undefined
        : "Browser calling needs TWILIO_API_KEY/TWILIO_API_SECRET",
    },
    {
      key: "cron",
      label: "Scheduled jobs secret",
      level: setup?.cron_secret_configured ? "ok" : "warn",
      detail: setup?.cron_secret_configured
        ? undefined
        : "Set CRON_SECRET so background jobs (e.g. transcription follow-ups) can run",
    },
    {
      key: "transcription",
      label:
        setup?.voicemail_transcription === "intelligence"
          ? "Voicemail transcription · Voice Intelligence"
          : setup?.voicemail_transcription === "legacy"
            ? "Voicemail transcription · Twilio basic"
            : "Voicemail transcription · Off",
      level: setup?.voicemail_transcription === "off" ? "warn" : "ok",
      detail:
        setup?.voicemail_transcription === "off"
          ? "Voicemails will be saved without a transcript"
          : undefined,
    },
  ];
  return items;
}

const LevelIcon: React.FC<{ level: CheckLevel }> = ({ level }) =>
  level === "ok" ? (
    <CheckCircle2 className="h-4 w-4 text-green-600 flex-shrink-0" />
  ) : level === "warn" ? (
    <AlertTriangle className="h-4 w-4 text-amber-500 flex-shrink-0" />
  ) : (
    <XCircle className="h-4 w-4 text-destructive flex-shrink-0" />
  );

interface SetupChecklistProps {
  line: PhoneLineWithDetails;
  setup: PhoneLinesSetupStatus | null;
}

const SetupChecklist: React.FC<SetupChecklistProps> = ({ line, setup }) => {
  const dispatch = useAppDispatch();
  const { toast } = useToast();
  const [connecting, setConnecting] = useState(false);
  const [conflict, setConflict] = useState<
    ConnectPhoneLineResponse["current"] | null
  >(null);

  const items = buildSetupChecks(line, setup);
  const webhooksOk = items
    .filter((i) => ["voice", "fallback", "status", "sms"].includes(i.key))
    .every((i) => i.level === "ok");
  const okCount = items.filter((i) => i.level === "ok").length;
  const pct = Math.round((okCount / items.length) * 100);
  const canConnect = !!setup?.twilio_configured && !!line.twilio?.found;

  const connect = async (takeOver = false) => {
    setConnecting(true);
    try {
      await dispatch(connectPhoneLine({ id: line.id, takeOver })).unwrap();
      setConflict(null);
      toast({
        title: "Number connected",
        description: "Calls and texts to this number now reach the CRM.",
      });
    } catch (err) {
      const res = err as ConnectPhoneLineResponse;
      if (res?.current) {
        setConflict(res.current);
      } else {
        logger.error("[SetupChecklist] connect failed", res);
        toast({
          title: "Couldn't connect number",
          description: res?.error || "Failed to connect number",
          variant: "destructive",
        });
      }
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Progress */}
      <div className="flex items-center gap-3">
        <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "absolute inset-y-0 left-0 rounded-full transition-all duration-700 ease-out",
              pct === 100 ? "bg-green-500" : "bg-primary",
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {okCount}/{items.length} ready
        </span>
      </div>

      <ul className="space-y-1">
        {items.map((item, i) => (
          <li
            key={item.key}
            className={cn(
              "flex items-start gap-2.5 rounded-lg px-2.5 py-2 animate-in fade-in-0 slide-in-from-left-1",
              item.level === "error" && "bg-destructive/5",
              item.level === "warn" && "bg-amber-50 dark:bg-amber-500/10",
            )}
            style={{ animationDelay: `${i * 30}ms`, animationFillMode: "both" }}
          >
            <LevelIcon level={item.level} />
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">
                {item.label}
              </p>
              {item.detail && (
                <p
                  className={cn(
                    "text-[11px]",
                    item.level === "warn"
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-muted-foreground",
                  )}
                >
                  {item.detail}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div
        className={cn(
          "flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border p-3",
          webhooksOk
            ? "border-green-200 bg-green-50/60 dark:border-green-500/30 dark:bg-green-500/10"
            : "border-amber-300 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/10",
        )}
      >
        <div className="flex items-start gap-2 flex-1 min-w-0">
          {webhooksOk ? (
            <ShieldCheck className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
          ) : (
            <Link2 className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
          )}
          <p className="text-xs text-foreground">
            {webhooksOk
              ? "All webhooks point at this app."
              : "Connect the number so calls, voicemail and texts flow into the CRM."}
          </p>
        </div>
        <Button
          size="sm"
          variant={webhooksOk ? "outline" : "default"}
          className="h-8 gap-1.5 text-xs w-full sm:w-auto"
          onClick={() => connect(false)}
          disabled={connecting || !canConnect}
        >
          {connecting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Link2 className="h-3.5 w-3.5" />
          )}
          {webhooksOk ? "Re-connect" : "Connect number"}
        </Button>
      </div>

      <AlertDialog
        open={!!conflict}
        onOpenChange={(o) => !o && !connecting && setConflict(null)}
      >
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              This number is used by another app
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Incoming calls to this number currently go to:</p>
                <code className="block break-all rounded-md bg-muted px-2 py-1.5 text-xs text-foreground">
                  {conflict?.voice_url ||
                    (conflict?.voice_application_sid
                      ? `TwiML App ${conflict.voice_application_sid}`
                      : "another destination")}
                </code>
                <p>
                  Taking over points the voice, fallback, status and SMS
                  webhooks at this CRM. The other app will stop receiving calls
                  and texts for this number.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={connecting}>
              Keep as is
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={connecting}
              onClick={(e) => {
                e.preventDefault();
                connect(true);
              }}
              className="gap-1.5"
            >
              {connecting && <Loader2 className="h-4 w-4 animate-spin" />}
              Take over
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SetupChecklist;
