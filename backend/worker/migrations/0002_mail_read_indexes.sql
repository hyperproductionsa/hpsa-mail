-- Indexes to keep thread-list aggregates and admin status counts on index
-- searches instead of per-row scans.

CREATE INDEX IF NOT EXISTS idx_messages_thread_user
  ON messages(thread_id, user_id);

CREATE INDEX IF NOT EXISTS idx_message_recipients_message
  ON message_recipients(message_id);

CREATE INDEX IF NOT EXISTS idx_attachments_message_filename
  ON attachments(message_id, file_name);
