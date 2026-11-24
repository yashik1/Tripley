-- New ways to split a bill: exact amounts, percentages and shares. In a file
-- of its own: a new enum value can't be used in the transaction that adds it.

alter type public.split_mode add value if not exists 'exact';
alter type public.split_mode add value if not exists 'percent';
alter type public.split_mode add value if not exists 'shares';
