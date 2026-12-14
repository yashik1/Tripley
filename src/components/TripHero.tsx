/**
 * The trip on the home screen, on a street map lit by the sun where it's
 * going: daylight, golden hour, dusk with the streetlights coming on, night.
 * The panel over the map turns light or dark with the sun there, whatever the
 * app's own appearance, like looking out of a window in that city. Without a
 * map point for the destination, the map follows this device's clock.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';

import { FONT } from '@/fonts';
import { cityMap } from '@/lib/city-map';
import { formatDateRange } from '@/lib/format';
import { daylightScheme, isPlace, mapLight, nextSunEvent, PHASE_LABEL, skyPosition, sunDay, sunPhase, type Place } from '@/lib/sun';
import { timeZoneAt } from '@/lib/timezone';
import { themeInfo } from '@/lib/trip-themes';
import type { Trip } from '@/lib/types';
import { buildTheme, radius, space, useThemePrefs, type Theme } from '@/theme';
import { Glass, Row, Text } from './ui';

/** The time now, updated every half minute. */
export function useNow(every = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

/** "21:40" at a time zone (or on this device), or null if the zone is unknown. */
function clockAt(ms: number, tz: string | null): string | null {
  try {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(tz ? { timeZone: tz } : {}) }).format(new Date(ms));
  } catch {
    return null;
  }
}

/** "1 h 05 min", "35 min". */
function duration(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** "Lisbon" from "Lisbon, Portugal". */
const cityOf = (destination: string | null) => destination?.split(',')[0]?.trim() || null;

/**
 * The illustrated streets, lit for a time and place: the card's background.
 * Decorative, so screen readers skip it.
 */
export function MapArt({ seed, now, place, route }: { seed: string; now: number; place: Place | null; route: string }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.round(width);
    const h = Math.round(height);
    if (w > 0 && h > 0 && (w !== size?.w || h !== size?.h)) setSize({ w, h });
  };
  const map = useMemo(() => (size ? cityMap(seed, size.w, size.h) : null), [seed, size]);
  const light = mapLight(now, place);
  return (
    <View style={{ position: 'absolute', inset: 0, backgroundColor: light.land }} onLayout={onLayout} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {map && size ? (
        <Svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`}>
          <Rect x={0} y={0} width={size.w} height={size.h} fill={light.land} />
          <Path d={map.water} fill={light.water} />
          <Path d={map.park} fill={light.park} />
          <G fill="none" stroke={light.minor} strokeWidth={0.9}>
            {map.minor.map((d, i) => <Path key={i} d={d} />)}
          </G>
          <G fill="none" stroke={light.major} strokeWidth={1.8}>
            {map.major.map((d, i) => <Path key={i} d={d} />)}
          </G>
          {light.lights > 0 ? (
            <G fill="#FFC56E" opacity={light.lights}>
              {map.lights.map((p, i) => <Circle key={`h${i}`} cx={p.x} cy={p.y} r={7} opacity={0.18} />)}
              {map.lights.map((p, i) => <Circle key={`l${i}`} cx={p.x} cy={p.y} r={1.8} />)}
            </G>
          ) : null}
          {light.glow > 0 ? <Path d={map.route} fill="none" stroke={route} strokeWidth={12} strokeLinecap="round" opacity={light.glow * 0.45} /> : null}
          <Path d={map.route} fill="none" stroke={route} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="1 6" />
          {map.stops.map((p, i) => (
            <Circle key={`s${i}`} cx={p.x} cy={p.y} r={i === map.stops.length - 1 ? 8 : 6} fill={route} stroke={light.land} strokeWidth={3} />
          ))}
        </Svg>
      ) : null}
    </View>
  );
}

/** Where the sun (or moon) is, on a half-circle above the horizon. */
function SkyArc({ now, place, t }: { now: number; place: Place; t: Theme }) {
  const { body, progress } = skyPosition(now, place);
  const x = 48 - 40 * Math.cos(Math.PI * progress);
  const y = 46 - 40 * Math.sin(Math.PI * progress);
  const colour = body === 'sun' ? '#FFB547' : t.scheme === 'dark' ? '#DDE5EE' : '#7D8A96';
  return (
    <Svg width={96} height={50} viewBox="0 0 96 50" aria-hidden>
      <Path d="M8 46 A 40 40 0 0 1 88 46" fill="none" stroke={t.border} strokeWidth={1.5} strokeDasharray="2 4" />
      <Line x1={0} y1={46} x2={96} y2={46} stroke={t.border} strokeWidth={1.5} />
      <Circle cx={x} cy={y} r={11} fill={colour} opacity={0.25} />
      <Circle cx={x} cy={y} r={5.5} fill={colour} />
    </Svg>
  );
}

function SunRow({ now, place, city, tz, t }: { now: number; place: Place; city: string | null; tz: string | null; t: Theme }) {
  const phase = sunPhase(now, place);
  const day = sunDay(now, place);
  const next = nextSunEvent(now, place);
  const where = city ? ` in ${city}` : '';
  const times =
    day.kind === 'normal'
      ? `Rise ${clockAt(day.sunrise, tz) ?? '–'} · Set ${clockAt(day.sunset, tz) ?? '–'}`
      : day.kind === 'polar-day'
        ? 'Midnight sun: no sunset today'
        : 'Polar night: no sunrise today';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }} testID="featured-sun">
      <SkyArc now={now} place={place} t={t} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" color={t.text} numberOfLines={1}>{`${PHASE_LABEL[phase]}${where}`}</Text>
        <Text variant="caption" color={t.textMuted} numberOfLines={1} style={{ fontFamily: FONT.mono, fontSize: 12 }}>{times}</Text>
        {next ? (
          <Text variant="caption" color={t.textMuted} numberOfLines={1}>
            {`${next.kind === 'sunset' ? 'Sunset' : 'Sunrise'} in ${duration(next.at - now)}`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** The map with the trip's panel over it. `countdown` is "In 12 days" or "Day 2 of 5". */
export function TripHero({
  trip,
  countdown,
  onOpen,
  at,
  children,
}: {
  trip: Pick<Trip, 'id' | 'name' | 'destination' | 'destination_lat' | 'destination_lng' | 'starts_on' | 'ends_on' | 'timezone' | 'theme'>;
  countdown: string | null;
  onOpen: () => void;
  /** Show a fixed time instead of now (for previews). */
  at?: number;
  children?: ReactNode;
}) {
  const ticking = useNow();
  const now = at ?? ticking;
  const { palette } = useThemePrefs();
  const lat = trip.destination_lat;
  const lng = trip.destination_lng;
  const place = useMemo(() => {
    const p = { lat, lng };
    return isPlace(p) ? p : null;
  }, [lat, lng]);
  // The panel is lit like the place: light by day there, dark at night.
  const t = buildTheme(daylightScheme(now, place), themeInfo(trip.theme)?.palette ?? palette);
  const tz = trip.timezone || timeZoneAt(lat, lng);
  const city = cityOf(trip.destination);
  const clock = place || tz ? clockAt(now, tz) : null;
  const dates = formatDateRange(trip.starts_on, trip.ends_on);
  const meta = [trip.destination, dates ?? 'No dates yet'].filter(Boolean).join(' · ');

  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${trip.name}`} style={{ minHeight: 360, justifyContent: 'flex-end' }}>
      <MapArt seed={trip.id} now={now} place={place} route={t.primary} />
      {clock && (city || tz) ? (
        <Glass theme={t} style={{ position: 'absolute', top: space.md, left: space.md, paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.sm }}>
          <Text variant="caption" color={t.text} style={{ fontFamily: FONT.mono, fontSize: 12 }} testID="featured-local-time">
            {`${clock} in ${city ?? tz!.split('/').pop()!.replace(/_/g, ' ')}`}
          </Text>
        </Glass>
      ) : null}
      <Glass theme={t} style={{ margin: space.md, marginTop: 160, maxWidth: 560 }}>
        <Row gap={space.sm} align="flex-start" style={{ justifyContent: 'space-between' }}>
          <Text variant="title" color={t.text} numberOfLines={2} style={{ fontSize: 28, lineHeight: 32, flex: 1 }}>{trip.name}</Text>
          {countdown ? (
            <Text variant="label" color={t.primary} testID="featured-countdown" style={{ fontFamily: FONT.mono, fontSize: 13, marginTop: 4 }}>
              {countdown}
            </Text>
          ) : null}
        </Row>
        <Text variant="caption" color={t.textMuted} numberOfLines={2} style={{ fontFamily: FONT.mono, fontSize: 12, marginTop: -space.xs }}>{meta}</Text>
        {place ? <SunRow now={now} place={place} city={city} tz={tz} t={t} /> : null}
        {children}
      </Glass>
    </Pressable>
  );
}
