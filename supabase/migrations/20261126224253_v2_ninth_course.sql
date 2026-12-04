-- AP Comparative Government is the ninth V2 course: a saved course list may now hold nine.
-- Existing rows already satisfy the wider limit and are not rewritten.
alter table public.v2_study_progress
  drop constraint v2_study_progress_courses_check,
  add constraint v2_study_progress_courses_check check (cardinality(courses) <= 9);
