import { describe, it, expect } from "vitest";
import {
  normalizeUsE164,
  phoneLast10,
  checkOutboundDestination,
  sanitizeBusinessHours,
  sanitizeHolidays,
  evaluateBusinessHours,
  DEFAULT_BUSINESS_HOURS,
  resolveGreetingPlan,
  isPlayableGreetingUrl,
  sniffGreetingAudio,
  scoreTranscriptSentences,
  pickBestTranscript,
  classifyDialOutcome,
  buildVoicemailSmsAlert,
  clampInt,
  DEFAULT_GREETING_EN,
  type GreetingSource,
} from "./phone-lines";

describe("phone normalization", () => {
  it("normalizes US formats to E.164", () => {
    expect(normalizeUsE164("(562) 548-8560")).toBe("+15625488560");
    expect(normalizeUsE164("1-562-548-8560")).toBe("+15625488560");
    expect(normalizeUsE164("+15625488560")).toBe("+15625488560");
  });
  it("rejects non-NANP and invalid exchange codes", () => {
    expect(normalizeUsE164("12345")).toBeNull();
    expect(normalizeUsE164("0625488560")).toBeNull();
    expect(normalizeUsE164("5621488560")).toBeNull(); // exchange starts with 1
    expect(normalizeUsE164("")).toBeNull();
    expect(normalizeUsE164(null)).toBeNull();
  });
  it("last10 compares across formats", () => {
    expect(phoneLast10("+1 (562) 548-8560")).toBe(phoneLast10("5625488560"));
  });
});

describe("outbound destination guard (toll fraud)", () => {
  it("allows domestic US numbers", () => {
    expect(checkOutboundDestination("(310) 555-2368")).toEqual({
      ok: true,
      e164: "+13105552368",
    });
  });
  it("blocks emergency, premium, Caribbean and international", () => {
    expect(checkOutboundDestination("911")).toMatchObject({
      ok: false,
      reason: "emergency",
    });
    expect(checkOutboundDestination("1-900-555-2368")).toMatchObject({
      ok: false,
    });
    expect(checkOutboundDestination("+1 876 555 2368")).toMatchObject({
      ok: false,
    }); // Jamaica
    expect(checkOutboundDestination("+44 20 7946 0958")).toMatchObject({
      ok: false,
      reason: "premium_or_international",
    });
    expect(checkOutboundDestination("+52 55 1234 5678")).toMatchObject({
      ok: false,
    });
    expect(checkOutboundDestination("abc")).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });
});

describe("business hours", () => {
  const cfg = {
    enabled: true,
    timezone: "America/Los_Angeles",
    hours: DEFAULT_BUSINESS_HOURS,
    holidays: [{ date: "2026-12-25", label: "Christmas" }],
  };
  it("open on a weekday at 10:00 PT", () => {
    // 2026-12-14 is a Monday. 10:00 PST = 18:00 UTC
    expect(evaluateBusinessHours(cfg, new Date("2026-12-14T18:00:00Z"))).toEqual(
      { open: true },
    );
  });
  it("closed at 18:00 sharp and before 09:00", () => {
    expect(
      evaluateBusinessHours(cfg, new Date("2026-12-15T02:00:00Z")),
    ).toMatchObject({ open: false, reason: "closed" }); // Mon 18:00 PT
    expect(
      evaluateBusinessHours(cfg, new Date("2026-12-14T16:59:00Z")),
    ).toMatchObject({ open: false, reason: "closed" }); // Mon 08:59 PT
  });
  it("closed on weekends and holidays (holiday uses line tz date)", () => {
    expect(
      evaluateBusinessHours(cfg, new Date("2026-12-19T19:00:00Z")),
    ).toMatchObject({ open: false }); // Saturday
    expect(
      evaluateBusinessHours(cfg, new Date("2026-12-25T19:00:00Z")),
    ).toEqual({ open: false, reason: "holiday", holiday: "Christmas" });
    // 2026-12-26 03:00 UTC is still Dec 25 in LA
    expect(
      evaluateBusinessHours(cfg, new Date("2026-12-26T03:00:00Z")),
    ).toMatchObject({ reason: "holiday" });
  });
  it("handles DST (summer PDT)", () => {
    // 2026-07-06 Monday, 09:30 PDT = 16:30 UTC
    expect(
      evaluateBusinessHours(cfg, new Date("2026-07-06T16:30:00Z")),
    ).toEqual({ open: true });
  });
  it("disabled = always open; invalid tz falls back to LA", () => {
    expect(
      evaluateBusinessHours({ ...cfg, enabled: false }, new Date("2026-12-19T19:00:00Z")),
    ).toEqual({ open: true });
    expect(
      evaluateBusinessHours(
        { ...cfg, timezone: "Not/AZone" },
        new Date("2026-12-14T18:00:00Z"),
      ),
    ).toEqual({ open: true });
  });
  it("sanitizes malformed hours and holidays", () => {
    const h = sanitizeBusinessHours({
      mon: [
        { open: "18:00", close: "09:00" },
        { open: "13:00", close: "17:00" },
        { open: "09:00", close: "12:00" },
      ],
      tue: "nope",
      wed: [{ open: "25:00", close: "26:00" }],
    });
    expect(h.mon).toEqual([
      { open: "09:00", close: "12:00" },
      { open: "13:00", close: "17:00" },
    ]);
    expect(h.tue).toEqual([]);
    expect(h.wed).toEqual([]);
    expect(h.sun).toEqual([]);
    expect(sanitizeBusinessHours("{bad json")).toMatchObject({ mon: [] });
    expect(
      sanitizeHolidays([
        { date: "2026-12-25" },
        { date: "2026-12-25", label: "dup" },
        { date: "12/31/2026" },
        { date: "2026-01-01", label: "New Year" },
      ]),
    ).toEqual([
      { date: "2026-01-01", label: "New Year" },
      { date: "2026-12-25" },
    ]);
  });
});

describe("greeting plan", () => {
  const base: GreetingSource = {
    greeting_mode: "tts",
    greeting_text_en: "Hi there",
    greeting_text_es: "Hola",
    greeting_audio_url: null,
    after_hours_greeting_mode: "tts",
    after_hours_text_en: "We are closed",
    after_hours_text_es: null,
    after_hours_audio_url: null,
  };
  it("uses TTS EN+ES in hours", () => {
    expect(resolveGreetingPlan(base, false)).toEqual({
      kind: "say",
      en: "Hi there",
      es: "Hola",
    });
  });
  it("uses after-hours text when closed", () => {
    expect(resolveGreetingPlan(base, true)).toEqual({
      kind: "say",
      en: "We are closed",
      es: null,
    });
  });
  it("plays audio only when URL is https mp3/wav, else falls back to TTS", () => {
    expect(
      resolveGreetingPlan(
        { ...base, greeting_mode: "audio", greeting_audio_url: "https://cdn.x/g.mp3" },
        false,
      ),
    ).toEqual({ kind: "play", url: "https://cdn.x/g.mp3" });
    expect(
      resolveGreetingPlan(
        { ...base, greeting_mode: "audio", greeting_audio_url: "http://cdn.x/g.mp3" },
        false,
      ),
    ).toMatchObject({ kind: "say" });
    expect(isPlayableGreetingUrl("https://x/y.webm")).toBe(false);
    expect(isPlayableGreetingUrl("javascript:alert(1)")).toBe(false);
  });
  it("blank text falls back to the default greeting", () => {
    expect(
      resolveGreetingPlan({ ...base, greeting_text_en: "  " }, false),
    ).toMatchObject({ en: DEFAULT_GREETING_EN });
  });
});

describe("audio sniffing", () => {
  it("detects wav, mp3 (ID3 + frame sync) and rejects others", () => {
    const wav = new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt ");
    expect(sniffGreetingAudio(wav)).toBe("wav");
    expect(sniffGreetingAudio(new TextEncoder().encode("ID3\x04\0\0\0\0\0\0\0\0"))).toBe("mp3");
    expect(sniffGreetingAudio(new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("mp3");
    expect(sniffGreetingAudio(new TextEncoder().encode("\x1aE\xdf\xa3webmwebm"))).toBeNull();
    expect(sniffGreetingAudio(new Uint8Array([1, 2]))).toBeNull();
  });
});

describe("transcripts", () => {
  it("weights confidence by sentence length and picks the best language", () => {
    const en = scoreTranscriptSentences([
      { transcript: "Hi this is Maria calling about my loan", confidence: "0.92" },
      { transcript: "", confidence: 0.1 },
    ]);
    const es = scoreTranscriptSentences([
      { transcript: "Hola es Maria", confidence: 0.4 },
    ]);
    expect(en.text).toBe("Hi this is Maria calling about my loan");
    expect(en.confidence).toBeCloseTo(0.92);
    expect(
      pickBestTranscript([
        { lang: "en", ...en },
        { lang: "es", ...es },
      ])?.lang,
    ).toBe("en");
    expect(pickBestTranscript([{ lang: "en", text: " ", confidence: 1 }])).toBeNull();
  });
});

describe("dial outcomes", () => {
  it("maps Twilio DialCallStatus", () => {
    expect(classifyDialOutcome("answered")).toEqual({ status: "answered", offerVoicemail: false });
    expect(classifyDialOutcome("completed").status).toBe("answered");
    expect(classifyDialOutcome("canceled")).toEqual({ status: "missed", offerVoicemail: false });
    for (const s of ["no-answer", "busy", "failed", ""])
      expect(classifyDialOutcome(s).offerVoicemail).toBe(true);
  });
});

describe("misc", () => {
  it("clampInt", () => {
    expect(clampInt("5", 10, 60, 25)).toBe(10);
    expect(clampInt(99, 10, 60, 25)).toBe(60);
    expect(clampInt("x", 10, 60, 25)).toBe(25);
  });
  it("SMS alert stays short and includes link", () => {
    const s = buildVoicemailSmsAlert({
      callerDisplay: "(310) 555-2368",
      lineName: "Main office line",
      durationSec: 42,
      transcript: "x".repeat(1000),
      link: "https://app.example.com/admin/conversations?c=1",
    });
    expect(s.length).toBeLessThanOrEqual(300);
    expect(s).toContain("Listen: https://app.example.com");
    expect(s).toContain("(42s)");
  });
});
