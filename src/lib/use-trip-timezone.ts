import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { updateTrip } from './api';
import { keys } from './queries';
import { guessTripTimeZone } from './timezone';
import type { Trip } from './types';

const filled = new Set<string>();

/**
 * Trips made before time zones (or on a device that didn't say) get one the
 * next time the organizer opens them, so reminders can start. Once per trip
 * this session; nothing happens offline (it tries again next time).
 */
export function useTripTimeZoneFill(trip: Trip | null | undefined, isOrganizer: boolean) {
  const qc = useQueryClient();
  const needs = !!trip && isOrganizer && !trip.timezone;
  useEffect(() => {
    if (!needs || !trip || filled.has(trip.id)) return;
    const tz = guessTripTimeZone(trip);
    if (!tz) return;
    filled.add(trip.id);
    updateTrip(trip.id, { timezone: tz })
      .then(() => qc.invalidateQueries({ queryKey: keys.trip(trip.id) }))
      .catch(() => filled.delete(trip.id));
  }, [needs, trip, qc]);
}
