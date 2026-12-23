ALTER TABLE master_lessons ADD COLUMN target_locale TEXT NOT NULL DEFAULT 'es-MX';
ALTER TABLE master_lessons ADD COLUMN slot_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE localized_audio ADD COLUMN target_locale TEXT NOT NULL DEFAULT 'es-MX';

DROP INDEX IF EXISTS master_lessons_locale_hash;
DROP INDEX IF EXISTS master_lessons_locale_browse;
CREATE UNIQUE INDEX IF NOT EXISTS master_lessons_content ON master_lessons(content_type, target_locale, content_hash);
CREATE INDEX IF NOT EXISTS master_lessons_region ON master_lessons(status, target_locale, content_type, cefr, published_at);
CREATE INDEX IF NOT EXISTS localized_lessons_support ON localized_lessons(support_lang, status, master_lesson_id);

UPDATE master_lessons SET status = 'removed' WHERE slot_hash = '';
UPDATE localized_lessons SET status = 'removed';
UPDATE localized_audio SET status = 'removed';
UPDATE localized_vocab SET status = 'removed';
UPDATE word_audio SET status = 'removed' WHERE audio_key NOT GLOB 'd[0-9][0-9]-es-*';
UPDATE library_reservations SET state = 'expired' WHERE state IN ('reserved', 'uploading', 'uploaded');
DELETE FROM master_search;
DELETE FROM library_settings WHERE key IN ('LOCALE_CAPS', 'CEFR_QUOTAS_JSON', 'audit_cursor', 'audit_sum');
DELETE FROM library_quota_usage;
INSERT INTO library_quota_usage (quota_key, used_bytes, updated_at)
SELECT 'total', COALESCE(SUM(size_bytes), 0), 0 FROM word_audio WHERE status = 'published';
INSERT INTO library_quota_usage (quota_key, used_bytes, updated_at)
SELECT 'shared:word_audio', COALESCE(SUM(size_bytes), 0), 0 FROM word_audio WHERE status = 'published';
