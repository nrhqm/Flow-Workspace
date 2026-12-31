-- Cloudflare D1 schema for Flow Workspace (Presence + Archived Messages/Notes offload)
CREATE TABLE IF NOT EXISTS user_presence (
  uid TEXT PRIMARY KEY,
  online INTEGER NOT NULL DEFAULT 0,
  last_seen TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,
  attachment_json TEXT,
  edited_at TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_chat_created
  ON chat_messages (chat_id, created_at);
