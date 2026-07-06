-- Score reports: students self-report their AP exam score (1-5) with a
-- screenshot proof, tied to the gift-card giveaway. One report per user.

-- ─── score_reports table ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS score_reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject          text NOT NULL,
  score            smallint NOT NULL CHECK (score BETWEEN 1 AND 5),
  phone            text NOT NULL,
  screenshot_path  text NOT NULL,
  posted_review    boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE score_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY score_reports_insert ON score_reports
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY score_reports_update ON score_reports
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY score_reports_select ON score_reports
  FOR SELECT USING (auth.uid() = user_id);

-- ─── Private storage bucket for screenshot proofs ────────────────────────────
INSERT INTO storage.buckets (id, name, public)
VALUES ('score-proofs', 'score-proofs', false)
ON CONFLICT (id) DO NOTHING;

-- Users may write only into their own {user_id}/ folder.
CREATE POLICY score_proofs_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'score-proofs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users may overwrite/update their own proofs (re-submission).
CREATE POLICY score_proofs_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'score-proofs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Users may read only their own proofs. The owner reviews via the Supabase
-- Storage dashboard (or signed URLs from a trusted server context).
CREATE POLICY score_proofs_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'score-proofs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ─── Owner review view (join email; run in SQL editor) ───────────────────────
CREATE OR REPLACE VIEW score_reports_admin AS
SELECT
  r.user_id,
  u.email,
  r.subject,
  r.score,
  r.phone,
  r.posted_review,
  r.screenshot_path,
  r.created_at,
  r.updated_at
FROM score_reports r
LEFT JOIN auth.users u ON u.id = r.user_id
ORDER BY r.updated_at DESC;
