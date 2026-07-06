-- Add an optional free-text note to score reports, and surface it in the
-- owner review view.

ALTER TABLE score_reports ADD COLUMN IF NOT EXISTS note text;

CREATE OR REPLACE VIEW score_reports_admin AS
SELECT
  r.user_id,
  u.email,
  r.subject,
  r.score,
  r.phone,
  r.posted_review,
  r.note,
  r.screenshot_path,
  r.created_at,
  r.updated_at
FROM score_reports r
LEFT JOIN auth.users u ON u.id = r.user_id
ORDER BY r.updated_at DESC;
