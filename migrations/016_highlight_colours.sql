-- The reader's row of highlight colours (December 2026), saved on the account so it follows her across
-- devices: up to six "#rrggbb" strings, most recently used first. NULL = the app's preset colours.
ALTER TABLE users ADD COLUMN IF NOT EXISTS highlight_colours JSONB;
