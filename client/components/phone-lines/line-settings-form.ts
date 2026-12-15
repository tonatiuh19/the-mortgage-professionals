/**
 * Line settings form model: Formik values ⇄ PhoneLine, Yup schema, and a
 * diff that produces an UpdatePhoneLineRequest with only the changed fields.
 * Pure (no React) so it can be unit tested.
 */
import * as Yup from "yup";
import type {
  PhoneLine,
  PhoneLineGreetingMode,
  UpdatePhoneLineRequest,
} from "@shared/api";
import {
  DEFAULT_AFTER_HOURS_EN,
  DEFAULT_GREETING_EN,
  PHONE_LINE_LIMITS,
  WEEKDAY_KEYS,
  isValidTimeZone,
  type BusinessHoursWeek,
  type PhoneLineHoliday,
} from "@shared/phone-lines";

export interface LineSettingsValues {
  ring_timeout_sec: number;
  screen_cell_calls: boolean;
  voicemail_enabled: boolean;
  voicemail_max_seconds: number;
  greeting_mode: PhoneLineGreetingMode;
  greeting_text_en: string;
  greeting_text_es: string;
  after_hours_greeting_mode: PhoneLineGreetingMode;
  after_hours_text_en: string;
  after_hours_text_es: string;
  business_hours_enabled: boolean;
  timezone: string;
  business_hours: BusinessHoursWeek;
  holidays: PhoneLineHoliday[];
}

const cloneWeek = (week: BusinessHoursWeek): BusinessHoursWeek =>
  Object.fromEntries(
    WEEKDAY_KEYS.map((d) => [d, (week?.[d] || []).map((w) => ({ ...w }))]),
  ) as BusinessHoursWeek;

/** Baseline form values for a saved line (empty English text → the default). */
export function lineToFormValues(line: PhoneLine): LineSettingsValues {
  return {
    ring_timeout_sec: line.ring_timeout_sec,
    screen_cell_calls: line.screen_cell_calls,
    voicemail_enabled: line.voicemail_enabled,
    voicemail_max_seconds: line.voicemail_max_seconds,
    greeting_mode: line.greeting_mode,
    greeting_text_en: line.greeting_text_en || DEFAULT_GREETING_EN,
    greeting_text_es: line.greeting_text_es || "",
    after_hours_greeting_mode: line.after_hours_greeting_mode,
    after_hours_text_en: line.after_hours_text_en || DEFAULT_AFTER_HOURS_EN,
    after_hours_text_es: line.after_hours_text_es || "",
    business_hours_enabled: line.business_hours_enabled,
    timezone: line.timezone,
    business_hours: cloneWeek(line.business_hours),
    holidays: (line.holidays || []).map((h) => ({ ...h })),
  };
}

const TEXT_KEYS = [
  "greeting_text_en",
  "greeting_text_es",
  "after_hours_text_en",
  "after_hours_text_es",
] as const;

const normHolidays = (list: PhoneLineHoliday[]) =>
  JSON.stringify(
    [...list]
      .map((h) => ({ date: h.date, label: (h.label || "").trim() }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  );
const normWeek = (week: BusinessHoursWeek) =>
  JSON.stringify(
    WEEKDAY_KEYS.map((d) =>
      [...(week[d] || [])].sort((a, b) => a.open.localeCompare(b.open)),
    ),
  );

/** Only the fields that differ from the saved line. */
export function diffLineSettings(
  values: LineSettingsValues,
  line: PhoneLine,
): UpdatePhoneLineRequest {
  const base = lineToFormValues(line);
  const patch: UpdatePhoneLineRequest = {};
  for (const k of [
    "ring_timeout_sec",
    "voicemail_max_seconds",
    "screen_cell_calls",
    "voicemail_enabled",
    "business_hours_enabled",
    "greeting_mode",
    "after_hours_greeting_mode",
    "timezone",
  ] as const) {
    if (values[k] !== base[k]) (patch as any)[k] = values[k];
  }
  for (const k of TEXT_KEYS) {
    const v = values[k].trim();
    if (v !== base[k].trim()) patch[k] = v || null;
  }
  if (normWeek(values.business_hours) !== normWeek(base.business_hours)) {
    patch.business_hours = values.business_hours;
  }
  if (normHolidays(values.holidays) !== normHolidays(base.holidays)) {
    patch.holidays = values.holidays.map((h) =>
      h.label?.trim()
        ? { date: h.date, label: h.label.trim() }
        : { date: h.date },
    );
  }
  return patch;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const windowSchema = Yup.object({
  open: Yup.string().matches(HHMM, "Use HH:MM").required("Required"),
  close: Yup.string().matches(HHMM, "Use HH:MM").required("Required"),
}).test("order", "Closing time must be after opening time", (w) =>
  !w?.open || !w?.close ? true : w.open < w.close,
);

const daySchema = Yup.array()
  .of(windowSchema)
  .max(
    PHONE_LINE_LIMITS.windowsPerDayMax,
    `At most ${PHONE_LINE_LIMITS.windowsPerDayMax} windows per day`,
  )
  .test("overlap", "Time windows overlap", (list) => {
    if (!list || list.length < 2) return true;
    const sorted = [...list]
      .filter((w) => w?.open && w?.close)
      .sort((a, b) => a.open.localeCompare(b.open));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].open < sorted[i - 1].close) return false;
    }
    return true;
  });

const greetingText = (required: boolean) => {
  const s = Yup.string()
    .trim()
    .max(
      PHONE_LINE_LIMITS.greetingTextMax,
      `Keep it under ${PHONE_LINE_LIMITS.greetingTextMax} characters`,
    );
  return required
    ? s.required("An English greeting is required (it's also the fallback)")
    : s;
};

export const lineSettingsSchema = Yup.object({
  ring_timeout_sec: Yup.number()
    .min(PHONE_LINE_LIMITS.ringTimeoutMin)
    .max(PHONE_LINE_LIMITS.ringTimeoutMax)
    .required(),
  voicemail_max_seconds: Yup.number()
    .min(PHONE_LINE_LIMITS.voicemailMaxSecondsMin)
    .max(PHONE_LINE_LIMITS.voicemailMaxSecondsMax)
    .required(),
  greeting_text_en: greetingText(true),
  greeting_text_es: greetingText(false),
  after_hours_text_en: greetingText(true),
  after_hours_text_es: greetingText(false),
  timezone: Yup.string()
    .required("Pick a timezone")
    .test("tz", "Unknown timezone", (v) => isValidTimeZone(v)),
  business_hours: Yup.object(
    Object.fromEntries(WEEKDAY_KEYS.map((d) => [d, daySchema])),
  ),
  holidays: Yup.array()
    .of(
      Yup.object({
        date: Yup.string()
          .matches(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")
          .required("Pick a date"),
        label: Yup.string().max(80, "Max 80 characters"),
      }),
    )
    .max(
      PHONE_LINE_LIMITS.holidaysMax,
      `At most ${PHONE_LINE_LIMITS.holidaysMax} holidays`,
    )
    .test("unique", "Each date can only be listed once", (list) => {
      const dates = (list || []).map((h) => h?.date).filter(Boolean);
      return new Set(dates).size === dates.length;
    }),
});

/** Business-hours presets for the quick-pick chips. */
export function weekdayPreset(open: string, close: string): BusinessHoursWeek {
  return Object.fromEntries(
    WEEKDAY_KEYS.map((d) => [
      d,
      d === "sat" || d === "sun" ? [] : [{ open, close }],
    ]),
  ) as BusinessHoursWeek;
}

export const US_TIME_ZONES: Array<{ value: string; label: string }> = [
  { value: "America/New_York", label: "Eastern (New York)" },
  { value: "America/Chicago", label: "Central (Chicago)" },
  { value: "America/Denver", label: "Mountain (Denver)" },
  { value: "America/Phoenix", label: "Arizona (Phoenix, no DST)" },
  { value: "America/Los_Angeles", label: "Pacific (Los Angeles)" },
  { value: "America/Anchorage", label: "Alaska (Anchorage)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Honolulu)" },
  { value: "America/Puerto_Rico", label: "Atlantic (Puerto Rico)" },
];

/** ≈ number of rings in `seconds` (~5s per ring). */
export const approxRings = (seconds: number) =>
  Math.max(1, Math.round(seconds / 5));
