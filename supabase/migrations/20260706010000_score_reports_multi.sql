-- Support reporting multiple classes in a single submission. One row per user,
-- with a `scores` array of { subject, score } objects. One screenshot / phone /
-- note covers the whole submission (the College Board report lists all scores).

ALTER TABLE score_reports ADD COLUMN IF NOT EXISTS scores jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Old single-score columns are replaced by the `scores` array.
ALTER TABLE score_reports DROP COLUMN IF EXISTS subject;
ALTER TABLE score_reports DROP COLUMN IF EXISTS score;

-- Owner review view — flattens the scores array so there's one flat row per
-- class, each with the submitter's email.
CREATE OR REPLACE VIEW score_reports_admin AS
SELECT
  r.user_id,
  u.email,
  s.subject,
  s.score,
  r.phone,
  r.posted_review,
  r.note,
  r.screenshot_path,
  r.created_at,
  r.updated_at
FROM score_reports r
LEFT JOIN auth.users u ON u.id = r.user_id
LEFT JOIN LATERAL jsonb_to_recordset(r.scores) AS s(subject text, score int) ON true
ORDER BY r.updated_at DESC;
