import type { Trip } from '@/lib/types';

/**
 * The trip settings form: the trip's name, destination and dates.
 *
 * The form keeps only what this person changed (`TripDetailsEdits`), shows
 * those on top of the trip as it is now, and saves only those. So a form that
 * opened on an older copy of the trip (from the offline cache, or before
 * someone else changed it) never writes that older copy back: renaming the
 * trip can't undo dates a co-organizer set meanwhile.
 *
 * The destination's text and map point go together, and so do the two dates,
 * so a save never mixes one person's start with another's end.
 */
export type TripPoint = { lat: number; lng: number; address: string };

export type TripDetails = {
  name: string;
  destination: string;
  point: TripPoint | null;
  start: string;
  end: string;
};

export type TripDetailsEdits = {
  name?: string;
  place?: { destination: string; point: TripPoint | null };
  dates?: { start: string; end: string };
};

type TripFields = Pick<Trip, 'name' | 'destination' | 'destination_lat' | 'destination_lng' | 'starts_on' | 'ends_on'>;

/** What the form shows: the trip as it is now, with this person's changes on top. */
export function tripDetails(trip: TripFields, edits: TripDetailsEdits): TripDetails {
  const point = trip.destination_lat != null && trip.destination_lng != null ? { lat: trip.destination_lat, lng: trip.destination_lng, address: trip.destination ?? '' } : null;
  const place = edits.place ?? { destination: trip.destination ?? '', point };
  const dates = edits.dates ?? { start: trip.starts_on ?? '', end: trip.ends_on ?? '' };
  return { name: edits.name ?? trip.name, destination: place.destination, point: place.point, start: dates.start, end: dates.end };
}

/** What Save sends: only the fields this person changed. */
export function tripDetailsPatch(edits: TripDetailsEdits): Partial<TripFields> {
  const patch: Partial<TripFields> = {};
  if (edits.name !== undefined) patch.name = edits.name.trim();
  if (edits.place) {
    patch.destination = edits.place.destination.trim() || null;
    patch.destination_lat = edits.place.point?.lat ?? null;
    patch.destination_lng = edits.place.point?.lng ?? null;
  }
  if (edits.dates) {
    patch.starts_on = edits.dates.start || null;
    patch.ends_on = edits.dates.end || null;
  }
  return patch;
}
