-- A third role: co-organizers help run a trip (its own migration: a new enum
-- value can't be used in the transaction that adds it).
alter type public.member_role add value if not exists 'co_organizer';
