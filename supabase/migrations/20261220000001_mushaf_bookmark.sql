-- One bookmark per user per mushaf, synced across devices. `mushaf` is 'own' for the
-- user's own reader, else the shared annotation set's id. Private: no teacher or circle read.
create table if not exists public.mushaf_bookmark (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  mushaf text not null check (char_length(mushaf) between 1 and 64),
  page int not null check (page between 1 and 604),
  primary key (user_id, mushaf)
);

alter table public.mushaf_bookmark enable row level security;

create policy "User manages own bookmarks"
  on public.mushaf_bookmark for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
