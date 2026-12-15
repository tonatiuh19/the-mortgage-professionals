/**
 * Voice webhooks smoke test — phone lines, voicemail pipeline, outbound guard.
 *
 * Signs requests exactly like Twilio (X-Twilio-Signature with TWILIO_AUTH_TOKEN
 * from .env) and drives a throwaway line "ZZ smoke line" (+1 555-010-0999)
 * against a LOCAL server. It creates and always deletes its own data
 * (line, calls, threads, bell notifications) — no real staff are rung,
 * emailed or texted (the test line has no members when alerts fire).
 *
 * Usage:
 *   ABLY_API_KEY= RESEND_API_KEY= npx vite --port 8080   # email/realtime off
 *   npm run smoke:voice
 */
import { createRequire } from "module";
import fs from "fs";
const ROOT = new URL("..", import.meta.url).pathname;
const require = createRequire(`${ROOT}package.json`);
const twilio = require("twilio");
const jwt = require("jsonwebtoken");
const mysql = require("mysql2/promise");

const env = Object.fromEntries(
  fs.readFileSync(`${ROOT}.env`, "utf8")
    .split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const BASE = process.env.SMOKE_BASE_URL || "http://localhost:8080";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) {
  console.error("Refusing to run against a non-local server:", BASE);
  process.exit(2);
}
const LINE_E164 = "+15550100999";
const db = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, ssl: { rejectUnauthorized: true },
});

await db.query("DELETE FROM phone_lines WHERE tenant_id=2 AND e164=?", [LINE_E164]);
const [ins] = await db.query(
  "INSERT INTO phone_lines (tenant_id,e164,friendly_name,line_mode,is_primary) VALUES (2,?,'ZZ smoke line','shared',0)",
  [LINE_E164],
);
const LINE = ins.insertId;

let pass = 0, fail = 0;
const ok = (cond, name, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};

async function tw(path, params) {
  const url = `${BASE}${path}`;
  const sig = twilio.getExpectedTwilioSignature(env.TWILIO_AUTH_TOKEN, url, params);
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": sig },
    body: new URLSearchParams(params).toString(),
  });
  return { status: r.status, text: await r.text() };
}
const [[b]] = await db.query("SELECT id FROM brokers WHERE id = 6");
const adminToken = jwt.sign({ brokerId: 6, userType: "broker", jti: `e2e-${Date.now()}` }, env.JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });
async function api(method, path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const sid = (p) => p + [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
const CALLER = "+13105552368";

try {
await db.query("UPDATE phone_lines SET ring_timeout_sec=20, business_hours_enabled=0, greeting_mode='tts', greeting_text_en='Test greeting', greeting_text_es='Saludo de prueba', after_hours_text_en='Closed test', holidays_json=NULL WHERE id=?", [LINE]);
console.log("1. signature");
ok((await tw("/api/voice/incoming", { To: LINE_E164 })).status === 200, "valid signature accepted");
{
  const r = await fetch(`${BASE}/api/voice/incoming`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": "bogus" }, body: "To=x" });
  ok(r.status === 403, "forged signature rejected", r.status);
}
await db.query("DELETE FROM communications WHERE tenant_id=2 AND phone_line_id=?", [LINE]);

console.log("2. nobody available → straight to voicemail, call logged before response");
await db.query("DELETE FROM phone_line_members WHERE line_id=?", [LINE]);
let callSid = sid("CA");
let r = await tw("/api/voice/incoming", { To: LINE_E164, From: CALLER, CallSid: callSid });
ok(r.text.includes("<Record") && r.text.includes("voicemail-complete") && !r.text.includes("<Dial"), "voicemail TwiML", r.text);
ok(r.text.includes("Test greeting") && r.text.includes("Saludo de prueba") && r.text.includes("es-US"), "EN + ES greeting");
ok(r.text.includes(`line=${LINE}`), "callback carries line id");
let [[row]] = await db.query("SELECT call_status, phone_line_id FROM communications WHERE external_id=?", [callSid]);
ok(row?.call_status === "ringing" && row?.phone_line_id === LINE, "call row inserted synchronously", JSON.stringify(row));
r = await tw("/api/voice/incoming", { To: LINE_E164, From: CALLER, CallSid: callSid });
let [[cnt]] = await db.query("SELECT COUNT(*) c FROM communications WHERE external_id=?", [callSid]);
ok(Number(cnt.c) === 1, "Twilio retry does not duplicate call row");

console.log("3. member available → simultaneous ring with screened cell");
await db.query("INSERT INTO phone_line_members (tenant_id,line_id,broker_id,ring_browser,ring_cell,cell_phone,notify_email,notify_sms) VALUES (2,?,6,1,1,'+13235550111',0,0)", [LINE]);
const [[prevAvail]] = await db.query("SELECT voice_available FROM brokers WHERE id=6");
await db.query("UPDATE brokers SET voice_available=1 WHERE id=6");
callSid = sid("CA");
r = await tw("/api/voice/incoming", { To: LINE_E164, From: CALLER, CallSid: callSid });
ok(r.text.includes("<Client>broker_6</Client>"), "browser leg", r.text);
ok(r.text.includes("+13235550111") && r.text.includes("call-screen"), "screened cell leg");
ok(r.text.includes('timeout="20"') && r.text.includes(`dial-status?line=${LINE}`), "line timeout + action");
ok(!r.text.includes("record="), "live call NOT recorded");
// caller == member cell → cell leg skipped (no ringing the caller back)
r = await tw("/api/voice/incoming", { To: LINE_E164, From: "+13235550111", CallSid: sid("CA") });
ok(!r.text.includes("<Number"), "never rings the caller's own phone");

console.log("4. call screen prompt");
r = await tw(`/api/voice/call-screen?line=${LINE}&from=${encodeURIComponent(CALLER)}`, { CallSid: sid("CA") });
ok(r.text.includes("Press 1 to accept") && r.text.includes("3 1 0 5 5 5 2 3 6 8"), "announces caller digits", r.text);

console.log("5. dial outcomes");
r = await tw(`/api/voice/dial-status?line=${LINE}`, { CallSid: callSid, DialCallStatus: "no-answer", From: CALLER, To: LINE_E164 });
ok(r.text.includes("<Record") && r.text.includes(`line=${LINE}`), "no-answer → voicemail", r.text);
[[row]] = await db.query("SELECT call_status FROM communications WHERE external_id=?", [callSid]);
ok(row.call_status === "voicemail", "status voicemail");
const c2 = sid("CA");
await tw("/api/voice/incoming", { To: LINE_E164, From: CALLER, CallSid: c2 });
r = await tw(`/api/voice/dial-status?line=${LINE}`, { CallSid: c2, DialCallStatus: "canceled", From: CALLER });
ok(r.text.includes("<Hangup") && !r.text.includes("<Record"), "caller hung up while ringing → no voicemail");
[[row]] = await db.query("SELECT call_status FROM communications WHERE external_id=?", [c2]);
ok(row.call_status === "missed", "status missed");
const c3 = sid("CA");
await tw("/api/voice/incoming", { To: LINE_E164, From: CALLER, CallSid: c3 });
r = await tw(`/api/voice/dial-status?line=${LINE}`, { CallSid: c3, DialCallStatus: "answered" });
[[row]] = await db.query("SELECT call_status FROM communications WHERE external_id=?", [c3]);
ok(r.text === "<Response></Response>" && row.call_status === "answered", "answered");
await tw("/api/voice/call-status", { CallSid: c3, CallStatus: "completed" });
[[row]] = await db.query("SELECT call_status FROM communications WHERE external_id=?", [c3]);
ok(row.call_status === "completed", "call-status: answered → completed");

console.log("6. voicemail recording: ingest, idempotency, short hang-up, foreign URL");
await db.query("DELETE FROM phone_line_members WHERE line_id=?", [LINE]); // no real recipients
await db.query("UPDATE brokers SET voice_available=? WHERE id=6", [prevAvail.voice_available]);
const recSid = sid("RE");
const recUrl = `https://api.twilio.com/2010-04-01/Accounts/AC00/Recordings/${recSid}`;
const qs = `line=${LINE}&from=${encodeURIComponent(CALLER)}&to=${encodeURIComponent(LINE_E164)}&call=${callSid}&ah=0`;
const params = { RecordingStatus: "completed", RecordingUrl: recUrl, RecordingSid: recSid, RecordingDuration: "14", CallSid: callSid };
r = await tw(`/api/voice/voicemail-recording?${qs}`, params);
ok(r.status === 204, "recording accepted", r.status);
let [vms] = await db.query("SELECT id, call_status, transcript_status, recording_sid, phone_line_id, voicemail_notified_at FROM communications WHERE recording_sid=?", [recSid]);
ok(vms.length === 1 && vms[0].phone_line_id === LINE, "voicemail row stored", JSON.stringify(vms));
ok(["failed", "unavailable", "pending"].includes(vms[0]?.transcript_status), `transcript_status=${vms[0]?.transcript_status} (placeholder Twilio creds)`);
await tw(`/api/voice/voicemail-recording?${qs}`, params);
await tw(`/api/voice/voicemail-recording?${qs}`, params);
[vms] = await db.query("SELECT id FROM communications WHERE recording_sid=?", [recSid]);
ok(vms.length === 1, "retries don't duplicate");
const shortSid = sid("RE");
await tw(`/api/voice/voicemail-recording?${qs}`, { ...params, RecordingSid: shortSid, RecordingUrl: recUrl.replace(recSid, shortSid), RecordingDuration: "1" });
[vms] = await db.query("SELECT id FROM communications WHERE recording_sid=?", [shortSid]);
ok(vms.length === 0, "<2s recording ignored");
const evil = sid("RE");
await tw(`/api/voice/voicemail-recording?${qs}`, { ...params, RecordingSid: evil, RecordingUrl: "https://evil.example.com/steal" });
[vms] = await db.query("SELECT id FROM communications WHERE recording_sid=?", [evil]);
ok(vms.length === 0, "non-Twilio recording URL rejected (auth token can't leak)");

console.log("7. legacy transcription callback");
r = await tw("/api/voice/voicemail-transcription", { RecordingSid: recSid, TranscriptionStatus: "completed", TranscriptionText: "Hi it's Maria, call me back." });
[[row]] = await db.query("SELECT voicemail_transcription, transcript_status, voicemail_notified_at FROM communications WHERE recording_sid=?", [recSid]);
ok(row.voicemail_transcription === "Hi it's Maria, call me back." && row.transcript_status === "completed", "transcript stored");
ok(row.voicemail_notified_at !== null, "alert claimed exactly once");
r = await tw("/api/voice/voicemail-transcription", { RecordingSid: sid("RE"), TranscriptionStatus: "completed", TranscriptionText: "x" });
ok(r.status === 500, "transcript before recording → 500 so Twilio retries");

console.log("8. after-hours");
await db.query("UPDATE phone_lines SET business_hours_enabled=1, business_hours_json='{\"mon\":[],\"tue\":[],\"wed\":[],\"thu\":[],\"fri\":[],\"sat\":[],\"sun\":[]}' WHERE id=?", [LINE]);
const c4 = sid("CA");
r = await tw("/api/voice/incoming", { To: LINE_E164, From: CALLER, CallSid: c4 });
ok(r.text.includes("Closed test") && r.text.includes("ah=1") && !r.text.includes("<Dial"), "after-hours greeting, no ringing", r.text);
[[row]] = await db.query("SELECT call_status FROM communications WHERE external_id=?", [c4]);
ok(row.call_status === "after_hours", "after_hours status");
await tw("/api/voice/call-status", { CallSid: c4, CallStatus: "completed" });
[[row]] = await db.query("SELECT call_status FROM communications WHERE external_id=?", [c4]);
ok(row.call_status === "missed", "hung up without message → missed");
await db.query("UPDATE phone_lines SET business_hours_enabled=0 WHERE id=?", [LINE]);

console.log("9. outbound TwiML");
r = await tw("/api/voice/twiml", { From: "client:broker_6", Caller: "client:broker_6", To: "(310) 555-2368" });
ok(r.text.includes("+13105552368") && r.text.includes('callerId="+15625488560"') && !r.text.includes("record="), "domestic call, main line caller ID, no recording", r.text);
r = await tw("/api/voice/twiml", { From: "client:broker_6", To: "911" });
ok(r.text.includes("Emergency") && !r.text.includes("<Dial"), "911 blocked with guidance");
r = await tw("/api/voice/twiml", { From: "client:broker_6", To: "+18765551234" });
ok(r.text.includes("aren't allowed") && !r.text.includes("<Dial"), "Caribbean toll-fraud blocked");
r = await tw("/api/voice/twiml", { From: "client:broker_999999", To: "+13105552368" });
ok(!r.text.includes("<Dial"), "unknown/inactive broker can't dial");

console.log("10. fallback");
r = await tw("/api/voice/fallback", { From: CALLER, To: LINE_E164, CallSid: sid("CA"), ErrorCode: "11200" });
ok(r.text.includes("<Record") && r.text.includes("voicemail-recording"), "fallback takes a message");

console.log("11. admin API");
r = await api("GET", "/api/voice/phone-lines");
ok(r.status === 200 && r.json.lines.some((l) => l.id === LINE) && r.json.setup, "list lines", JSON.stringify(r.json)?.slice(0, 200));
const main = r.json.lines.find((l) => l.is_primary);
ok(main && main.members.length >= 1, "main line has members");
r = await api("PUT", `/api/voice/phone-lines/${LINE}`, { ring_timeout_sec: 999, timezone: "Mars/Base" });
ok(r.status === 400, "invalid timezone rejected");
r = await api("PUT", `/api/voice/phone-lines/${LINE}`, { ring_timeout_sec: 999, greeting_text_en: "  Hello   there  ", holidays: [{ date: "2026-12-25", label: "Xmas" }, { date: "bad" }] });
ok(r.status === 200 && r.json.line.ring_timeout_sec === 60 && r.json.line.greeting_text_en === "Hello there" && r.json.line.holidays.length === 1, "clamped + sanitized", JSON.stringify(r.json));
r = await api("PUT", `/api/voice/phone-lines/${LINE}`, { greeting_mode: "audio" });
ok(r.status === 400, "can't switch to audio without a file");
r = await api("PUT", `/api/voice/phone-lines/${LINE}/members`, { members: [{ broker_id: 6, ring_cell: true, cell_phone: "+15625488560" }] });
ok(r.status === 400, "cell can't be our own line (loop)");
r = await api("PUT", `/api/voice/phone-lines/${LINE}/members`, { members: [{ broker_id: 6, ring_cell: true, cell_phone: "123" }] });
ok(r.status === 400, "invalid cell rejected");
r = await api("PUT", `/api/voice/phone-lines/${LINE}/members`, { members: [{ broker_id: 6, ring_browser: true }, { broker_id: 6 }] });
ok(r.status === 200 && r.json.count === 1, "dedupes members");
await db.query("DELETE FROM phone_line_members WHERE line_id=?", [LINE]);
const [[vmRow]] = await db.query("SELECT id FROM communications WHERE recording_sid=?", [recSid]);
r = await api("POST", `/api/voice/voicemails/${vmRow.id}/heard`);
[[row]] = await db.query("SELECT voicemail_heard_by FROM communications WHERE id=?", [vmRow.id]);
ok(r.status === 200 && row.voicemail_heard_by === 6, "mark heard");
const fd = new FormData();
fd.append("file", new Blob([new TextEncoder().encode("\x1aE\xdf\xa3notaudio-webm")], { type: "audio/mpeg" }), "x.mp3");
const up = await fetch(`${BASE}/api/voice/phone-lines/${LINE}/greeting`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` }, body: fd });
ok(up.status === 400, "spoofed audio file rejected", up.status);

console.log("12. sweep");
r = await fetch(`${BASE}/api/cron/voice-sweep`, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }).then(async (x) => ({ status: x.status, json: await x.json() }));
ok(r.status === 200 && typeof r.json.idle === "boolean", `sweep responded ${r.status} ${JSON.stringify(r.json)}`);
r = await fetch(`${BASE}/api/cron/voice-sweep?force=1`, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }).then(async (x) => ({ status: x.status, json: await x.json() }));
ok(r.status === 200 && r.json.idle === false, `forced sweep ran all steps ${JSON.stringify(r.json)}`);
r = await fetch(`${BASE}/api/cron/voice-sweep`).then((x) => ({ status: x.status }));
ok(r.status === 401, "sweep rejects missing cron secret", r.status);

} finally {
  // ── cleanup: everything this run created ──
  const convs = ["conv_phone_13105552368", "conv_phone_13235550111"];
  await db.query(
    `DELETE FROM notifications WHERE tenant_id=2 AND created_at > NOW() - INTERVAL 1 HOUR
       AND (title LIKE 'New voicemail from (310) 555-2368%' OR title LIKE 'Missed call from (310) 555-2368%'
            OR title LIKE 'Missed call from (323) 555-0111%')`,
  );
  await db.query("DELETE FROM conversation_threads WHERE tenant_id=2 AND conversation_id IN (?)", [convs]);
  // Threads created by this run for the test line (incl. "unknown caller" threads with no From).
  await db.query("DELETE FROM conversation_threads WHERE tenant_id=2 AND inbox_number=?", [LINE_E164]);
  await db.query("DELETE FROM communications WHERE tenant_id=2 AND (phone_line_id=? OR conversation_id IN (?))", [LINE, convs]);
  await db.query("DELETE FROM voice_webhook_receipts WHERE created_at > NOW() - INTERVAL 1 HOUR");
  await db.query("DELETE FROM phone_line_members WHERE line_id=?", [LINE]);
  await db.query("DELETE FROM phone_lines WHERE id=?", [LINE]);
  console.log(`\n${pass} passed, ${fail} failed (test data cleaned up)`);
  await db.end();
}
process.exit(fail ? 1 : 0);
