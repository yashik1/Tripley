-- Tripley is light by default.
--  * New accounts start on Light instead of System (which followed the
--    device, so a phone in dark mode got a dark app).
--  * Accounts still on System move to Light. Anyone who picked Dark or Sun
--    keeps it, and System stays available in Settings.
-- Deleted accounts are frozen (guard_deleted_profile refuses updates), so
-- they're left as they are.

alter table public.profiles alter column appearance set default 'light';

update public.profiles
set appearance = 'light'
where appearance = 'system'
  and deleted_at is null;
