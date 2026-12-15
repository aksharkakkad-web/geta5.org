-- AP U.S. History is the tenth V2 course ID. Existing selections already satisfy the wider constraint.
alter table public.v2_study_progress
  drop constraint v2_study_progress_courses_check,
  add constraint v2_study_progress_courses_check check (cardinality(courses) <= 10);
