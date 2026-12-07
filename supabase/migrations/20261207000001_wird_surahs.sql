-- ---------------------------------------------------------------------------
-- wird.surahs — a wird over any set of surahs (e.g. Al-Kahf + Yā-Sīn + Al-Mulk).
--
-- scope_source 'surahs' reads the listed surahs in mushaf order and skips the
-- pages between them, exactly like the gap-skipping 'memorized' pass.
-- page_start/page_end (and cycle_page_*) hold the envelope: first page of the
-- first surah → last page of the last surah. surahs is null for other scopes.
-- ---------------------------------------------------------------------------

alter table public.wird add column if not exists surahs int[];

alter table public.wird drop constraint if exists wird_scope_source_check;
alter table public.wird add constraint wird_scope_source_check
  check (scope_source in ('pages', 'memorized', 'surahs'));

alter table public.wird drop constraint if exists wird_surahs_chk;
alter table public.wird add constraint wird_surahs_chk
  check (
    (scope_source = 'surahs') = (surahs is not null)
    and (surahs is null or (cardinality(surahs) >= 1 and 1 <= all(surahs) and 114 >= all(surahs)))
  );
