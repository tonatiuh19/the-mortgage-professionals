/**
 * CallHandlingFields — ring timeout, cell-call screening and voicemail
 * options. Renders inside the line settings Formik form.
 */
import React from "react";
import { useFormikContext } from "formik";
import { BellRing, Mic, ShieldCheck, Timer } from "lucide-react";
import { PHONE_LINE_LIMITS } from "@shared/phone-lines";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { approxRings, type LineSettingsValues } from "./line-settings-form";

const fmtDuration = (s: number) =>
  s < 60
    ? `${s}s`
    : s % 60 === 0
      ? `${s / 60} min`
      : `${Math.floor(s / 60)}m ${s % 60}s`;

export const SettingRow: React.FC<{
  icon: React.ElementType;
  title: string;
  description?: React.ReactNode;
  control?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}> = ({ icon: Icon, title, description, control, children, className }) => (
  <div className={cn("space-y-3", className)}>
    <div className="flex items-start gap-3">
      <Icon className="h-4 w-4 mt-0.5 text-primary flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description && (
          <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
        )}
      </div>
      {control && <div className="flex-shrink-0">{control}</div>}
    </div>
    {children && <div className="pl-7">{children}</div>}
  </div>
);

const CallHandlingFields: React.FC<{ disabled?: boolean }> = ({ disabled }) => {
  const { values, setFieldValue } = useFormikContext<LineSettingsValues>();
  const rings = approxRings(values.ring_timeout_sec);

  return (
    <div className="space-y-5">
      <SettingRow
        icon={Timer}
        title="Ring for"
        description="How long the team's phones ring before the caller hears voicemail."
        control={
          <span className="inline-flex flex-col items-end">
            <span className="text-sm font-semibold tabular-nums">
              {values.ring_timeout_sec}s
            </span>
            <span className="text-[11px] text-muted-foreground">
              ≈ {rings} ring{rings === 1 ? "" : "s"}
            </span>
          </span>
        }
      >
        <Slider
          min={PHONE_LINE_LIMITS.ringTimeoutMin}
          max={PHONE_LINE_LIMITS.ringTimeoutMax}
          step={5}
          value={[values.ring_timeout_sec]}
          onValueChange={([v]) => setFieldValue("ring_timeout_sec", v)}
          disabled={disabled}
          aria-label="Ring timeout in seconds"
        />
        <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
          <span>{PHONE_LINE_LIMITS.ringTimeoutMin}s</span>
          <span>{PHONE_LINE_LIMITS.ringTimeoutMax}s</span>
        </div>
      </SettingRow>

      <div className="h-px bg-border" />

      <SettingRow
        icon={ShieldCheck}
        title="Screen cell phone calls"
        description="Cell phones must press 1 to accept, so a carrier's voicemail can't grab the call before your office voicemail does."
        control={
          <Switch
            checked={values.screen_cell_calls}
            onCheckedChange={(v) => setFieldValue("screen_cell_calls", v)}
            disabled={disabled}
            aria-label="Screen cell phone calls"
          />
        }
      />

      <div className="h-px bg-border" />

      <SettingRow
        icon={BellRing}
        title="Voicemail"
        description={
          values.voicemail_enabled
            ? "Unanswered callers can leave a message; the team is alerted."
            : "Unanswered calls hear the greeting, then hang up."
        }
        control={
          <Switch
            checked={values.voicemail_enabled}
            onCheckedChange={(v) => setFieldValue("voicemail_enabled", v)}
            disabled={disabled}
            aria-label="Voicemail enabled"
          />
        }
      >
        {values.voicemail_enabled && (
          <div className="space-y-2 animate-in fade-in-0 slide-in-from-top-1">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Mic className="h-3.5 w-3.5" />
                Max message length
              </span>
              <span className="font-semibold tabular-nums">
                {fmtDuration(values.voicemail_max_seconds)}
              </span>
            </div>
            <Slider
              min={PHONE_LINE_LIMITS.voicemailMaxSecondsMin}
              max={PHONE_LINE_LIMITS.voicemailMaxSecondsMax}
              step={30}
              value={[values.voicemail_max_seconds]}
              onValueChange={([v]) => setFieldValue("voicemail_max_seconds", v)}
              disabled={disabled}
              aria-label="Max voicemail length in seconds"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>
                {fmtDuration(PHONE_LINE_LIMITS.voicemailMaxSecondsMin)}
              </span>
              <span>
                {fmtDuration(PHONE_LINE_LIMITS.voicemailMaxSecondsMax)}
              </span>
            </div>
          </div>
        )}
      </SettingRow>
    </div>
  );
};

export default CallHandlingFields;
