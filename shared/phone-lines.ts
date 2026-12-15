/**
 * Phone lines + voicemail — pure helpers (source of truth).
 *
 * Used by the client (settings UI validation/preview) and by smoke tests.
 * `api/index.ts` carries an inlined copy (Vercel bundles only that file) —
 * keep both in sync when changing behavior.
 */

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const WEEKDAY_KEYS: WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export interface BusinessHoursWindow {
  /** "HH:MM" 24h, local to the line timezone */
  open: string;
  close: string;
}
export type BusinessHoursWeek = Record<WeekdayKey, BusinessHoursWindow[]>;
export interface PhoneLineHoliday {
  /** YYYY-MM-DD in the line timezone */
  date: string;
  label?: string;
}

export const DEFAULT_BUSINESS_HOURS: BusinessHoursWeek = {
  mon: [{ open: "09:00", close: "18:00" }],
  tue: [{ open: "09:00", close: "18:00" }],
  wed: [{ open: "09:00", close: "18:00" }],
  thu: [{ open: "09:00", close: "18:00" }],
  fri: [{ open: "09:00", close: "18:00" }],
  sat: [],
  sun: [],
};

export const PHONE_LINE_LIMITS = {
  ringTimeoutMin: 10,
  ringTimeoutMax: 60,
  voicemailMaxSecondsMin: 30,
  voicemailMaxSecondsMax: 600,
  greetingTextMax: 600,
  windowsPerDayMax: 4,
  holidaysMax: 60,
  greetingAudioMaxBytes: 5 * 1024 * 1024,
} as const;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const n = typeof value === "number" ? value : parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Last 10 digits — how we compare US numbers regardless of formatting. */
export function phoneLast10(raw: string | null | undefined): string {
  return String(raw || "")
    .replace(/\D/g, "")
    .slice(-10);
}

/** Normalize a US/Canada number to E.164, or null when it isn't one. */
export function normalizeUsE164(raw: string | null | undefined): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[2-9]\d{2}[2-9]\d{6}$/.test(digits))
    return `+1${digits}`;
  if (digits.length === 11 && /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits))
    return `+${digits}`;
  return null;
}

/** "(562) 548-8560" */
export function formatUsPhone(raw: string | null | undefined): string {
  const d = phoneLast10(raw);
  if (d.length !== 10) return String(raw || "");
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/**
 * NANP area codes that are outside the US/Canada domestic rate (Caribbean etc.)
 * and the usual toll-fraud targets, plus premium 900/976.
 */
const BLOCKED_NANP_AREA_CODES = new Set([
  "900",
  "976",
  "242",
  "246",
  "264",
  "268",
  "284",
  "345",
  "441",
  "473",
  "649",
  "658",
  "664",
  "721",
  "758",
  "767",
  "784",
  "809",
  "829",
  "849",
  "868",
  "869",
  "876",
]);

export type OutboundDestinationCheck =
  | { ok: true; e164: string }
  | { ok: false; reason: "invalid" | "emergency" | "premium_or_international" };

/** Browser softphone guard: US/Canada domestic only, no premium/Caribbean, no 911. */
export function checkOutboundDestination(
  raw: string | null | undefined,
): OutboundDestinationCheck {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits === "911" || digits === "933")
    return { ok: false, reason: "emergency" };
  if (String(raw || "").trim().startsWith("+") && !digits.startsWith("1"))
    return { ok: false, reason: "premium_or_international" };
  if (digits.length > 11 || (digits.length === 11 && !digits.startsWith("1")))
    return { ok: false, reason: "premium_or_international" };
  const e164 = normalizeUsE164(digits);
  if (!e164) return { ok: false, reason: "invalid" };
  if (BLOCKED_NANP_AREA_CODES.has(e164.slice(2, 5)))
    return { ok: false, reason: "premium_or_international" };
  return { ok: true, e164 };
}

/** Sanitize a business-hours payload. Invalid windows are dropped. */
export function sanitizeBusinessHours(raw: unknown): BusinessHoursWeek {
  let obj: any = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = null;
    }
  }
  const out = {} as BusinessHoursWeek;
  for (const day of WEEKDAY_KEYS) {
    const list = Array.isArray(obj?.[day]) ? obj[day] : [];
    out[day] = list
      .filter(
        (w: any) =>
          w &&
          HHMM.test(String(w.open)) &&
          HHMM.test(String(w.close)) &&
          String(w.open) < String(w.close),
      )
      .slice(0, PHONE_LINE_LIMITS.windowsPerDayMax)
      .map((w: any) => ({ open: String(w.open), close: String(w.close) }))
      .sort((a: BusinessHoursWindow, b: BusinessHoursWindow) =>
        a.open.localeCompare(b.open),
      );
  }
  return out;
}

export function sanitizeHolidays(raw: unknown): PhoneLineHoliday[] {
  let list: any = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: PhoneLineHoliday[] = [];
  for (const h of list) {
    const date = String(h?.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(date)) continue;
    if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) continue;
    seen.add(date);
    const label = String(h?.label || "")
      .trim()
      .slice(0, 80);
    out.push(label ? { date, label } : { date });
  }
  return out
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, PHONE_LINE_LIMITS.holidaysMax);
}

export function isValidTimeZone(tz: string | null | undefined): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of `now` in `timeZone`. */
export function zonedParts(
  now: Date,
  timeZone: string,
): { date: string; weekday: WeekdayKey; hhmm: string } {
  const tz = isValidTimeZone(timeZone) ? timeZone : "America/Los_Angeles";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const weekday = get("weekday").toLowerCase().slice(0, 3) as WeekdayKey;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday,
    hhmm: `${get("hour")}:${get("minute")}`,
  };
}

export type BusinessHoursState =
  | { open: true }
  | { open: false; reason: "holiday" | "closed"; holiday?: string };

/** Is the line open at `now`? Disabled business hours = always open. */
export function evaluateBusinessHours(
  cfg: {
    enabled: boolean;
    timezone: string;
    hours: unknown;
    holidays: unknown;
  },
  now: Date = new Date(),
): BusinessHoursState {
  if (!cfg.enabled) return { open: true };
  const { date, weekday, hhmm } = zonedParts(now, cfg.timezone);
  const holiday = sanitizeHolidays(cfg.holidays).find((h) => h.date === date);
  if (holiday)
    return { open: false, reason: "holiday", holiday: holiday.label };
  const windows = sanitizeBusinessHours(cfg.hours)[weekday] || [];
  const open = windows.some((w) => hhmm >= w.open && hhmm < w.close);
  return open ? { open: true } : { open: false, reason: "closed" };
}

export const DEFAULT_GREETING_EN =
  "Thank you for calling. We're unable to answer right now. Please leave your name, phone number, and a brief message after the tone, and we'll call you back as soon as possible.";
export const DEFAULT_AFTER_HOURS_EN =
  "Thank you for calling. Our office is currently closed. Please leave your name, phone number, and a brief message after the tone, and we'll return your call on the next business day.";

export type GreetingPlan =
  | { kind: "play"; url: string }
  | { kind: "say"; en: string; es: string | null };

export interface GreetingSource {
  greeting_mode: "tts" | "audio";
  greeting_text_en: string | null;
  greeting_text_es: string | null;
  greeting_audio_url: string | null;
  after_hours_greeting_mode: "tts" | "audio";
  after_hours_text_en: string | null;
  after_hours_text_es: string | null;
  after_hours_audio_url: string | null;
}

/** Twilio <Play> can fetch only public http(s) audio. */
export function isPlayableGreetingUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /\.(mp3|wav)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Pick audio vs TTS for the in-hours or after-hours greeting, with safe fallbacks. */
export function resolveGreetingPlan(
  line: GreetingSource,
  afterHours: boolean,
): GreetingPlan {
  if (afterHours) {
    if (
      line.after_hours_greeting_mode === "audio" &&
      isPlayableGreetingUrl(line.after_hours_audio_url)
    )
      return { kind: "play", url: line.after_hours_audio_url! };
    const en = (line.after_hours_text_en || "").trim();
    if (en)
      return {
        kind: "say",
        en,
        es: (line.after_hours_text_es || "").trim() || null,
      };
    // No after-hours text → fall through to the regular greeting's Spanish but generic English
    return {
      kind: "say",
      en: DEFAULT_AFTER_HOURS_EN,
      es: (line.after_hours_text_es || "").trim() || null,
    };
  }
  if (
    line.greeting_mode === "audio" &&
    isPlayableGreetingUrl(line.greeting_audio_url)
  )
    return { kind: "play", url: line.greeting_audio_url! };
  return {
    kind: "say",
    en: (line.greeting_text_en || "").trim() || DEFAULT_GREETING_EN,
    es: (line.greeting_text_es || "").trim() || null,
  };
}

/** Detect MP3 / WAV from magic bytes (never trust the browser mimetype). */
export function sniffGreetingAudio(
  bytes: Uint8Array,
): "mp3" | "wav" | null {
  if (bytes.length < 12) return null;
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...Array.from(bytes.slice(start, start + len)));
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") return "wav";
  if (ascii(0, 3) === "ID3") return "mp3";
  // MPEG frame sync: 11 set bits
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "mp3";
  return null;
}

/** Voice Intelligence sentences → text + length-weighted confidence. */
export function scoreTranscriptSentences(
  sentences: Array<{ transcript?: unknown; confidence?: unknown }>,
): { text: string; confidence: number } {
  let weight = 0;
  let sum = 0;
  const parts: string[] = [];
  for (const s of sentences || []) {
    const t = String(s?.transcript || "").trim();
    if (!t) continue;
    parts.push(t);
    const c = Number(s?.confidence);
    if (Number.isFinite(c)) {
      sum += c * t.length;
      weight += t.length;
    }
  }
  return { text: parts.join(" "), confidence: weight ? sum / weight : 0 };
}

/** Choose the best language result (highest confidence with text). */
export function pickBestTranscript(
  results: Array<{ lang: string; text: string; confidence: number }>,
): { lang: string; text: string; confidence: number } | null {
  return (
    results
      .filter((r) => r.text.trim())
      .sort((a, b) => b.confidence - a.confidence)[0] ?? null
  );
}

/** Twilio <Dial> outcome → call_status + whether to offer voicemail. */
export function classifyDialOutcome(dialCallStatus: string): {
  status: "answered" | "missed" | "voicemail";
  offerVoicemail: boolean;
} {
  switch (dialCallStatus) {
    case "answered":
    case "completed":
      return { status: "answered", offerVoicemail: false };
    case "canceled":
      // Caller hung up while it was ringing — nobody to record.
      return { status: "missed", offerVoicemail: false };
    default:
      // no-answer | busy | failed
      return { status: "voicemail", offerVoicemail: true };
  }
}

/** SMS alert body for a new voicemail (kept under 2 segments). */
export function buildVoicemailSmsAlert(params: {
  callerDisplay: string;
  lineName: string;
  durationSec: number | null;
  transcript: string | null;
  link: string;
}): string {
  const dur = params.durationSec ? ` (${params.durationSec}s)` : "";
  const head = `New voicemail on ${params.lineName} from ${params.callerDisplay}${dur}.`;
  const tail = ` Listen: ${params.link}`;
  const budget = 300 - head.length - tail.length - 4;
  const t = (params.transcript || "").replace(/\s+/g, " ").trim();
  const quote =
    t && budget > 20
      ? ` "${t.length > budget ? `${t.slice(0, budget - 1)}…` : t}"`
      : "";
  return `${head}${quote}${tail}`;
}

/**
 * Live calls are NOT recorded (California two-party consent) — only voicemail.
 * The client uses this to skip "Recording processing…" states and polling for
 * regular calls. Flip only together with a recording-consent announcement.
 */
export const LIVE_CALL_RECORDING_ENABLED = false;

export const CALL_STATUS_LABELS: Record<string, string> = {
  ringing: "Ringing",
  answered: "Answered",
  completed: "Completed",
  missed: "Missed",
  voicemail: "Voicemail",
  after_hours: "After hours",
  blocked: "Blocked",
  failed: "Not connected",
};
