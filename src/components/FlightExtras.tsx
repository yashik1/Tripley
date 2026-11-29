/**
 * On a flight booking: the weather at its departure and arrival airports at
 * the flight's times (MET Norway, from 9 days before), and "Track live"
 * (Flightradar24 and FlightAware, from two days before until the day after).
 * Weather isn't flight status; it says when it's the kind that can delay
 * flights. Nothing shows outside those windows.
 */
import { useQuery } from '@tanstack/react-query';
import { Linking, View } from 'react-native';

import { Button, Row, Text } from '@/components/ui';
import { airportLabel, findAirport, loadAirports } from '@/lib/airports';
import { flightStatusDue } from '@/lib/documents';
import { flightNumber, trackUrls } from '@/lib/flight-number';
import { airportWeather, inForecast, type AirportWeather } from '@/lib/flight-weather';
import { todayISO } from '@/lib/format';
import type { Booking } from '@/lib/types';
import { WEATHER_CREDIT } from '@/lib/weather';
import { space, useTheme } from '@/theme';

type Side = { label: string; code: string; timed: boolean; weather: AirportWeather | null } | null;

export function FlightExtras({ booking: b }: { booking: Booking }) {
  const t = useTheme();
  const today = todayISO();
  const flight = flightNumber(b.title, b.reference);
  const showTrack = !!flight && flightStatusDue(b.start_day, today);
  const showWeather = inForecast(b.start_day, today);
  const weather = useQuery({
    queryKey: ['flight-weather', b.id, b.from_place, b.to_place, b.start_day, b.start_time, b.end_day, b.end_time, today],
    queryFn: async (): Promise<{ from: Side; to: Side }> => {
      const airports = await loadAirports();
      const from = findAirport(b.from_place, airports);
      const to = findAirport(b.to_place, airports);
      const arrivalDay = b.end_day ?? b.start_day!;
      const [dep, arr] = await Promise.all([
        from ? airportWeather(from, b.start_day!, b.start_time, today) : Promise.resolve(null),
        to ? airportWeather(to, arrivalDay, b.end_time, today) : Promise.resolve(null),
      ]);
      return {
        from: from ? { label: airportLabel(from), code: from.code, timed: !!b.start_time, weather: dep } : null,
        to: to ? { label: airportLabel(to), code: to.code, timed: !!b.end_time, weather: arr } : null,
      };
    },
    enabled: showWeather,
    staleTime: 30 * 60_000,
    retry: 1,
  });
  if (!showWeather && !showTrack) return null;

  const sides = weather.data ? [weather.data.from, weather.data.to] : [];
  const lines = sides.filter((s): s is NonNullable<Side> & { weather: AirportWeather } => !!s?.weather);
  const cautions = [...new Set(lines.map((s) => s.weather.caution).filter((c): c is string => !!c))];
  const missing = weather.data && (!weather.data.from || !weather.data.to);

  return (
    <View style={{ gap: space.xs }} testID={`flight-extras-${b.title}`}>
      {lines.map((s) => (
        <Text key={s.code} variant="caption" testID={`flight-weather-${s.code}`}>
          {s.weather.emoji} {s.label} {s.timed ? `at ${s.weather.at}` : 'around midday'}: {s.weather.tempC != null ? `${s.weather.tempC}°, ` : ''}
          {s.weather.words}
          {s.weather.windMs != null ? `, wind ${s.weather.windMs} m/s` : ''}
        </Text>
      ))}
      {cautions.length ? (
        <Text variant="caption" color={t.warning} testID="flight-weather-caution">
          ⚠️ {cautions.join(', ')}: weather like this can delay flights. Check with your airline.
        </Text>
      ) : null}
      {showWeather && missing ? (
        <Text variant="caption" muted testID="flight-weather-hint">
          Add the airport codes (like LIS) to From and To to see the weather there.
        </Text>
      ) : null}
      {lines.length ? <Text variant="caption" faint>{WEATHER_CREDIT}</Text> : null}
      {showTrack && flight ? (
        <>
          <Row gap={space.sm}>
            <Button title="Track live" icon="navigate" kind="secondary" small onPress={() => void Linking.openURL(trackUrls(flight).flightradar24)} testID={`flight-track-${b.title}`} />
            <Button title="FlightAware" kind="ghost" small onPress={() => void Linking.openURL(trackUrls(flight).flightaware)} testID={`flight-track-fa-${b.title}`} />
          </Row>
          <Text variant="caption" faint>
            {flight} on Flightradar24 or FlightAware: their live map, status, delays and gates. Always check with your airline.
          </Text>
        </>
      ) : null}
    </View>
  );
}
