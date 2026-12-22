-- granted_by had no delete rule, so an account that had shared a mushaf could not be
-- deleted (23503). Only a set's owner can grant, so the share goes with them.
alter table public.set_collaborators
  drop constraint set_collaborators_granted_by_fkey,
  add constraint set_collaborators_granted_by_fkey
    foreign key (granted_by) references auth.users (id) on delete cascade;
