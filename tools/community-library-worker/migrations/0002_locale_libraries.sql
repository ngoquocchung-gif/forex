DROP INDEX IF EXISTS master_lessons_hash;
CREATE UNIQUE INDEX IF NOT EXISTS master_lessons_locale_hash ON master_lessons(source_support_lang, content_type, content_hash);
CREATE INDEX IF NOT EXISTS master_lessons_locale_browse ON master_lessons(source_support_lang, status, content_type, cefr, published_at);

UPDATE library_reservations SET state = 'expired', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE state IN ('reserved', 'uploading', 'uploaded');

UPDATE localized_lessons SET status = 'removed', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE status <> 'removed';

UPDATE localized_audio SET status = 'removed'
WHERE status = 'published'
  AND support_lang <> (SELECT m.source_support_lang FROM master_lessons m WHERE m.master_lesson_id = localized_audio.master_lesson_id);

DELETE FROM master_search
WHERE support_lang <> (SELECT m.source_support_lang FROM master_lessons m WHERE m.master_lesson_id = master_search.master_lesson_id);

UPDATE master_lessons SET
  quota_keys = json_array('total', 'locale:' || source_support_lang),
  count_key = 'count:' || source_support_lang || ':' || content_type || ':' || cefr,
  localizable_count = 0;

UPDATE master_assets SET quota_keys = json_array('total', 'locale:' || (SELECT m.source_support_lang FROM master_lessons m WHERE m.master_lesson_id = master_assets.master_lesson_id));

UPDATE localized_audio SET quota_keys = json_array('total', 'locale:' || support_lang);

UPDATE localized_vocab SET quota_keys = json_array('total', 'locale:' || support_lang);

DELETE FROM library_quota_usage;

INSERT INTO library_quota_usage (quota_key, used_bytes, reserved_bytes, limit_bytes, used_count, reserved_count, limit_count, updated_at)
SELECT 'total', COALESCE(SUM(b), 0), 0, 0, 0, 0, 0, 0 FROM (
  SELECT size_bytes AS b FROM master_lessons WHERE status <> 'removed'
  UNION ALL SELECT size_bytes FROM master_assets WHERE status = 'published'
  UNION ALL SELECT size_bytes + timeline_bytes FROM localized_audio WHERE status = 'published'
  UNION ALL SELECT size_bytes FROM localized_vocab WHERE status = 'published'
);

INSERT INTO library_quota_usage (quota_key, used_bytes, reserved_bytes, limit_bytes, used_count, reserved_count, limit_count, updated_at)
SELECT 'locale:' || loc, SUM(b), 0, 0, 0, 0, 0, 0 FROM (
  SELECT source_support_lang AS loc, size_bytes AS b FROM master_lessons WHERE status <> 'removed'
  UNION ALL SELECT m.source_support_lang, a.size_bytes FROM master_assets a JOIN master_lessons m ON m.master_lesson_id = a.master_lesson_id WHERE a.status = 'published'
  UNION ALL SELECT support_lang, size_bytes + timeline_bytes FROM localized_audio WHERE status = 'published'
  UNION ALL SELECT support_lang, size_bytes FROM localized_vocab WHERE status = 'published'
) GROUP BY loc;

INSERT INTO library_quota_usage (quota_key, used_bytes, reserved_bytes, limit_bytes, used_count, reserved_count, limit_count, updated_at)
SELECT count_key, 0, 0, 0, COUNT(*), 0, 0, 0 FROM master_lessons WHERE status <> 'removed' GROUP BY count_key;

INSERT INTO library_quota_usage (quota_key, used_bytes, reserved_bytes, limit_bytes, used_count, reserved_count, limit_count, updated_at)
SELECT count_key, 0, 0, 0, COUNT(*), 0, 0, 0 FROM localized_vocab WHERE status = 'published' AND count_key <> '' GROUP BY count_key;

DELETE FROM library_settings WHERE key IN ('GROUP_MASTER_BYTES', 'GROUP_IMAGE_BYTES', 'GROUP_L10N_BYTES', 'GROUP_AUDIO_BYTES', 'GROUP_RESERVE_BYTES', 'L10N_LOCALE_SOFT_CAP_BYTES', 'L10N_SHARED_POOL_BYTES', 'AUDIO_LOCALE_SOFT_CAP_BYTES', 'AUDIO_SHARED_POOL_BYTES', 'LOCALE_CAPS');
