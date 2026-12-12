-- Covering index for the participants GROUP_CONCAT(DISTINCT from_name)
-- aggregate in the thread-list query.

CREATE INDEX IF NOT EXISTS idx_messages_thread_from_name
  ON messages(thread_id, from_name);
