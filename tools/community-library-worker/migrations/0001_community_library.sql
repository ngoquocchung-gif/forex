CREATE TABLE IF NOT EXISTS master_lessons (
  master_lesson_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  category TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  cefr TEXT NOT NULL,
  learning_lang TEXT NOT NULL DEFAULT 'es',
  source_support_lang TEXT NOT NULL,
  content_version INTEGER NOT NULL DEFAULT 1,
  content_hash TEXT NOT NULL,
  sim_hex TEXT NOT NULL DEFAULT '',
  quality_score REAL NOT NULL DEFAULT 0,
  object_key TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  localizable_count INTEGER NOT NULL DEFAULT 0,
  asset_manifest_version INTEGER NOT NULL DEFAULT 0,
  image_count INTEGER NOT NULL DEFAULT 0,
  downloads INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  count_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published',
  contributor_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  published_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS master_lessons_hash ON master_lessons(content_type, content_hash);
CREATE INDEX IF NOT EXISTS master_lessons_browse ON master_lessons(status, content_type, cefr, published_at);

CREATE TABLE IF NOT EXISTS master_assets (
  asset_id TEXT PRIMARY KEY,
  master_lesson_id TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'image',
  asset_slot TEXT NOT NULL,
  object_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'published',
  contributor_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS master_assets_slot ON master_assets(master_lesson_id, asset_slot) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS localized_lessons (
  localization_id TEXT PRIMARY KEY,
  master_lesson_id TEXT NOT NULL,
  support_lang TEXT NOT NULL,
  learning_lang TEXT NOT NULL DEFAULT 'es',
  localized_content_key TEXT NOT NULL,
  source_content_version INTEGER NOT NULL,
  translation_version INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  quality_status TEXT NOT NULL DEFAULT 'passed',
  quality_score REAL NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'published',
  contributor_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (master_lesson_id, support_lang, learning_lang, source_content_version, translation_version)
);

CREATE TABLE IF NOT EXISTS localized_audio (
  audio_id TEXT PRIMARY KEY,
  master_lesson_id TEXT NOT NULL,
  support_lang TEXT NOT NULL,
  learning_lang TEXT NOT NULL DEFAULT 'es',
  localization_id TEXT NOT NULL,
  audio_script_hash TEXT NOT NULL,
  voice_profile TEXT NOT NULL DEFAULT '{}',
  tts_model_version TEXT NOT NULL DEFAULT '',
  cache_key TEXT NOT NULL,
  object_key TEXT NOT NULL,
  timeline_key TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  timeline_bytes INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL,
  audio_version INTEGER NOT NULL DEFAULT 1,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'published',
  contributor_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS localized_audio_cache ON localized_audio(cache_key) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS localized_audio_master ON localized_audio(master_lesson_id, support_lang);

CREATE TABLE IF NOT EXISTS localized_vocab (
  vocab_id TEXT PRIMARY KEY,
  word_id TEXT NOT NULL,
  support_lang TEXT NOT NULL,
  learning_lang TEXT NOT NULL DEFAULT 'es',
  version INTEGER NOT NULL DEFAULT 1,
  object_key TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  count_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published',
  contributor_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (word_id, support_lang, learning_lang, version)
);

CREATE TABLE IF NOT EXISTS library_quota_usage (
  quota_key TEXT PRIMARY KEY,
  used_bytes INTEGER NOT NULL DEFAULT 0,
  reserved_bytes INTEGER NOT NULL DEFAULT 0,
  limit_bytes INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0,
  reserved_count INTEGER NOT NULL DEFAULT 0,
  limit_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER IF NOT EXISTS library_quota_guard BEFORE UPDATE ON library_quota_usage
WHEN (NEW.reserved_bytes > OLD.reserved_bytes AND NEW.used_bytes + NEW.reserved_bytes > NEW.limit_bytes)
  OR (NEW.reserved_count > OLD.reserved_count AND NEW.used_count + NEW.reserved_count > NEW.limit_count)
BEGIN
  SELECT RAISE(ABORT, 'library_quota_exceeded');
END;

CREATE TABLE IF NOT EXISTS library_reservations (
  reservation_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  master_lesson_id TEXT NOT NULL DEFAULT '',
  support_lang TEXT NOT NULL DEFAULT '',
  slot_key TEXT,
  state TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  extra_bytes INTEGER NOT NULL DEFAULT 0,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  count_key TEXT NOT NULL DEFAULT '',
  object_key TEXT NOT NULL DEFAULT '',
  extra_key TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT '',
  sha256 TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}',
  install_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS library_reservations_slot ON library_reservations(slot_key) WHERE slot_key IS NOT NULL AND state IN ('reserved', 'uploading', 'uploaded');
CREATE INDEX IF NOT EXISTS library_reservations_state ON library_reservations(state, expires_at);

CREATE TABLE IF NOT EXISTS library_idempotency (
  idem_key TEXT PRIMARY KEY,
  op TEXT NOT NULL,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS library_contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  master_lesson_id TEXT NOT NULL,
  support_lang TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL,
  contributor_hash TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS library_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  master_lesson_id TEXT NOT NULL DEFAULT '',
  support_lang TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  reporter_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  UNIQUE (target_type, target_id, reporter_hash)
);

CREATE TABLE IF NOT EXISTS library_moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT 'admin',
  bytes_freed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS library_seq (
  name TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO library_seq (name, n) VALUES ('master', 0);

CREATE TABLE IF NOT EXISTS library_rate (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS library_daily (
  day TEXT PRIMARY KEY,
  writes INTEGER NOT NULL DEFAULT 0,
  publishes INTEGER NOT NULL DEFAULT 0,
  uploads INTEGER NOT NULL DEFAULT 0,
  upload_bytes INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS library_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS library_downloads (
  master_lesson_id TEXT NOT NULL,
  install_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (master_lesson_id, install_hash)
);

CREATE VIRTUAL TABLE IF NOT EXISTS master_search USING fts5(master_lesson_id UNINDEXED, support_lang UNINDEXED, body, tokenize = 'unicode61 remove_diacritics 2');
