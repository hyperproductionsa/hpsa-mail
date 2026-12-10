-- Backfill the dedicated RFC threading fields from the headers already stored
-- by older Worker versions. Safe to re-run; existing non-empty values win.
UPDATE messages
SET
  message_id = COALESCE(
    NULLIF(message_id, ''),
    CASE WHEN json_valid(headers_json) THEN NULLIF(json_extract(headers_json, '$.messageId'), '') END,
    NULLIF(provider_message_id, '')
  ),
  in_reply_to = COALESCE(
    NULLIF(in_reply_to, ''),
    CASE WHEN json_valid(headers_json) THEN NULLIF(json_extract(headers_json, '$.inReplyTo'), '') END
  ),
  references_json = CASE
    WHEN references_json IS NULL OR references_json = '[]' THEN
      CASE
        WHEN json_valid(headers_json) AND json_type(headers_json, '$.references') = 'array'
          THEN json_extract(headers_json, '$.references')
        ELSE references_json
      END
    ELSE references_json
  END
WHERE message_id IS NULL
   OR in_reply_to IS NULL
   OR references_json IS NULL
   OR references_json = '[]';

UPDATE messages AS child
SET parent_message_id = (
  SELECT parent.id
  FROM messages AS parent
  WHERE parent.user_id = child.user_id
    AND parent.mailbox_id = child.mailbox_id
    AND parent.id <> child.id
    AND parent.message_id = child.in_reply_to
  ORDER BY COALESCE(parent.sent_at, parent.received_at) DESC
  LIMIT 1
)
WHERE child.parent_message_id IS NULL
  AND child.in_reply_to IS NOT NULL;
