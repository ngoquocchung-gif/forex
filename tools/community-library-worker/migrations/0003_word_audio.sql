CREATE TABLE IF NOT EXISTS word_audio (
  audio_key TEXT PRIMARY KEY,
  plan_day INTEGER NOT NULL,
  accent TEXT NOT NULL,
  learning_lang TEXT NOT NULL DEFAULT 'es',
  word_ids TEXT NOT NULL,
  segs TEXT NOT NULL,
  voice TEXT NOT NULL DEFAULT '',
  tts_model TEXT NOT NULL DEFAULT '',
  object_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL,
  quota_keys TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'published',
  contributor_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS word_audio_day ON word_audio(plan_day, accent, status);
