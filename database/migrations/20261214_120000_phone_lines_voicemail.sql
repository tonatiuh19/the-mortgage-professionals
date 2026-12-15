-- ============================================================================
-- Phone lines + robust voicemail pipeline (TiDB Cloud Serverless / MySQL 8.0)
--
--  • phone_lines            — one row per Twilio number the CRM answers
--                             (shared "main" line or a personal line), with
--                             ring timeout, greetings (TTS EN/ES or audio),
--                             after-hours greeting, business hours + holidays.
--  • phone_line_members     — who rings on a line (browser and/or screened cell)
--                             and who gets voicemail alerts (email / SMS).
--  • voice_webhook_receipts — idempotency keys for Twilio webhook retries.
--  • communications         — call lifecycle + voicemail transcript/heard state.
--
-- Idempotent: safe to re-run.
-- ============================================================================

CREATE TABLE IF NOT EXISTS `phone_lines` (
  `id` int NOT NULL AUTO_INCREMENT,
  `tenant_id` int NOT NULL,
  `e164` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Twilio number in E.164 (+15625488560)',
  `twilio_sid` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'Twilio IncomingPhoneNumber SID (PN...)',
  `friendly_name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Main line',
  `line_mode` enum('shared','personal') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'shared',
  `owner_broker_id` int DEFAULT NULL COMMENT 'personal lines only',
  `is_primary` tinyint(1) NOT NULL DEFAULT '0' COMMENT '1 = company main line (default outbound caller ID, fallback for unknown numbers)',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `ring_timeout_sec` int NOT NULL DEFAULT '25' COMMENT 'Seconds to ring members before voicemail (10-60)',
  `screen_cell_calls` tinyint(1) NOT NULL DEFAULT '1' COMMENT '1 = cell legs must press 1 so carrier voicemail cannot answer',
  `voicemail_enabled` tinyint(1) NOT NULL DEFAULT '1',
  `voicemail_max_seconds` int NOT NULL DEFAULT '180' COMMENT 'Max voicemail length (30-600)',
  `greeting_mode` enum('tts','audio') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'tts',
  `greeting_text_en` text COLLATE utf8mb4_unicode_ci,
  `greeting_text_es` text COLLATE utf8mb4_unicode_ci,
  `greeting_audio_url` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `after_hours_greeting_mode` enum('tts','audio') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'tts',
  `after_hours_text_en` text COLLATE utf8mb4_unicode_ci,
  `after_hours_text_es` text COLLATE utf8mb4_unicode_ci,
  `after_hours_audio_url` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business_hours_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `timezone` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'America/Los_Angeles',
  `business_hours_json` json DEFAULT NULL COMMENT '{"mon":[{"open":"09:00","close":"18:00"}],...}',
  `holidays_json` json DEFAULT NULL COMMENT '[{"date":"2026-12-25","label":"Christmas"}]',
  `webhooks_configured_at` datetime DEFAULT NULL COMMENT 'Last time voice/sms/fallback/status URLs were pushed to Twilio',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `removed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_phone_lines_tenant_e164` (`tenant_id`, `e164`),
  KEY `idx_phone_lines_tenant_active` (`tenant_id`, `is_active`),
  KEY `idx_phone_lines_owner` (`owner_broker_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `phone_line_members` (
  `id` int NOT NULL AUTO_INCREMENT,
  `tenant_id` int NOT NULL,
  `line_id` int NOT NULL,
  `broker_id` int NOT NULL,
  `ring_browser` tinyint(1) NOT NULL DEFAULT '1' COMMENT 'Ring the CRM softphone when the member is Available',
  `ring_cell` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'Also ring the member cell (screened)',
  `cell_phone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'E.164; NULL = brokers.call_forwarding_phone',
  `notify_email` tinyint(1) NOT NULL DEFAULT '1' COMMENT 'Email on new voicemail (still honors broker notification prefs)',
  `notify_sms` tinyint(1) NOT NULL DEFAULT '0' COMMENT 'SMS the member cell on new voicemail',
  `sort_order` int NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_phone_line_members` (`line_id`, `broker_id`),
  KEY `idx_phone_line_members_broker` (`tenant_id`, `broker_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `voice_webhook_receipts` (
  `event_key` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'e.g. vm_rec:RE..., vm_notify:123',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`event_key`),
  KEY `idx_voice_webhook_receipts_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── communications: call lifecycle + voicemail state ────────────────────────
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `phone_line_id` int DEFAULT NULL COMMENT 'phone_lines.id the call arrived on / left from';
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `call_status` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'ringing|answered|completed|missed|voicemail|after_hours|blocked|failed';
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `answered_by_broker_id` int DEFAULT NULL;
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `recording_sid` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `transcript_status` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT 'pending|completed|failed|unavailable';
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `transcript_language` varchar(8) COLLATE utf8mb4_unicode_ci DEFAULT NULL;
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `transcript_meta` json DEFAULT NULL COMMENT 'Voice Intelligence transcript SIDs per language';
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `voicemail_notified_at` datetime DEFAULT NULL COMMENT 'Email/SMS alert claimed (exactly-once)';
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `voicemail_heard_at` datetime DEFAULT NULL;
ALTER TABLE `communications` ADD COLUMN IF NOT EXISTS `voicemail_heard_by` int DEFAULT NULL;

CREATE INDEX IF NOT EXISTS `idx_comm_tenant_external` ON `communications` (`tenant_id`, `external_id`);
CREATE INDEX IF NOT EXISTS `idx_comm_recording_sid` ON `communications` (`recording_sid`);
CREATE INDEX IF NOT EXISTS `idx_comm_transcript_pending` ON `communications` (`tenant_id`, `transcript_status`, `created_at`);

-- ── Seed: the main office line with every active admin as a member ───────────
INSERT IGNORE INTO `phone_lines`
  (`tenant_id`, `e164`, `friendly_name`, `line_mode`, `is_primary`, `ring_timeout_sec`,
   `greeting_text_en`, `greeting_text_es`, `after_hours_text_en`, `after_hours_text_es`,
   `business_hours_enabled`, `timezone`, `business_hours_json`, `holidays_json`)
VALUES
  (2, '+15625488560', 'Main office line', 'shared', 1, 25,
   'Thank you for calling The Mortgage Professionals. We are helping other clients right now. Please leave your name, phone number, and a brief message after the tone, and we will call you back as soon as possible.',
   'Gracias por llamar a The Mortgage Professionals. Por favor deje su nombre, número de teléfono y un breve mensaje después del tono, y le devolveremos la llamada lo antes posible.',
   'Thank you for calling The Mortgage Professionals. Our office is currently closed. Please leave your name, phone number, and a brief message after the tone, and we will return your call on the next business day.',
   'Gracias por llamar a The Mortgage Professionals. Nuestra oficina está cerrada. Por favor deje su nombre, número de teléfono y un breve mensaje después del tono, y le devolveremos la llamada el próximo día hábil.',
   1, 'America/Los_Angeles',
   '{"mon":[{"open":"09:00","close":"18:00"}],"tue":[{"open":"09:00","close":"18:00"}],"wed":[{"open":"09:00","close":"18:00"}],"thu":[{"open":"09:00","close":"18:00"}],"fri":[{"open":"09:00","close":"18:00"}],"sat":[],"sun":[]}',
   '[]');

INSERT IGNORE INTO `phone_line_members` (`tenant_id`, `line_id`, `broker_id`, `ring_browser`, `ring_cell`, `notify_email`, `notify_sms`, `sort_order`)
SELECT b.tenant_id, pl.id, b.id, 1, 0, 1, 0, 0
FROM `brokers` b
JOIN `phone_lines` pl ON pl.tenant_id = b.tenant_id AND pl.e164 = '+15625488560'
WHERE b.tenant_id = 2 AND b.status = 'active' AND b.role = 'admin';
