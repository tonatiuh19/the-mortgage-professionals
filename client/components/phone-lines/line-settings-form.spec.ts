import { describe, it, expect } from "vitest";
import type { PhoneLine } from "@shared/api";
import {
  DEFAULT_BUSINESS_HOURS,
  DEFAULT_GREETING_EN,
} from "@shared/phone-lines";
import {
  diffLineSettings,
  lineSettingsSchema,
  lineToFormValues,
  weekdayPreset,
} from "./line-settings-form";

const line: PhoneLine = {
  id: 1,
  e164: "+15625488560",
  twilio_sid: null,
  friendly_name: "Main line",
  line_mode: "shared",
  owner_broker_id: null,
  is_primary: true,
  is_active: true,
  ring_timeout_sec: 25,
  screen_cell_calls: true,
  voicemail_enabled: true,
  voicemail_max_seconds: 180,
  greeting_mode: "tts",
  greeting_text_en: null,
  greeting_text_es: null,
  greeting_audio_url: null,
  after_hours_greeting_mode: "tts",
  after_hours_text_en: null,
  after_hours_text_es: null,
  after_hours_audio_url: null,
  business_hours_enabled: true,
  timezone: "America/Los_Angeles",
  business_hours: DEFAULT_BUSINESS_HOURS,
  holidays: [{ date: "2026-12-25", label: "Christmas" }],
  webhooks_configured_at: null,
  hours_state: { open: true },
};

describe("line settings form model", () => {
  it("prefills the default greeting and produces no diff for untouched values", () => {
    const values = lineToFormValues(line);
    expect(values.greeting_text_en).toBe(DEFAULT_GREETING_EN);
    expect(diffLineSettings(values, line)).toEqual({});
  });

  it("returns only changed fields, trimming text and nulling blanks", () => {
    const values = {
      ...lineToFormValues(line),
      ring_timeout_sec: 30,
      greeting_text_es: "  Hola  ",
      holidays: [],
    };
    expect(diffLineSettings(values, line)).toEqual({
      ring_timeout_sec: 30,
      greeting_text_es: "Hola",
      holidays: [],
    });
  });

  it("detects business-hours edits but ignores window order", () => {
    const base = lineToFormValues(line);
    const reordered = {
      ...base,
      business_hours: {
        ...base.business_hours,
        mon: [
          { open: "13:00", close: "18:00" },
          { open: "09:00", close: "12:00" },
        ],
      },
    };
    expect(Object.keys(diffLineSettings(reordered, line))).toEqual([
      "business_hours",
    ]);
    const same = { ...base, business_hours: weekdayPreset("09:00", "18:00") };
    expect(diffLineSettings(same, line)).toEqual({});
  });

  it("validates windows, overlaps, holidays and text length", async () => {
    const base = lineToFormValues(line);
    const bad = {
      ...base,
      greeting_text_en: "",
      business_hours: {
        ...base.business_hours,
        mon: [{ open: "10:00", close: "09:00" }],
        tue: [
          { open: "09:00", close: "12:00" },
          { open: "11:00", close: "14:00" },
        ],
      },
      holidays: [{ date: "", label: "" }],
    };
    const err = await lineSettingsSchema
      .validate(bad, { abortEarly: false })
      .catch((e) => e);
    const paths = err.inner.map((e: any) => e.path);
    expect(paths).toContain("greeting_text_en");
    expect(paths).toContain("business_hours.mon[0]");
    expect(paths).toContain("business_hours.tue");
    expect(paths).toContain("holidays[0].date");
    await expect(lineSettingsSchema.validate(base)).resolves.toBeTruthy();
  });
});
