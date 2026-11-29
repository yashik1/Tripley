import { describe, expect, it } from 'vitest';

import { tripDetails, tripDetailsPatch, type TripDetailsEdits } from '@/lib/trip-details';

const trip = {
  name: 'Kyoto',
  destination: 'Kyoto, Japan',
  destination_lat: 35.0116,
  destination_lng: 135.7681,
  starts_on: '2027-03-09',
  ends_on: '2027-03-12',
};

describe('tripDetails: what the settings form shows', () => {
  it('is the trip as it is now when nothing was changed', () => {
    expect(tripDetails(trip, {})).toEqual({
      name: 'Kyoto',
      destination: 'Kyoto, Japan',
      point: { lat: 35.0116, lng: 135.7681, address: 'Kyoto, Japan' },
      start: '2027-03-09',
      end: '2027-03-12',
    });
  });

  it('follows the trip for fields this person has not touched', () => {
    // The form opened before someone else set the dates; it shows them once they arrive.
    const before = { ...trip, starts_on: null, ends_on: null };
    const edits: TripDetailsEdits = { name: 'Kyoto & Osaka' };
    expect(tripDetails(before, edits).start).toBe('');
    const after = tripDetails(trip, edits);
    expect(after.name).toBe('Kyoto & Osaka');
    expect([after.start, after.end]).toEqual(['2027-03-09', '2027-03-12']);
  });

  it('has no map point for a trip without one', () => {
    expect(tripDetails({ ...trip, destination: null, destination_lat: null, destination_lng: null }, {})).toMatchObject({ destination: '', point: null });
  });
});

describe('tripDetailsPatch: what Save sends', () => {
  it('sends only the name when only the name changed, never the dates', () => {
    expect(tripDetailsPatch({ name: '  Kyoto & Osaka ' })).toEqual({ name: 'Kyoto & Osaka' });
  });

  it('sends nothing when nothing changed', () => {
    expect(tripDetailsPatch({})).toEqual({});
  });

  it('sends both dates together, as the person saw and checked them', () => {
    expect(tripDetailsPatch({ dates: { start: '2027-04-01', end: '' } })).toEqual({ starts_on: '2027-04-01', ends_on: null });
  });

  it('sends the destination with its map point, or clears the point for typed text', () => {
    expect(tripDetailsPatch({ place: { destination: 'Osaka', point: { lat: 34.69, lng: 135.5, address: 'Osaka, Japan' } } })).toEqual({
      destination: 'Osaka',
      destination_lat: 34.69,
      destination_lng: 135.5,
    });
    expect(tripDetailsPatch({ place: { destination: '  ', point: null } })).toEqual({ destination: null, destination_lat: null, destination_lng: null });
  });
});
