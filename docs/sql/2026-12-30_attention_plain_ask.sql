-- Optional human-readable ask for Needs me cards and widgets.
-- Bots may write a one-sentence plain_ask. When present, the dashboard prefers it
-- over the derived line from kind/question/summary.
-- Safe to re-run.

ALTER TABLE public.attention_items
  ADD COLUMN IF NOT EXISTS plain_ask text;

COMMENT ON COLUMN public.attention_items.plain_ask IS
  'Optional one-sentence ask shown on the Needs page and widgets. Null means the dashboard derives the line from kind, question, and summary.';
