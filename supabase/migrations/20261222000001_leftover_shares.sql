-- Accepting a circle invite shares the student's default mushaf with the teacher
-- (set_collaborators), but nothing took the share back: a teacher kept read and write
-- access after the student left, was removed, or the circle was deleted.

-- Student stops being active: the teacher's share goes, unless they still teach the
-- student in another circle.
create function public.drop_share_on_leave()
  returns trigger language plpgsql security definer
  set search_path = public
as $$
begin
  if old.role <> 'student' or old.status <> 'active' then return null; end if;
  if tg_op = 'UPDATE' and new.status = 'active' then return null; end if;
  delete from public.set_collaborators g
  using public.annotation_sets s, public.circle c
  where c.id = old.circle_id
    and g.set_id = s.id
    and g.user_id = c.teacher_id
    and s.user_id = old.user_id
    and s.is_default
    and not exists (
      select 1 from public.membership m join public.circle c2 on c2.id = m.circle_id
      where m.user_id = old.user_id and m.role = 'student' and m.status = 'active'
        and c2.teacher_id = c.teacher_id);
  return null;
end;
$$;

create trigger drop_share_on_leave
  after update of status or delete on public.membership
  for each row execute function public.drop_share_on_leave();

-- Circle deleted: runs before the cascade, while its memberships still exist (by the time
-- the trigger above sees them the circle row, and so the teacher, is gone).
create function public.drop_shares_on_circle_delete()
  returns trigger language plpgsql security definer
  set search_path = public
as $$
begin
  delete from public.set_collaborators g
  using public.annotation_sets s, public.membership m
  where m.circle_id = old.id
    and m.role = 'student'
    and m.status = 'active'
    and s.user_id = m.user_id
    and s.is_default
    and g.set_id = s.id
    and g.user_id = old.teacher_id
    and not exists (
      select 1 from public.membership m2 join public.circle c2 on c2.id = m2.circle_id
      where m2.user_id = m.user_id and m2.role = 'student' and m2.status = 'active'
        and c2.id <> old.id and c2.teacher_id = old.teacher_id);
  return old;
end;
$$;

create trigger drop_shares_on_circle_delete
  before delete on public.circle
  for each row execute function public.drop_shares_on_circle_delete();

-- Whoever a mushaf was shared with can take it off their own list.
create policy "Collaborator removes own grant"
  on public.set_collaborators for delete
  using (user_id = auth.uid());

-- The two sides of a share can read each other's profile, as circle co-members already can.
create function public.shares_set(_other uuid)
  returns boolean language sql security definer stable
  set search_path = public
as $$
  select exists (
    select 1 from public.set_collaborators g join public.annotation_sets s on s.id = g.set_id
    where (g.user_id = auth.uid() and s.user_id = _other)
       or (s.user_id = auth.uid() and g.user_id = _other)
  );
$$;

create policy "Share partners read profile"
  on public.profiles for select
  using (public.shares_set(id));
