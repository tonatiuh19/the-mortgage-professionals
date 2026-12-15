/**
 * LineSettingsForm — Formik + Yup form for call handling, business hours and
 * both greetings. Saves only changed fields (diffLineSettings) through
 * updatePhoneLine; a sticky save bar appears while there are unsaved edits.
 */
import React, { useMemo } from "react";
import { FormikProvider, useFormik } from "formik";
import {
  CalendarClock,
  Loader2,
  MoonStar,
  PhoneIncoming,
  Save,
  Undo2,
  Volume2,
} from "lucide-react";
import type { PhoneLine, PhoneLineWithDetails } from "@shared/api";
import { WEEKDAY_KEYS, type BusinessHoursWeek } from "@shared/phone-lines";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { logger } from "@/lib/logger";
import { useAppDispatch } from "@/store/hooks";
import { updatePhoneLine } from "@/store/slices/phoneLinesSlice";
import SectionCard from "./SectionCard";
import CallHandlingFields from "./CallHandlingFields";
import BusinessHoursEditor, {
  type BusinessHoursValue,
} from "./BusinessHoursEditor";
import GreetingEditor from "./GreetingEditor";
import {
  US_TIME_ZONES,
  diffLineSettings,
  lineSettingsSchema,
  lineToFormValues,
  type LineSettingsValues,
} from "./line-settings-form";

const fmtTime = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return m
    ? `${h12}:${String(m).padStart(2, "0")}${suffix}`
    : `${h12}${suffix}`;
};

function summarizeHours(week: BusinessHoursWeek): string {
  const key = (d: keyof BusinessHoursWeek) => JSON.stringify(week[d] || []);
  const weekdaysSame = ["tue", "wed", "thu", "fri"].every(
    (d) => key(d as any) === key("mon"),
  );
  const weekendClosed = !week.sat?.length && !week.sun?.length;
  if (weekdaysSame && weekendClosed && week.mon?.length === 1) {
    return `Mon–Fri ${fmtTime(week.mon[0].open)}–${fmtTime(week.mon[0].close)}`;
  }
  const openDays = WEEKDAY_KEYS.filter((d) => week[d]?.length).length;
  return openDays
    ? `Custom · open ${openDays} day${openDays === 1 ? "" : "s"}`
    : "Closed every day";
}

const tzLabel = (tz: string) =>
  US_TIME_ZONES.find((z) => z.value === tz)?.label.split(" ")[0] ?? tz;

const ErrorPill = () => (
  <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">
    Needs attention
  </span>
);
const UnsavedPill = () => (
  <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-semibold text-accent-foreground">
    Unsaved
  </span>
);

interface LineSettingsFormProps {
  line: PhoneLineWithDetails;
}

const LineSettingsForm: React.FC<LineSettingsFormProps> = ({ line }) => {
  const dispatch = useAppDispatch();
  const { toast } = useToast();

  const formik = useFormik<LineSettingsValues>({
    initialValues: lineToFormValues(line),
    validationSchema: lineSettingsSchema,
    onSubmit: async (values, helpers) => {
      const patch = diffLineSettings(values, line);
      if (!Object.keys(patch).length) return;
      try {
        const res = await dispatch(
          updatePhoneLine({ id: line.id, patch }),
        ).unwrap();
        if (res.line)
          helpers.resetForm({
            values: lineToFormValues(res.line as PhoneLine),
          });
        toast({
          title: "Settings saved",
          description: `${line.friendly_name} is updated.`,
        });
      } catch (err) {
        logger.error("[LineSettingsForm] save failed", err);
        toast({
          title: "Couldn't save settings",
          description:
            typeof err === "string" ? err : "Failed to save line settings",
          variant: "destructive",
        });
      }
    },
  });

  const { values, errors, isSubmitting, submitCount, setFieldValue } = formik;
  const patch = useMemo(() => diffLineSettings(values, line), [values, line]);
  const changed = Object.keys(patch);
  const dirty = changed.length > 0;
  const showErrors = submitCount > 0;
  const has = (...keys: Array<keyof LineSettingsValues>) =>
    showErrors && keys.some((k) => !!errors[k]);
  const touchedAny = (...keys: string[]) =>
    keys.some((k) => changed.includes(k));

  const hoursValue: BusinessHoursValue = {
    enabled: values.business_hours_enabled,
    timezone: values.timezone,
    hours: values.business_hours,
    holidays: values.holidays,
  };
  const onHoursChange = (p: Partial<BusinessHoursValue>) => {
    if (p.enabled !== undefined)
      setFieldValue("business_hours_enabled", p.enabled);
    if (p.timezone !== undefined) setFieldValue("timezone", p.timezone);
    if (p.hours !== undefined) setFieldValue("business_hours", p.hours);
    if (p.holidays !== undefined) setFieldValue("holidays", p.holidays);
  };

  const errorCount = showErrors ? Object.keys(errors).length : 0;

  const submit = async () => {
    const errs = await formik.validateForm();
    if (Object.keys(errs).length) {
      toast({
        title: "Check the highlighted fields",
        description: "Some settings need fixing before they can be saved.",
        variant: "destructive",
      });
    }
    await formik.submitForm();
  };

  return (
    <FormikProvider value={formik}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-3"
      >
        <SectionCard
          icon={PhoneIncoming}
          title="Call handling"
          summary={`Rings ${values.ring_timeout_sec}s · ${
            values.voicemail_enabled
              ? `voicemail up to ${
                  values.voicemail_max_seconds < 60
                    ? `${values.voicemail_max_seconds}s`
                    : `${Math.round(values.voicemail_max_seconds / 60)} min`
                }`
              : "voicemail off"
          }${values.screen_cell_calls ? " · cell screening" : ""}`}
          status={
            has("ring_timeout_sec", "voicemail_max_seconds") ? (
              <ErrorPill />
            ) : touchedAny(
                "ring_timeout_sec",
                "screen_cell_calls",
                "voicemail_enabled",
                "voicemail_max_seconds",
              ) ? (
              <UnsavedPill />
            ) : null
          }
          highlight={has("ring_timeout_sec", "voicemail_max_seconds")}
        >
          <CallHandlingFields disabled={isSubmitting} />
        </SectionCard>

        <SectionCard
          icon={CalendarClock}
          title="Business hours"
          summary={
            values.business_hours_enabled
              ? `${summarizeHours(values.business_hours)} · ${tzLabel(values.timezone)}${
                  values.holidays.length
                    ? ` · ${values.holidays.length} holidays`
                    : ""
                }`
              : "Open 24/7"
          }
          status={
            has("business_hours", "holidays", "timezone") ? (
              <ErrorPill />
            ) : touchedAny(
                "business_hours_enabled",
                "timezone",
                "business_hours",
                "holidays",
              ) ? (
              <UnsavedPill />
            ) : null
          }
          highlight={has("business_hours", "holidays", "timezone")}
        >
          <BusinessHoursEditor
            value={hoursValue}
            onChange={onHoursChange}
            errors={showErrors ? errors : undefined}
            disabled={isSubmitting}
          />
        </SectionCard>

        <SectionCard
          icon={Volume2}
          title="Greeting"
          summary={
            values.greeting_mode === "audio"
              ? "Your recording plays before voicemail"
              : "Text-to-speech before voicemail"
          }
          status={
            has("greeting_text_en", "greeting_text_es") ? (
              <ErrorPill />
            ) : touchedAny(
                "greeting_mode",
                "greeting_text_en",
                "greeting_text_es",
              ) ? (
              <UnsavedPill />
            ) : null
          }
          highlight={has("greeting_text_en", "greeting_text_es")}
        >
          <GreetingEditor line={line} kind="regular" disabled={isSubmitting} />
        </SectionCard>

        <SectionCard
          icon={MoonStar}
          title="After-hours greeting"
          summary={
            values.business_hours_enabled
              ? values.after_hours_greeting_mode === "audio"
                ? "Recording · plays when closed or on holidays"
                : "Text-to-speech · plays when closed or on holidays"
              : "Only used when business hours are on"
          }
          status={
            has("after_hours_text_en", "after_hours_text_es") ? (
              <ErrorPill />
            ) : touchedAny(
                "after_hours_greeting_mode",
                "after_hours_text_en",
                "after_hours_text_es",
              ) ? (
              <UnsavedPill />
            ) : null
          }
          highlight={has("after_hours_text_en", "after_hours_text_es")}
        >
          <GreetingEditor
            line={line}
            kind="after_hours"
            disabled={isSubmitting}
          />
        </SectionCard>

        {/* Sticky save bar */}
        {dirty && (
          <div className="sticky bottom-3 z-10 animate-in fade-in-0 slide-in-from-bottom-4 duration-300">
            <div className="flex items-center gap-2 rounded-xl border bg-background/95 p-2.5 pl-4 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80">
              <span className="relative flex h-2 w-2 flex-shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
              </span>
              <p className="flex-1 min-w-0 truncate text-xs font-medium">
                {errorCount
                  ? `${errorCount} field${errorCount === 1 ? "" : "s"} need${errorCount === 1 ? "s" : ""} attention`
                  : `${changed.length} unsaved change${changed.length === 1 ? "" : "s"}`}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={isSubmitting}
                onClick={() =>
                  formik.resetForm({ values: lineToFormValues(line) })
                }
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Discard</span>
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {isSubmitting ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        )}
      </form>
    </FormikProvider>
  );
};

export default LineSettingsForm;
