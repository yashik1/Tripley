/**
 * The organizer's device looks up a destination photo when the trip has none
 * for its current destination (a trip from before destination photos, a
 * changed destination, or a lookup that failed offline), once per trip and
 * destination this session. Members only show what the organizer found.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { refreshPlacePhoto } from './api';
import { keys } from './queries';
import type { Trip } from './types';

const tried = new Set<string>();

export function usePlacePhotoLookup(trip: Trip | null | undefined, isOrganizer: boolean) {
  const qc = useQueryClient();
  const destination = trip?.destination?.trim() ?? '';
  const needsPhoto = !!trip && isOrganizer && !!destination && !trip.place_photo_off && trip.place_photo_for !== destination;
  useEffect(() => {
    if (!needsPhoto || !trip || tried.has(`${trip.id}|${destination}`)) return;
    tried.add(`${trip.id}|${destination}`);
    const key = `${trip.id}|${destination}`;
    refreshPlacePhoto(trip)
      .then((result) => {
        // No connection: nothing was saved, so try again the next time the trip updates.
        if (result === 'offline') tried.delete(key);
        return Promise.all([qc.invalidateQueries({ queryKey: keys.trip(trip.id) }), qc.invalidateQueries({ queryKey: keys.trips })]);
      })
      .catch(() => tried.delete(key));
  }, [needsPhoto, trip, destination, qc]);
}
