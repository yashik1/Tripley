-- The night map look.
--  * A new colour palette, Lime (the night map's signal colour), which new
--    accounts start with. Everyone else keeps the colour they have.
--  * A new appearance, Sun: light by day and dark at night, by the sun where
--    your trip is. It's worked out in the app; the profile only keeps the choice.

alter table public.profiles drop constraint if exists profiles_appearance_check;
alter table public.profiles drop constraint if exists profiles_palette_check;
alter table public.profiles
  add constraint profiles_appearance_check check (appearance in ('system', 'light', 'dark', 'sun')),
  add constraint profiles_palette_check check (palette in ('lime', 'teal', 'ocean', 'sunset', 'forest', 'lavender', 'midnight', 'berry')),
  alter column palette set default 'lime';
