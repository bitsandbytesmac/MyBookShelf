-- Formatting for journal notes and book summaries (December 2026): bold, italic, underline and highlight
-- colours. Stored as data, never HTML: a JSON list of runs like
--   [{"text":"A storm","b":true},{"text":" at sea","hl":"#ffe08a"}]
-- The plain-text columns (note, summary) stay the source for everything else (matching, previews, search):
-- the server derives them from the runs. NULL means "no formatting" (the plain text as is).
ALTER TABLE reading_activities ADD COLUMN IF NOT EXISTS note_rich JSONB;
ALTER TABLE books ADD COLUMN IF NOT EXISTS summary_rich JSONB;
