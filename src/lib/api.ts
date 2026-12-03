/**
 * All reads and writes to Supabase. Screens use these through the React Query
 * hooks in ./queries.ts. Row Level Security on the server decides what each
 * person can see and change; these functions just shape the requests.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { extensionFor, type ReadBooking } from './documents';
import { trackFeature } from './analytics';
import type { BillCategory } from './budget';
import type { DestinationEstimate } from './destination-compare';
import type { AdminOverview, FeedbackItem } from './feedback';
import type { AlbumPhoto } from './album';
import { findPlacePhoto } from './place-photo';
import { guessTripTimeZone } from './timezone';
import { Platform } from 'react-native';

import { expandForPayers, type ShareRow, type SettlementRow } from './balances';
import type { ScannedReceipt } from './receipt';
import { supabase } from './supabase';
import type {
  Account,
  Availability,
  Booking,
  TripDocument,
  TripTemplate,
  Room,
  Stay,
  StaysData,
  DeletionPreview,
  AppNotification,
  Challenge,
  FeedPost,
  FoodKind,
  FunEntry,
  FunFeature,
  FunKind,
  FunVote,
  PassportStamp,
  TripMemory,
  Bill,
  BillDetail,
  Invitation,
  InviteResult,
  ItineraryComment,
  ItineraryItem,
  ItineraryRsvp,
  Kitty,
  KittyOwnCash,
  Member,
  MemberLocation,
  NotificationPrefs,
  Place,
  PlaceKind,
  Poll,
  PostComment,
  PostKind,
  Profile,
  RsvpStatus,
  SentInvitation,
  Settlement,
  SharingMode,
  SplitMode,
  Suggestion,
  Trip,
  TripFriend,
  TripPreview,
  TripStats,
  TripTask,
  TripWithCount,
  AuditEntry,
  DocumentCategory,
  MemberPrefs,
  PrefsSummary,
  SafetyCard,
  TripShare,
  CheckinRequest,
  CheckinStatus,
  FlightStatus,
  CountRule,
} from './types';

function check<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data;
}

async function uid(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Please sign in first.');
  return id;
}

// ---------------------------------------------------------------- profile

export async function getProfile(userId: string): Promise<Profile | null> {
  return check(await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()) as Profile | null;
}

export async function updateProfile(
  patch: Partial<Pick<Profile, 'display_name' | 'avatar_url' | 'default_currency' | 'payment_handles' | 'appearance' | 'palette'>>,
): Promise<void> {
  const id = await uid();
  check(await supabase.from('profiles').update(patch).eq('id', id));
}

export async function getAccount(): Promise<Account | null> {
  const id = await uid();
  return check(
    await supabase.from('accounts').select('plan, plan_expires_at, ai_scans_used, ai_scans_period, bonus_pro_until').eq('user_id', id).maybeSingle(),
  ) as Account | null;
}

export async function accountDeletionPreview(): Promise<DeletionPreview> {
  return check(await supabase.rpc('account_deletion_preview')) as DeletionPreview;
}

/**
 * Deletes the signed-in account. Stored photos go first, through the Storage
 * API (which removes the files themselves); the server refuses to delete the
 * account while any remain, so a failure here leaves everything in place and
 * can simply be tried again.
 */
export async function deleteMyAccount(): Promise<void> {
  const { files } = await accountDeletionPreview();
  const byBucket = new Map<string, string[]>();
  for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      check(await supabase.storage.from(bucket).remove(paths.slice(i, i + 100)));
    }
  }
  check(await supabase.rpc('delete_my_account'));
}

export function isPro(account: Account | null | undefined): boolean {
  if (account?.bonus_pro_until && new Date(account.bonus_pro_until).getTime() > Date.now()) return true;
  if (!account || account.plan !== 'pro') return false;
  return !account.plan_expires_at || new Date(account.plan_expires_at).getTime() > Date.now();
}

// ---------------------------------------------------------------- trips

export async function listMyTrips(): Promise<TripWithCount[]> {
  const me = await uid();
  return check(
    await supabase
      .from('trips')
      .select('*, trip_members(count), members:trip_members(user_id, profile:profiles(display_name, avatar_url)), mine:trip_members(archived_at, role)')
      .eq('mine.user_id', me)
      .order('created_at', { ascending: false })
      .limit(5, { referencedTable: 'members' }),
  ) as TripWithCount[];
}

/** Counts per trip for the dashboard (only trips you're in). */
export async function getTripOverview(): Promise<Record<string, TripStats>> {
  const rows = check(await supabase.rpc('my_trip_overview')) as { trip_id: string; stats: TripStats }[];
  return Object.fromEntries(rows.map((r) => [r.trip_id, r.stats]));
}

/** The organizer sets a cover photo: uploaded into the trip's private folder. */
export async function setTripCover(tripId: string, localUri: string): Promise<void> {
  const path = await uploadTripPhoto(tripId, localUri);
  check(await supabase.from('trips').update({ cover_path: path }).eq('id', tripId));
}

export async function getTrip(id: string): Promise<Trip | null> {
  return check(await supabase.from('trips').select('*').eq('id', id).maybeSingle()) as Trip | null;
}

export async function createTrip(input: {
  name: string;
  base_currency: string;
  starts_on?: string | null;
  ends_on?: string | null;
  destination?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  theme?: Trip['theme'];
}): Promise<Trip> {
  const organizer_id = await uid();
  // For reminders at the right local time: the destination's, else this device's.
  const timezone = guessTripTimeZone(input);
  const trip = check(await supabase.from('trips').insert({ ...input, organizer_id, ...(timezone ? { timezone } : {}) }).select('*').single()) as Trip;
  trackFeature('trip_created');
  return trip;
}

export async function updateTrip(
  id: string,
  patch: Partial<
    Pick<Trip, 'name' | 'starts_on' | 'ends_on' | 'invite_enabled' | 'ended_at' | 'destination' | 'destination_lat' | 'destination_lng' | 'cover_path' | 'theme' | 'place_photo_off' | 'budget_minor' | 'timezone'>
  >,
): Promise<void> {
  check(await supabase.from('trips').update(patch).eq('id', id));
}

export async function deleteTrip(id: string): Promise<void> {
  check(await supabase.from('trips').delete().eq('id', id));
}

export async function regenerateInviteCode(tripId: string): Promise<string> {
  return check(await supabase.rpc('regenerate_invite_code', { p_trip: tripId })) as string;
}

export function isTripActive(trip: Pick<Trip, 'ended_at' | 'ends_on'>): boolean {
  if (trip.ended_at) return false;
  if (!trip.ends_on) return true;
  const end = new Date(`${trip.ends_on}T23:59:59Z`).getTime() + 24 * 3600 * 1000;
  return Date.now() <= end;
}

// ---------------------------------------------------------------- members

export async function listMembers(tripId: string): Promise<Member[]> {
  return check(
    await supabase
      .from('trip_members')
      .select('*, profile:profiles(*)')
      .eq('trip_id', tripId)
      .order('joined_at', { ascending: true }),
  ) as Member[];
}

/** All my memberships, used to decide which trips to share location with. */
export async function listMySharingMemberships(): Promise<
  { trip_id: string; location_sharing: boolean; sharing_mode: SharingMode; sharing_until: string | null; trip: Pick<Trip, 'id' | 'name' | 'ended_at' | 'ends_on'> }[]
> {
  const me = await uid();
  return check(
    await supabase
      .from('trip_members')
      .select('trip_id, location_sharing, sharing_mode, sharing_until, trip:trips(id, name, ended_at, ends_on)')
      .eq('user_id', me),
  ) as never;
}

export async function updateMySharing(
  tripId: string,
  patch: { location_sharing?: boolean; sharing_mode?: SharingMode; sharing_until?: string | null; arrival_alerts?: boolean },
): Promise<void> {
  const me = await uid();
  check(await supabase.from('trip_members').update(patch).eq('trip_id', tripId).eq('user_id', me));
}

export async function removeMember(tripId: string, userId: string): Promise<void> {
  check(await supabase.from('trip_members').delete().eq('trip_id', tripId).eq('user_id', userId));
}

export async function leaveTrip(tripId: string): Promise<void> {
  await removeMember(tripId, await uid());
}

/** The organizer makes someone a co-organizer, or a member again. */
export async function setMemberRole(tripId: string, userId: string, role: 'member' | 'co_organizer'): Promise<void> {
  check(await supabase.rpc('set_member_role', { p_trip: tripId, p_user: userId, p_role: role }));
}

/** The organizer hands the trip to another member (and stays on as a co-organizer). */
export async function transferTrip(tripId: string, toUserId: string): Promise<void> {
  check(await supabase.rpc('transfer_trip', { p_trip: tripId, p_to: toUserId }));
}

/** A new trip of your own from this one, starting on `start`. Returns its id. */
export async function duplicateTrip(tripId: string, start: string, name: string | null): Promise<string> {
  const id = check(await supabase.rpc('duplicate_trip', { p_trip: tripId, p_start: start, p_name: name })) as string;
  trackFeature('trip_created');
  return id;
}

/** Hide a trip from your list, or show it again (just for you). */
export async function setTripArchived(tripId: string, archived: boolean): Promise<void> {
  const me = await uid();
  check(await supabase.from('trip_members').update({ archived_at: archived ? new Date().toISOString() : null }).eq('trip_id', tripId).eq('user_id', me));
}

// ---------------------------------------------------------------- invites

export async function tripPreview(code: string): Promise<TripPreview | null> {
  const rows = check(await supabase.rpc('trip_preview', { p_code: code })) as TripPreview[] | null;
  return rows?.[0] ?? null;
}

export async function joinTripByCode(code: string): Promise<string> {
  return check(await supabase.rpc('join_trip_by_code', { p_code: code })) as string;
}

export async function myInvitations(): Promise<Invitation[]> {
  return (check(await supabase.rpc('my_invitations')) as Invitation[] | null) ?? [];
}

export async function respondToInvitation(invitationId: string, accept: boolean): Promise<string> {
  return check(
    await supabase.rpc('respond_to_invitation', { p_invitation: invitationId, p_accept: accept }),
  ) as string;
}

export async function listSentInvitations(tripId: string): Promise<SentInvitation[]> {
  return check(
    await supabase
      .from('trip_invitations')
      .select('id, trip_id, invitee_id, status, created_at, invitee:profiles!invitee_id(display_name)')
      .eq('trip_id', tripId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
  ) as never;
}

export async function cancelInvitation(invitationId: string): Promise<void> {
  check(await supabase.rpc('cancel_invitation', { p_invitation: invitationId }));
}

export async function inviteByPhone(tripId: string, phone: string): Promise<InviteResult> {
  return check(await supabase.rpc('invite_by_phone', { p_trip: tripId, p_phone: phone })) as InviteResult;
}

export async function inviteByEmail(tripId: string, email: string): Promise<InviteResult> {
  return check(await supabase.rpc('invite_by_email', { p_trip: tripId, p_email: email })) as InviteResult;
}

export async function inviteUser(tripId: string, userId: string): Promise<InviteResult> {
  return check(await supabase.rpc('invite_user', { p_trip: tripId, p_user: userId })) as InviteResult;
}

export async function myTripFriends(): Promise<TripFriend[]> {
  return (check(await supabase.rpc('my_trip_friends')) as TripFriend[] | null) ?? [];
}

// ---------------------------------------------------------------- locations

export async function listLocations(tripId: string): Promise<MemberLocation[]> {
  return check(await supabase.from('member_locations').select('*').eq('trip_id', tripId)) as MemberLocation[];
}

export type Coords = {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
  timestamp?: number;
  battery?: number | null;
};

/** Upload my latest position to each trip I'm sharing with. Returns trips that accepted it. */
export async function uploadMyLocation(tripIds: string[], c: Coords): Promise<string[]> {
  const me = await uid();
  const recorded_at = new Date(c.timestamp ?? Date.now()).toISOString();
  const results = await Promise.allSettled(
    tripIds.map(async (trip_id) => {
      const { error } = await supabase.from('member_locations').upsert(
        {
          trip_id,
          user_id: me,
          lat: c.latitude,
          lng: c.longitude,
          accuracy_m: c.accuracy ?? null,
          heading: c.heading != null && c.heading >= 0 ? c.heading : null,
          speed_mps: c.speed != null && c.speed >= 0 ? c.speed : null,
          battery_level: c.battery ?? null,
          recorded_at,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'trip_id,user_id' },
      );
      if (error) throw error;
      return trip_id;
    }),
  );
  return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
}

// ---------------------------------------------------------------- bills

export async function listBills(tripId: string): Promise<Bill[]> {
  return check(
    await supabase
      .from('bills')
      .select('*, bill_shares(*), bill_payers(*)')
      .eq('trip_id', tripId)
      .order('bill_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ) as Bill[];
}

export async function getBill(billId: string): Promise<BillDetail | null> {
  const bill = check(
    await supabase
      .from('bills')
      .select('*, bill_shares(*), bill_payers(*), bill_items(*, bill_item_shares(user_id, weight))')
      .eq('id', billId)
      .maybeSingle(),
  ) as BillDetail | null;
  bill?.bill_items.sort((a, b) => a.position - b.position);
  return bill;
}

export type SaveBillPayload = {
  id?: string;
  /** Made on the device; makes saving the same bill twice (e.g. after being offline) harmless. */
  client_id?: string;
  /** Paid from the cash kitty (paid_by must be its holder). */
  kitty_id?: string | null;
  fx_source?: 'ecb' | 'manual' | null;
  trip_id: string;
  paid_by: string;
  title: string;
  bill_date?: string;
  currency: string;
  fx_rate: number;
  split_mode: SplitMode;
  tax_minor: number;
  service_minor: number;
  tip_minor: number;
  discount_minor: number;
  total_minor: number;
  total_base_minor: number;
  receipt_path?: string | null;
  /** What it was for; left out by older saved drafts (the server keeps "other" or the bill's own). */
  category?: BillCategory;
  source: 'manual' | 'ai';
  notes?: string | null;
  items: { name: string; quantity: number; line_total_minor: number; shares: { user_id: string; weight: number }[] }[];
  shares: { user_id: string; amount_minor: number; amount_base_minor: number; input?: number }[];
  /** Two or more people who paid, with what each paid; leave out for one payer (paid_by). */
  payers?: { user_id: string; amount_minor: number; amount_base_minor: number }[];
};

export async function saveBill(payload: SaveBillPayload): Promise<string> {
  const id = check(await supabase.rpc('save_bill', { p: payload })) as string;
  trackFeature('bill_saved');
  return id;
}

export async function deleteBill(billId: string): Promise<void> {
  check(await supabase.from('bills').delete().eq('id', billId));
}

// ---------------------------------------------------------------- what people want

export type PrefsInput = Pick<MemberPrefs, 'budget_minor' | 'interests' | 'pace' | 'diet' | 'access_needs'>;

/** Your own answers for this trip, or null before you've given any. */
export async function getMyPrefs(tripId: string): Promise<MemberPrefs | null> {
  const me = await uid();
  return check(await supabase.from('trip_member_prefs').select('*').eq('trip_id', tripId).eq('user_id', me).maybeSingle()) as MemberPrefs | null;
}

/** Saves your answers (an update, or the first insert: an upsert would need rights to change the trip). */
export async function saveMyPrefs(tripId: string, input: PrefsInput): Promise<void> {
  const me = await uid();
  const updated = check(await supabase.from('trip_member_prefs').update(input).eq('trip_id', tripId).eq('user_id', me).select('trip_id')) as unknown[];
  if (updated.length) return;
  check(await supabase.from('trip_member_prefs').insert({ trip_id: tripId, ...input }));
}

export async function getPrefsSummary(tripId: string): Promise<PrefsSummary> {
  return check(await supabase.rpc('trip_prefs_summary', { p_trip: tripId })) as PrefsSummary;
}

// ---------------------------------------------------------------- safety

export type SafetyInput = Pick<SafetyCard, 'contact_name' | 'contact_phone' | 'insurer' | 'policy_number' | 'assistance_phone' | 'medical_notes' | 'shared'>;

/** Your own card, and the cards others chose to share with the trip. */
export async function listSafetyCards(tripId: string): Promise<SafetyCard[]> {
  return check(await supabase.from('trip_safety').select('*').eq('trip_id', tripId)) as SafetyCard[];
}

export async function saveMySafety(tripId: string, input: SafetyInput): Promise<void> {
  const me = await uid();
  const updated = check(await supabase.from('trip_safety').update(input).eq('trip_id', tripId).eq('user_id', me).select('trip_id')) as unknown[];
  if (updated.length) return;
  check(await supabase.from('trip_safety').insert({ trip_id: tripId, ...input }));
}

/** The latest "Everyone OK?" for the trip (open or not), with the answers. */
export async function latestCheckin(tripId: string): Promise<CheckinRequest | null> {
  return check(
    await supabase.from('checkin_requests').select('*, trip_checkins(user_id, status, note, at)').eq('trip_id', tripId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ) as CheckinRequest | null;
}

export async function requestCheckin(tripId: string, message: string | null): Promise<string> {
  return check(await supabase.rpc('request_checkin', { p_trip: tripId, p_message: message })) as string;
}

export async function answerCheckin(requestId: string, status: CheckinStatus, note: string | null): Promise<void> {
  check(await supabase.rpc('answer_checkin', { p_request: requestId, p_status: status, p_note: note }));
}

// ---------------------------------------------------------------- public links

/** Your links on a trip, or everyone's if you organize it (the database decides). Newest first. */
export async function listTripShares(tripId: string): Promise<TripShare[]> {
  return check(await supabase.from('trip_shares').select('*').eq('trip_id', tripId).order('created_at', { ascending: false })) as TripShare[];
}

export async function createTripShare(tripId: string, input: { showDates: boolean; showPlan: boolean; photos: string[] }): Promise<TripShare> {
  const row = check(
    await supabase.rpc('create_trip_share', { p_trip: tripId, p_show_dates: input.showDates, p_show_plan: input.showPlan, p_photos: input.photos }),
  ) as TripShare;
  trackFeature('trip_shared');
  return row;
}

export async function revokeTripShare(shareId: string): Promise<void> {
  check(await supabase.rpc('revoke_trip_share', { p_id: shareId }));
}

/** A public link's card image, to share as a file (Instagram, TikTok…). */
export async function downloadShareCard(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status === 404 ? 'This link was turned off.' : 'Couldn’t make the card. Try again.');
  return new Uint8Array(await res.arrayBuffer());
}

// ---------------------------------------------------------------- flight status

/** Whether live flight status is set up on the server (FLIGHT_STATUS_API_KEY). */
export async function flightStatusConfigured(): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke('flight-status', { body: { probe: true } });
  if (error) return false;
  return !!(data as { configured?: boolean } | null)?.configured;
}

/** Live status for a flight booking; `reason` says why there's none. */
export async function checkFlightStatus(bookingId: string): Promise<{ flight: FlightStatus | null; reason?: string }> {
  const { data, error } = await supabase.functions.invoke('flight-status', { body: { booking_id: bookingId } });
  if (error) {
    let message = 'Couldn’t check the flight. Try again later.';
    if (error instanceof FunctionsHttpError) message = ((await error.context.json().catch(() => null)) as { message?: string } | null)?.message ?? message;
    throw new Error(message);
  }
  const body = data as { configured: boolean; flight?: FlightStatus | null; reason?: string };
  return { flight: body.flight ?? null, reason: body.reason };
}

// ---------------------------------------------------------------- edit history

/** The trip's history of bills, payments and members, newest first (100 at a time). */
export async function listTripAudit(tripId: string, beforeId?: number): Promise<AuditEntry[]> {
  let q = supabase.from('trip_audit').select('*').eq('trip_id', tripId);
  if (beforeId) q = q.lt('id', beforeId);
  return check(await q.order('id', { ascending: false }).limit(100)) as AuditEntry[];
}

/** One bill's history: added, each edit, deleted. */
export async function listBillAudit(billId: string): Promise<AuditEntry[]> {
  return check(
    await supabase.from('trip_audit').select('*').eq('entity', 'bill').eq('entity_id', billId).order('id', { ascending: false }).limit(50),
  ) as AuditEntry[];
}

function randomId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Upload a receipt photo (already resized to JPEG) into the trip's private folder. */
export async function uploadReceipt(tripId: string, localUri: string): Promise<string> {
  const path = `${tripId}/${randomId()}.jpg`;
  const body = await (await fetch(localUri)).arrayBuffer();
  check(await supabase.storage.from('receipts').upload(path, body, { contentType: 'image/jpeg', upsert: false }));
  return path;
}

/** Private receipt photos are shown through links that expire after 10 minutes. */
export const SIGNED_URL_SECONDS = 600;

export async function receiptUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('receipts').createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ?? null;
}

export class ScanError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Calls an AI function (receipt, booking, plan draft). A small model can take a
 * minute or two, so the function may answer { status: "working" } and finish in
 * the background; then this checks back (ai_request_status) until it's done.
 * `requestId` stays the same for the same file, so a retry after a dropped
 * connection returns the first result and isn't charged again. One automatic
 * retry on a network error.
 */
async function callAi<T>(fn: string, body: Record<string, unknown>, resultKey: string, requestId: string, unreachable: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await supabase.functions.invoke(fn, { body: { ...body, request_id: requestId } });
    if (!error) {
      if ((data as { status?: string } | null)?.status === 'working') return (await waitForAi(requestId, resultKey, unreachable)) as T;
      return data as T;
    }
    if (error instanceof FunctionsHttpError) {
      const err = (await error.context.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
      if (err?.error) throw new ScanError(err.error.code, err.error.message);
    }
    if (attempt >= 1) throw new ScanError('network', unreachable);
    await sleep(1500);
  }
}

/** The most the app waits for a slow AI answer (the server gives up sooner). */
export const AI_MAX_WAIT_MS = 9 * 60_000;

/** Checks back on an AI request every few seconds until it's done or failed. */
export async function waitForAi(requestId: string, resultKey: string, unreachable: string, opts: { intervalMs?: number; maxMs?: number } = {}): Promise<Record<string, unknown>> {
  const deadline = Date.now() + (opts.maxMs ?? AI_MAX_WAIT_MS);
  let misses = 0;
  while (Date.now() < deadline) {
    await sleep(opts.intervalMs ?? 3000);
    const { data, error } = await supabase.rpc('ai_request_status', { p_request: requestId });
    if (error) {
      // A few blips in a row are fine (patchy signal); many mean we've lost the connection.
      if (++misses >= 5) throw new ScanError('network', unreachable);
      continue;
    }
    misses = 0;
    const s = data as { status: string; result?: unknown; scans_left?: number; code?: string; message?: string };
    if (s.status === 'working') continue;
    if (s.status === 'done') return { [resultKey]: s.result, scans_left: s.scans_left ?? 0 };
    if (s.status === 'failed') throw new ScanError(s.code ?? 'ai_error', s.message ?? 'Something went wrong. Try again.');
    throw new ScanError('ai_error', 'Something went wrong. Try again.');
  }
  throw new ScanError('timeout', 'This is taking longer than usual. Try again in a few minutes.');
}

/** Reads a receipt photo with AI (see callAi). */
export function scanReceipt(path: string, tripId: string, currencyHint: string, requestId: string): Promise<{ receipt: ScannedReceipt; scans_left: number }> {
  return callAi('scan-receipt', { path, trip_id: tripId, currency_hint: currencyHint }, 'receipt', requestId, 'Could not reach receipt reading. You can type the items in.');
}

// ---------------------------------------------------------------- balances

export async function listShareRows(tripId: string): Promise<ShareRow[]> {
  const [rows, payers] = await Promise.all([
    supabase
      .from('bill_shares')
      .select('bill_id, user_id, amount_base_minor, bill:bills!inner(trip_id, paid_by, title)')
      .eq('bill.trip_id', tripId)
      .then(check),
    supabase
      .from('bill_payers')
      .select('bill_id, user_id, amount_base_minor, bill:bills!inner(trip_id)')
      .eq('bill.trip_id', tripId)
      .then(check),
  ]);
  const shareRows = (rows as unknown as { bill_id: string; user_id: string; amount_base_minor: number; bill: { paid_by: string; title: string } }[]).map((r) => ({
    billId: r.bill_id,
    billTitle: r.bill.title,
    paidBy: r.bill.paid_by,
    userId: r.user_id,
    amountBaseMinor: r.amount_base_minor,
  }));
  return expandForPayers(shareRows, payers as unknown as { bill_id: string; user_id: string; amount_base_minor: number }[]);
}

export async function listSettlements(tripId: string): Promise<Settlement[]> {
  return check(
    await supabase.from('settlements').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }),
  ) as Settlement[];
}

export function toSettlementRows(s: Settlement[]): SettlementRow[] {
  return s.map((x) => ({
    id: x.id,
    fromUser: x.from_user,
    toUser: x.to_user,
    amountBaseMinor: x.amount_base_minor,
    status: x.status,
  }));
}

export async function markPaid(input: {
  trip_id: string;
  to_user: string;
  amount_base_minor: number;
  method?: string | null;
  note?: string | null;
}): Promise<void> {
  check(await supabase.from('settlements').insert(input));
}

/** The person who was owed records money they received (cash, transfer...). */
export async function recordPaymentReceived(input: {
  trip_id: string;
  from_user: string;
  amount_base_minor: number;
  method?: string | null;
  note?: string | null;
}): Promise<void> {
  check(
    await supabase.rpc('record_payment_received', {
      p_trip: input.trip_id,
      p_from: input.from_user,
      p_amount: input.amount_base_minor,
      p_method: input.method ?? null,
      p_note: input.note ?? null,
    }),
  );
}

export async function respondToSettlement(id: string, status: 'confirmed' | 'disputed'): Promise<void> {
  check(await supabase.rpc('respond_to_settlement', { p_settlement: id, p_status: status }));
}

export async function undoSettlement(id: string): Promise<void> {
  check(await supabase.from('settlements').delete().eq('id', id));
}

// ---------------------------------------------------------------- notifications

export async function listNotifications(): Promise<AppNotification[]> {
  return check(
    await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100),
  ) as AppNotification[];
}

export async function markAllNotificationsRead(): Promise<void> {
  check(await supabase.rpc('mark_notifications_read'));
}

export async function savePushToken(token: string): Promise<void> {
  const user_id = await uid();
  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
  check(
    await supabase
      .from('push_tokens')
      .upsert({ token, user_id, platform, updated_at: new Date().toISOString() }, { onConflict: 'token' }),
  );
}

export async function removePushToken(token: string): Promise<void> {
  check(await supabase.from('push_tokens').delete().eq('token', token));
}

// ---------------------------------------------------------------- places

export async function listPlaces(tripId: string): Promise<Place[]> {
  return check(
    await supabase.from('trip_places').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }),
  ) as Place[];
}

export async function addPlace(input: {
  trip_id: string;
  kind: PlaceKind;
  name: string;
  note?: string | null;
  lat: number;
  lng: number;
  radius_m?: number;
  alerts?: boolean;
  photo_path?: string | null;
}): Promise<Place> {
  const me = await uid();
  return check(await supabase.from('trip_places').insert({ ...input, created_by: me }).select('*').single()) as Place;
}

export async function updatePlace(
  id: string,
  patch: Partial<Pick<Place, 'kind' | 'name' | 'note' | 'radius_m' | 'alerts' | 'photo_path'>>,
): Promise<void> {
  check(await supabase.from('trip_places').update(patch).eq('id', id));
}

export async function deletePlace(id: string): Promise<void> {
  check(await supabase.from('trip_places').delete().eq('id', id));
}

// ---------------------------------------------------------------- activity feed

const FEED_SELECT =
  '*, author:profiles(display_name, avatar_url), post_photos(path, position), post_reactions(user_id, emoji), post_comments(count)';
export const FEED_PAGE = 20;

/** One page of a trip's feed, newest first; pass the oldest time seen to get the next page. */
export async function listFeed(tripId: string, before?: string): Promise<FeedPost[]> {
  let q = supabase.from('trip_posts').select(FEED_SELECT).eq('trip_id', tripId).order('created_at', { ascending: false }).limit(FEED_PAGE);
  if (before) q = q.lt('created_at', before);
  return check(await q) as FeedPost[];
}

/** Latest posts across all your trips (row-level security limits it to your trips). */
export async function listRecentPosts(limit = 6): Promise<FeedPost[]> {
  return check(
    await supabase.from('trip_posts').select(`${FEED_SELECT}, trip:trips(name)`).order('created_at', { ascending: false }).limit(limit),
  ) as FeedPost[];
}

export async function getPost(id: string): Promise<FeedPost | null> {
  return check(await supabase.from('trip_posts').select(FEED_SELECT).eq('id', id).maybeSingle()) as FeedPost | null;
}

export async function createPost(input: {
  tripId: string;
  kind: Exclude<PostKind, 'event'>;
  body?: string | null;
  photos?: string[];
  placeName?: string | null;
  lat?: number | null;
  lng?: number | null;
}): Promise<string> {
  return check(
    await supabase.rpc('create_post', {
      p_trip: input.tripId,
      p_kind: input.kind,
      p_body: input.body ?? null,
      p_photos: input.photos ?? [],
      p_place_name: input.placeName ?? null,
      p_lat: input.lat ?? null,
      p_lng: input.lng ?? null,
    }),
  ) as string;
}

export async function deletePost(id: string): Promise<void> {
  check(await supabase.from('trip_posts').delete().eq('id', id));
}

export async function toggleReaction(postId: string, emoji: string): Promise<boolean> {
  return check(await supabase.rpc('toggle_reaction', { p_post: postId, p_emoji: emoji })) as boolean;
}

export async function listPostComments(postId: string): Promise<PostComment[]> {
  return check(await supabase.from('post_comments').select('*').eq('post_id', postId).order('created_at')) as PostComment[];
}

export async function addPostComment(tripId: string, postId: string, body: string): Promise<void> {
  check(await supabase.from('post_comments').insert({ trip_id: tripId, post_id: postId, body }));
}

export async function deletePostComment(id: string): Promise<void> {
  check(await supabase.from('post_comments').delete().eq('id', id));
}

export async function updateNotificationPrefs(userId: string, prefs: NotificationPrefs): Promise<void> {
  check(await supabase.from('profiles').update({ notification_prefs: prefs }).eq('id', userId));
}

// ---------------------------------------------------------------- bucket list and polls

export type SuggestionInput = Pick<
  Suggestion,
  'category' | 'name' | 'description' | 'address' | 'lat' | 'lng' | 'photo_path' | 'cost_minor' | 'cost_currency' | 'preferred_day'
>;

export async function listSuggestions(tripId: string): Promise<Suggestion[]> {
  return check(
    await supabase.from('trip_suggestions').select('*, suggestion_votes(user_id)').eq('trip_id', tripId).order('created_at', { ascending: false }),
  ) as Suggestion[];
}

export async function addSuggestion(tripId: string, input: SuggestionInput): Promise<void> {
  check(await supabase.from('trip_suggestions').insert({ trip_id: tripId, ...input }));
}

export async function deleteSuggestion(id: string): Promise<void> {
  check(await supabase.from('trip_suggestions').delete().eq('id', id));
}

export async function toggleSuggestionVote(id: string): Promise<boolean> {
  return check(await supabase.rpc('toggle_suggestion_vote', { p_suggestion: id })) as boolean;
}

/** Adds the suggestion to the plan (once; pressing again returns the same stop). */
export async function addSuggestionToPlan(id: string, day?: string | null, startsAt?: string | null): Promise<string> {
  return check(await supabase.rpc('add_suggestion_to_plan', { p_suggestion: id, p_day: day ?? null, p_starts_at: startsAt ?? null })) as string;
}

export async function listPolls(tripId: string): Promise<Poll[]> {
  return check(
    await supabase
      .from('trip_polls')
      // Named: poll_votes also links polls to options, so the plain name is ambiguous.
      .select('*, poll_options!poll_options_poll_id_fkey(id, label, position, suggestion_id, itinerary_item_id, lat, lng), poll_votes(user_id, option_id, rank)')
      .eq('trip_id', tripId)
      .order('created_at', { ascending: false }),
  ) as Poll[];
}

export async function createPoll(
  tripId: string,
  question: string,
  options: string[],
  closesAt: string | null,
  allowChange: boolean,
  multiple = false,
): Promise<string> {
  const id = check(
    await supabase.rpc('create_poll', {
      p_trip: tripId,
      p_question: question,
      p_options: options,
      p_closes_at: closesAt,
      p_allow_change: allowChange,
      p_multiple: multiple,
    }),
  ) as string;
  trackFeature('poll_created');
  return id;
}

/** A ranked poll: everyone puts the options in order. */
export async function createRankedPoll(tripId: string, question: string, options: string[], closesAt: string | null, allowChange: boolean): Promise<string> {
  return check(
    await supabase.rpc('create_ranked_poll', { p_trip: tripId, p_question: question, p_options: options, p_closes_at: closesAt, p_allow_change: allowChange }),
  ) as string;
}

export async function createRankedPollFromIdeas(tripId: string, question: string, suggestionIds: string[], closesAt: string | null, allowChange: boolean): Promise<string> {
  return check(
    await supabase.rpc('create_ranked_poll_from_ideas', { p_trip: tripId, p_question: question, p_suggestions: suggestionIds, p_closes_at: closesAt, p_allow_change: allowChange }),
  ) as string;
}

/** A ranked "Where to?" poll of 2–8 places (with their map points when picked from search). */
export async function createDestinationPoll(
  tripId: string,
  question: string,
  places: { label: string; lat: number | null; lng: number | null }[],
  closesAt: string | null,
  allowChange: boolean,
  rule: CountRule = 'points',
): Promise<string> {
  const id = check(
    await supabase.rpc('create_destination_poll', {
      p_trip: tripId,
      p_question: question,
      p_places: places.map((p) => (p.lat != null && p.lng != null ? { label: p.label, lat: p.lat, lng: p.lng } : { label: p.label })),
      p_closes_at: closesAt,
      p_allow_change: allowChange,
      p_rule: rule,
    }),
  ) as string;
  trackFeature('poll_created');
  return id;
}

/** Everyone's estimates for the places in this trip's "Where to?" polls. */
export async function listDestinationEstimates(tripId: string): Promise<DestinationEstimate[]> {
  const rows = check(
    await supabase
      .from('destination_estimates')
      .select('option_id, user_id, currency, travel_minor, night_minor, day_minor, travel_hours, note, updated_at')
      .eq('trip_id', tripId),
  ) as DestinationEstimate[];
  // bigint and numeric arrive as strings from some drivers: numbers here.
  const num = (v: unknown) => (v == null ? null : Number(v));
  return rows.map((r) => ({ ...r, travel_minor: num(r.travel_minor), night_minor: num(r.night_minor), day_minor: num(r.day_minor), travel_hours: num(r.travel_hours) }));
}

/** Your estimates for one place, per person in the trip's currency (all empty removes them). */
export async function setDestinationEstimate(
  optionId: string,
  e: { travel: number | null; night: number | null; day: number | null; hours: number | null; note: string | null },
): Promise<void> {
  check(
    await supabase.rpc('set_destination_estimate', { p_option: optionId, p_travel: e.travel, p_night: e.night, p_day: e.day, p_hours: e.hours, p_note: e.note }),
  );
}

/** Your order for a ranked poll, first choice first (empty takes it back). */
export async function rankPoll(pollId: string, optionIds: string[]): Promise<void> {
  check(await supabase.rpc('rank_poll', { p_poll: pollId, p_options: optionIds }));
}

/** A poll whose options are bucket-list ideas (2–8). */
export async function createPollFromIdeas(
  tripId: string,
  question: string,
  suggestionIds: string[],
  closesAt: string | null,
  allowChange: boolean,
  multiple: boolean,
): Promise<string> {
  return check(
    await supabase.rpc('create_poll_from_ideas', {
      p_trip: tripId,
      p_question: question,
      p_suggestions: suggestionIds,
      p_closes_at: closesAt,
      p_allow_change: allowChange,
      p_multiple: multiple,
    }),
  ) as string;
}

/** Put a poll option (usually the winner) into the plan, once. Returns the stop's id. */
export async function addPollOptionToPlan(optionId: string, day: string | null): Promise<string> {
  return check(await supabase.rpc('add_poll_option_to_plan', { p_option: optionId, p_day: day })) as string;
}

// ---------------------------------------------------------------- finding dates

export async function listAvailability(tripId: string): Promise<Availability[]> {
  return check(await supabase.from('trip_availability').select('user_id, day, status').eq('trip_id', tripId)) as Availability[];
}

/** The organizer opens the days to choose from (or closes them with nulls). */
export async function setDateWindow(tripId: string, start: string | null, end: string | null, length: number | null): Promise<void> {
  check(await supabase.rpc('set_date_window', { p_trip: tripId, p_start: start, p_end: end, p_length: length }));
}

export async function setMyAvailability(tripId: string, yes: string[], maybe: string[]): Promise<void> {
  check(await supabase.rpc('set_my_availability', { p_trip: tripId, p_yes: yes, p_maybe: maybe }));
}

/** Nudges everyone who hasn't answered; returns how many. */
export async function remindAvailability(tripId: string): Promise<number> {
  return check(await supabase.rpc('remind_availability', { p_trip: tripId })) as number;
}

/** Edit an open poll (whoever started it, or the organizer). Options left out are removed with their votes. */
export async function updatePoll(
  pollId: string,
  input: { question: string; options: { id?: string | null; label: string }[]; closesAt: string | null; allowChange: boolean; multiple: boolean },
): Promise<void> {
  check(
    await supabase.rpc('update_poll', {
      p_poll: pollId,
      p_question: input.question,
      p_options: input.options.map((o) => ({ id: o.id ?? null, label: o.label })),
      p_closes_at: input.closesAt,
      p_allow_change: input.allowChange,
      p_multiple: input.multiple,
    }),
  );
}

export async function votePoll(pollId: string, optionId: string | null): Promise<void> {
  check(await supabase.rpc('vote_poll', { p_poll: pollId, p_option: optionId }));
}

export async function closePoll(pollId: string): Promise<void> {
  check(await supabase.rpc('close_poll', { p_poll: pollId }));
}

export async function deletePoll(pollId: string): Promise<void> {
  check(await supabase.from('trip_polls').delete().eq('id', pollId));
}

// ---------------------------------------------------------------- passport

/** Badges this person has earned (yours always; others' only if they share them with you). */
export async function getAchievements(userId: string): Promise<{ key: string; earned_at: string }[]> {
  return check(await supabase.rpc('user_achievements', { p_user: userId })) as { key: string; earned_at: string }[];
}

export async function setShowAchievements(userId: string, show: boolean): Promise<void> {
  check(await supabase.from('profiles').update({ show_achievements: show }).eq('id', userId));
}

// ---------------------------------------------------------------- getting ready

/** Your packing list and the group's tasks (row-level security keeps others' packing private). */
export async function listTasks(tripId: string): Promise<TripTask[]> {
  return check(await supabase.from('trip_tasks').select('*').eq('trip_id', tripId).order('created_at')) as TripTask[];
}

export async function addTasks(tripId: string, kind: TripTask['kind'], titles: string[], assigneeId?: string | null): Promise<void> {
  check(await supabase.from('trip_tasks').insert(titles.map((title) => ({ trip_id: tripId, kind, title, assignee_id: assigneeId ?? null }))));
}

export async function setTaskDone(id: string, done: boolean): Promise<void> {
  check(await supabase.from('trip_tasks').update({ done }).eq('id', id));
}

export async function deleteTask(id: string): Promise<void> {
  check(await supabase.from('trip_tasks').delete().eq('id', id));
}

export async function listChallenges(tripId: string): Promise<Challenge[]> {
  return check(
    await supabase.from('trip_challenges').select('*, challenge_entries(post_id, user_id)').eq('trip_id', tripId).order('created_at', { ascending: false }),
  ) as Challenge[];
}

export async function createChallenge(tripId: string, title: string, description: string | null, emoji: string): Promise<string> {
  return check(await supabase.rpc('create_challenge', { p_trip: tripId, p_title: title, p_description: description, p_emoji: emoji })) as string;
}

export async function enterChallenge(challengeId: string, postId: string): Promise<void> {
  check(await supabase.rpc('enter_challenge', { p_challenge: challengeId, p_post: postId }));
}

// ---------------------------------------------------------------- itinerary

export type ItineraryInput = Pick<
  ItineraryItem,
  'day' | 'title' | 'starts_at' | 'ends_at' | 'place_name' | 'address' | 'lat' | 'lng' | 'notes' | 'kind' | 'cost_minor' | 'cost_currency' | 'url'
>;

export async function listItinerary(tripId: string): Promise<ItineraryItem[]> {
  return check(
    await supabase
      .from('itinerary_items')
      .select('*')
      .eq('trip_id', tripId)
      .order('day')
      .order('position')
      .order('created_at'),
  ) as ItineraryItem[];
}

export async function listRsvps(tripId: string): Promise<ItineraryRsvp[]> {
  return check(await supabase.from('itinerary_rsvps').select('item_id, user_id, status').eq('trip_id', tripId)) as ItineraryRsvp[];
}

/** Adds a stop saved offline; a second send with the same client id does nothing. */
export async function addItineraryItemOnce(tripId: string, input: ItineraryInput, clientId: string): Promise<void> {
  check(await supabase.from('itinerary_items').upsert({ trip_id: tripId, ...input, client_id: clientId }, { onConflict: 'client_id', ignoreDuplicates: true }));
}

export async function addItineraryItem(tripId: string, input: ItineraryInput): Promise<ItineraryItem> {
  const item = check(await supabase.from('itinerary_items').insert({ trip_id: tripId, ...input }).select('*').single()) as ItineraryItem;
  trackFeature('stop_added');
  return item;
}

export async function updateItineraryItem(id: string, input: Partial<ItineraryInput>): Promise<void> {
  check(await supabase.from('itinerary_items').update(input).eq('id', id));
}

export async function deleteItineraryItem(id: string): Promise<void> {
  check(await supabase.from('itinerary_items').delete().eq('id', id));
}

export async function moveItineraryItem(id: string, up: boolean): Promise<void> {
  check(await supabase.rpc('move_itinerary_item', { p_item: id, p_up: up }));
}

/** Save a new order for one day's stops (every stop of that day, each once). */
export async function reorderItineraryDay(tripId: string, day: string, itemIds: string[]): Promise<void> {
  check(await supabase.rpc('reorder_itinerary_day', { p_trip: tripId, p_day: day, p_items: itemIds }));
}

export async function setRsvp(itemId: string, status: RsvpStatus | null): Promise<void> {
  check(await supabase.rpc('set_itinerary_rsvp', { p_item: itemId, p_status: status }));
}

export async function listItineraryComments(itemId: string): Promise<ItineraryComment[]> {
  return check(
    await supabase.from('itinerary_comments').select('*').eq('item_id', itemId).order('created_at'),
  ) as ItineraryComment[];
}

export async function addItineraryComment(tripId: string, itemId: string, body: string): Promise<void> {
  check(await supabase.from('itinerary_comments').insert({ trip_id: tripId, item_id: itemId, body }));
}

export async function deleteItineraryComment(id: string): Promise<void> {
  check(await supabase.from('itinerary_comments').delete().eq('id', id));
}

/** Upload a photo (already resized to JPEG) for a place or memory into the trip's folder. */
export async function uploadTripPhoto(tripId: string, localUri: string): Promise<string> {
  const path = `${tripId}/${randomId()}.jpg`;
  const body = await (await fetch(localUri)).arrayBuffer();
  check(await supabase.storage.from('trip-photos').upload(path, body, { contentType: 'image/jpeg', upsert: false }));
  return path;
}

/** Every photo on the trip you can see: feed posts, scrapbook memories and pinned places, with their day and who added them. */
export async function listAlbumPhotos(tripId: string): Promise<AlbumPhoto[]> {
  const [posts, memories, places] = await Promise.all([
    supabase.from('post_photos').select('path, position, post:trip_posts!inner(created_at, author_id)').eq('trip_id', tripId).then(check),
    supabase.from('trip_memories').select('photo_paths, happened_on, created_by, created_at').eq('trip_id', tripId).then(check),
    supabase.from('trip_places').select('photo_path, created_by, created_at').eq('trip_id', tripId).not('photo_path', 'is', null).then(check),
  ]);
  const out: AlbumPhoto[] = [];
  for (const r of posts as unknown as { path: string; position: number; post: { created_at: string; author_id: string | null } }[]) {
    out.push({ path: r.path, day: r.post.created_at.slice(0, 10), by: r.post.author_id, order: Date.parse(r.post.created_at) + r.position });
  }
  for (const m of memories as unknown as { photo_paths: string[]; happened_on: string; created_by: string; created_at: string }[]) {
    m.photo_paths.forEach((path, i) => out.push({ path, day: m.happened_on, by: m.created_by, order: Date.parse(m.created_at) + i }));
  }
  for (const p of places as unknown as { photo_path: string; created_by: string; created_at: string }[]) {
    out.push({ path: p.photo_path, day: p.created_at.slice(0, 10), by: p.created_by, order: Date.parse(p.created_at) });
  }
  return out;
}

/** One trip photo's bytes (storage checks you're on the trip). */
export async function downloadTripPhoto(path: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from('trip-photos').download(path);
  if (error || !data) throw error ?? new Error('Couldn’t download a photo.');
  return new Uint8Array(await data.arrayBuffer());
}

export async function tripPhotoUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('trip-photos').createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ?? null;
}

// ---------------------------------------------------------------- cash kitty

export async function listKitties(tripId: string): Promise<Kitty[]> {
  return check(
    await supabase.from('trip_kitties').select('*').eq('trip_id', tripId).order('created_at', { ascending: true }),
  ) as Kitty[];
}

export async function listKittyOwnCash(tripId: string): Promise<KittyOwnCash[]> {
  const rows = check(
    await supabase.from('kitty_own_cash').select('*, kitty:trip_kitties!inner(trip_id)').eq('kitty.trip_id', tripId),
  ) as (KittyOwnCash & { kitty?: unknown })[];
  return rows.map(({ kitty: _k, ...r }) => r);
}

export async function createKitty(tripId: string, name: string, holderId: string): Promise<string> {
  return check(await supabase.rpc('create_kitty', { p_trip: tripId, p_name: name, p_holder: holderId })) as string;
}

/** `clientId` makes a retry safe: the same id is only ever recorded once. */
export async function kittyAddCash(kittyId: string, fromUser: string, amountBaseMinor: number, clientId: string, note?: string): Promise<void> {
  check(
    await supabase.rpc('kitty_add_cash', {
      p_kitty: kittyId,
      p_from: fromUser,
      p_amount: amountBaseMinor,
      p_note: note ?? null,
      p_client_id: clientId,
    }),
  );
}

export async function kittyHandover(kittyId: string, toUser: string): Promise<void> {
  check(await supabase.rpc('kitty_handover', { p_kitty: kittyId, p_to: toUser }));
}

/** `clientId` makes a retry safe: the same id is only ever recorded once. */
export async function kittyPayout(kittyId: string, toUser: string, amountBaseMinor: number, clientId: string, note?: string): Promise<void> {
  check(
    await supabase.rpc('kitty_payout', {
      p_kitty: kittyId,
      p_to: toUser,
      p_amount: amountBaseMinor,
      p_note: note ?? null,
      p_client_id: clientId,
    }),
  );
}

export async function closeKitty(kittyId: string): Promise<void> {
  check(await supabase.rpc('close_kitty', { p_kitty: kittyId }));
}

// ---------------------------------------------------------------- where everyone sleeps

export async function listStays(tripId: string): Promise<StaysData> {
  const [stays, rooms, guests] = await Promise.all([
    supabase.from('trip_stays').select('*').eq('trip_id', tripId).order('check_in', { nullsFirst: false }).order('created_at'),
    supabase.from('trip_rooms').select('*').eq('trip_id', tripId).order('position'),
    supabase.from('trip_room_guests').select('stay_id, room_id, user_id, assigned_by').eq('trip_id', tripId),
  ]);
  return {
    stays: check(stays) as Stay[],
    rooms: (check(rooms) as Room[]).map((r) => ({ ...r, size_weight: Number(r.size_weight) })),
    guests: check(guests) as StaysData['guests'],
  };
}

export type StayInput = {
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  check_in: string | null;
  check_out: string | null;
  self_pick: boolean;
};

export async function createStay(tripId: string, input: StayInput): Promise<string> {
  return (check(await supabase.from('trip_stays').insert({ trip_id: tripId, ...input }).select('id').single()) as { id: string }).id;
}

export async function updateStay(stayId: string, input: Partial<StayInput> & { bill_id?: string | null }): Promise<void> {
  check(await supabase.from('trip_stays').update(input).eq('id', stayId));
}

export async function deleteStay(stayId: string): Promise<void> {
  check(await supabase.from('trip_stays').delete().eq('id', stayId));
}

export type RoomInput = { name: string; beds: number; size_weight: number; position: number };

export async function addRoom(stayId: string, input: RoomInput): Promise<void> {
  check(await supabase.from('trip_rooms').insert({ stay_id: stayId, ...input }));
}

export async function updateRoom(roomId: string, input: Partial<RoomInput>): Promise<void> {
  check(await supabase.from('trip_rooms').update(input).eq('id', roomId));
}

export async function deleteRoom(roomId: string): Promise<void> {
  check(await supabase.from('trip_rooms').delete().eq('id', roomId));
}

/** Put someone (yourself when userId is left out) in a room; moves them out of their old one. */
export async function pickBed(roomId: string, userId?: string): Promise<void> {
  check(await supabase.rpc('pick_bed', { p_room: roomId, p_user: userId ?? null }));
}

export async function leaveBed(stayId: string, userId?: string): Promise<void> {
  check(await supabase.rpc('leave_bed', { p_stay: stayId, p_user: userId ?? null }));
}

// ---------------------------------------------------------------- bookings and documents

export async function listBookings(tripId: string): Promise<Booking[]> {
  return check(await supabase.from('trip_bookings').select('*').eq('trip_id', tripId)) as Booking[];
}

export type BookingInput = Pick<
  Booking,
  'kind' | 'title' | 'provider' | 'reference' | 'start_day' | 'start_time' | 'end_day' | 'end_time' | 'from_place' | 'to_place' | 'address' | 'lat' | 'lng' | 'notes' | 'traveller_ids' | 'private' | 'cancel_by'
> & {
  /** false marks a booking read from an email as checked. */
  needs_review?: false;
};

/** Adds a booking, or saves changes to one (bookingId). Returns its id. */
export async function saveBooking(tripId: string, bookingId: string | null, input: BookingInput): Promise<string> {
  if (bookingId) {
    check(await supabase.from('trip_bookings').update(input).eq('id', bookingId));
    return bookingId;
  }
  return (check(await supabase.from('trip_bookings').insert({ trip_id: tripId, ...input }).select('id').single()) as { id: string }).id;
}

export async function deleteBooking(bookingId: string): Promise<void> {
  check(await supabase.from('trip_bookings').delete().eq('id', bookingId));
}

/** Shows your private booking (say, one added from an email) and its files to everyone on the trip. */
export async function shareBooking(bookingId: string): Promise<void> {
  check(await supabase.from('trip_bookings').update({ private: false }).eq('id', bookingId));
  check(await supabase.from('trip_documents').update({ private: false }).eq('booking_id', bookingId));
}

/** Your private token for forwarding booking emails to this trip, made on first use. */
export async function myTripInbox(tripId: string): Promise<string> {
  return check(await supabase.rpc('my_trip_inbox', { p_trip: tripId })) as string;
}

/** A new token: the old address stops working. */
export async function resetTripInbox(tripId: string): Promise<string> {
  return check(await supabase.rpc('reset_trip_inbox', { p_trip: tripId })) as string;
}

/** Puts a booking into the plan, once. Returns the stop's id. */
export async function addBookingToPlan(bookingId: string): Promise<string> {
  return check(await supabase.rpc('add_booking_to_plan', { p_booking: bookingId })) as string;
}

export async function listDocuments(tripId: string): Promise<TripDocument[]> {
  return check(await supabase.from('trip_documents').select('*').eq('trip_id', tripId).order('created_at', { ascending: false })) as TripDocument[];
}

/** Uploads a PDF or image into the trip's private documents and records it. */
export async function uploadDocument(
  tripId: string,
  file: { name: string; mime: string; bytes: ArrayBuffer },
  opts: { name: string; bookingId?: string | null; private?: boolean; category?: DocumentCategory; expiresOn?: string | null },
): Promise<TripDocument> {
  const path = `${tripId}/${randomId()}.${extensionFor(file.mime)}`;
  check(await supabase.storage.from('trip-docs').upload(path, file.bytes, { contentType: file.mime, upsert: false }));
  const res = await supabase
    .from('trip_documents')
    .insert({
      trip_id: tripId,
      booking_id: opts.bookingId ?? null,
      name: opts.name,
      path,
      mime: file.mime,
      size_bytes: file.bytes.byteLength,
      private: !!opts.private,
      ...(opts.category ? { category: opts.category } : {}),
      ...(opts.expiresOn ? { expires_on: opts.expiresOn } : {}),
    })
    .select('*')
    .single();
  if (res.error) {
    await supabase.storage.from('trip-docs').remove([path]);
    throw res.error;
  }
  return res.data as TripDocument;
}

export async function updateDocument(
  docId: string,
  input: { name?: string; booking_id?: string | null; private?: boolean; category?: DocumentCategory; expires_on?: string | null },
): Promise<void> {
  check(await supabase.from('trip_documents').update(input).eq('id', docId));
}

/** Removes the file, then the record. */
export async function deleteDocument(doc: Pick<TripDocument, 'id' | 'path'>): Promise<void> {
  check(await supabase.storage.from('trip-docs').remove([doc.path]));
  check(await supabase.from('trip_documents').delete().eq('id', doc.id));
}

/** A link to a private document that works for 10 minutes. */
export async function documentUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('trip-docs').createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ?? null;
}

/** Read a booking confirmation (PDF or image already in the trip's documents) with AI (see callAi). */
export function readBooking(tripId: string, path: string, context: string, requestId: string): Promise<{ booking: ReadBooking; scans_left: number }> {
  return callAi('read-booking', { path, trip_id: tripId, context }, 'booking', requestId, 'Could not reach booking reading. You can type it in.');
}

/** Someone who is owed money nudges everyone who owes (once a day per trip). Returns how many. */
export async function remindToSettle(tripId: string): Promise<number> {
  return check(await supabase.rpc('remind_to_settle', { p_trip: tripId })) as number;
}

export type DraftStop = { title: string; starts_at: string | null; ends_at: string | null; place_name: string | null; notes: string | null; suggestion_id: string | null };
export type PlanDraft = { days: { day: string; stops: DraftStop[] }[]; notes: string | null };

/** A first-draft plan for the trip's days, to review before adding (see callAi). */
export function draftPlan(tripId: string, pace: 'relaxed' | 'balanced' | 'packed', notes: string, requestId: string): Promise<{ draft: PlanDraft; scans_left: number }> {
  return callAi('plan-draft', { trip_id: tripId, pace, notes }, 'draft', requestId, 'Could not reach plan drafting. Check your connection.');
}

/** A stop the AI suggests (not booked, not in the plan until someone adds it). */
export type TripSuggestion = { day: string; title: string; starts_at: string | null; ends_at: string | null; place_name: string | null; why: string | null };
/** The AI's answer about the trip, as of `as_of` (when the trip was read). */
export type TripAnswer = { answer: string; suggestions: TripSuggestion[]; as_of: string };

/** Asks about the trip (supabase/functions/trip-copilot; see callAi). Nothing is changed: suggestions are added only if someone chooses to. */
export function askTrip(tripId: string, question: string, requestId: string): Promise<{ answer: TripAnswer; scans_left: number }> {
  return callAi('trip-copilot', { trip_id: tripId, question }, 'answer', requestId, 'Could not reach the AI. Check your connection.');
}

// ---------------------------------------------------------------- templates

export async function listTemplates(): Promise<TripTemplate[]> {
  return check(await supabase.from('trip_templates').select('*').order('created_at', { ascending: false })) as TripTemplate[];
}

/** Saves the trip's plan, ideas, group tasks and your packing list as a private template. */
export async function saveTripAsTemplate(tripId: string, name: string): Promise<string> {
  return check(await supabase.rpc('save_trip_as_template', { p_trip: tripId, p_name: name })) as string;
}

/** A new trip you organize, from one of your templates, starting on startsOn. */
export async function startTripFromTemplate(templateId: string, name: string, startsOn: string): Promise<string> {
  return check(await supabase.rpc('start_trip_from_template', { p_template: templateId, p_name: name, p_starts_on: startsOn })) as string;
}

export async function deleteTemplate(id: string): Promise<void> {
  check(await supabase.from('trip_templates').delete().eq('id', id));
}

// ---------------------------------------------------------------- invite friends

// ---------------------------------------------------------------- calendar

/** Your private calendar link's token (made on first use). */
export async function myCalendarLink(): Promise<string> {
  return check(await supabase.rpc('my_calendar_link')) as string;
}

/** A new token: the old link stops working. */
export async function resetCalendarLink(): Promise<string> {
  return check(await supabase.rpc('reset_calendar_link')) as string;
}

// ---------------------------------------------------------------- feedback and admin

/**
 * Sends feedback from the signed-in person. A screenshot (already resized to
 * JPEG) goes into their own folder of the private "feedback" bucket first, and
 * is removed again if the message can't be saved.
 */
export async function sendFeedback(input: {
  message: string;
  screen: string | null;
  appVersion: string | null;
  platform: FeedbackItem['platform'];
  screenshotUri?: string | null;
}): Promise<void> {
  let path: string | null = null;
  if (input.screenshotUri) {
    path = `${await uid()}/${randomId()}.jpg`;
    const body = await (await fetch(input.screenshotUri)).arrayBuffer();
    check(await supabase.storage.from('feedback').upload(path, body, { contentType: 'image/jpeg', upsert: false }));
  }
  const { error } = await supabase.from('feedback').insert({
    message: input.message.trim(),
    screen: input.screen,
    app_version: input.appVersion,
    platform: input.platform,
    screenshot_path: path,
  });
  if (error) {
    if (path) await supabase.storage.from('feedback').remove([path]);
    throw error;
  }
  trackFeature('feedback_sent');
}

export async function isAppAdmin(): Promise<boolean> {
  return (check(await supabase.rpc('is_app_admin')) as boolean | null) === true;
}

export async function adminOverview(): Promise<AdminOverview> {
  return check(await supabase.rpc('admin_overview')) as AdminOverview;
}

/** The newest feedback first; pass the last one's created_at for the next page. */
export async function adminFeedback(before: string | null = null, limit = 30): Promise<FeedbackItem[]> {
  return (check(await supabase.rpc('admin_feedback', { p_before: before, p_limit: limit })) as FeedbackItem[] | null) ?? [];
}

export async function feedbackScreenshotUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from('feedback').createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ?? null;
}

export async function myReferralCode(): Promise<string> {
  return check(await supabase.rpc('my_referral_code')) as string;
}

/** Use a friend's invite code (new accounts, once). 'linked', 'rewarded' or 'already'. */
export async function claimReferral(code: string): Promise<'linked' | 'rewarded' | 'already'> {
  return check(await supabase.rpc('claim_referral', { p_code: code })) as 'linked' | 'rewarded' | 'already';
}

// ---------------------------------------------------------------- Trip Fun

/** Which Trip Fun features are on, and which need Pro. */
export async function listFunCatalogue(): Promise<FunFeature[]> {
  return check(await supabase.from('trip_feature_catalog').select('feature_key, title, enabled, minimum_plan')) as FunFeature[];
}

/** Food finds, songs and (when allowed) missions or older checklist items, newest first. */
export async function listFunEntries(tripId: string): Promise<FunEntry[]> {
  return check(await supabase.from('trip_fun_entries').select('*').eq('trip_id', tripId).order('created_at', { ascending: false })) as FunEntry[];
}

export async function listFunVotes(tripId: string): Promise<FunVote[]> {
  return check(await supabase.from('trip_fun_votes').select('*').eq('trip_id', tripId)) as FunVote[];
}

export async function addFunEntry(
  tripId: string,
  me: string,
  input: {
    kind: Exclude<FunKind, 'scavenger'>;
    title: string;
    details?: string;
    food_kind?: FoodKind | null;
    place_name?: string | null;
    photo_path?: string | null;
    link_url?: string | null;
    assigned_to?: string | null;
  },
): Promise<void> {
  check(
    await supabase.from('trip_fun_entries').insert({
      trip_id: tripId,
      created_by: me,
      kind: input.kind,
      title: input.title.trim(),
      details: (input.details ?? '').trim(),
      food_kind: input.kind === 'food' ? input.food_kind ?? 'dish' : null,
      place_name: input.kind === 'food' ? input.place_name?.trim() || null : null,
      photo_path: input.kind === 'food' ? input.photo_path ?? null : null,
      link_url: input.kind === 'soundtrack' ? input.link_url ?? null : null,
      assigned_to: input.kind === 'mission' ? input.assigned_to ?? null : null,
    }),
  );
}

/** Mark a mission or checklist item done (who and when are set by the server). */
export async function setFunEntryDone(id: string, done: boolean): Promise<void> {
  check(await supabase.from('trip_fun_entries').update({ is_complete: done }).eq('id', id));
}

export async function deleteFunEntry(id: string): Promise<void> {
  check(await supabase.from('trip_fun_entries').delete().eq('id', id));
}

/** Your vote for an award: a new vote, or a change of nominee. */
export async function voteAward(tripId: string, me: string, awardKey: string, nomineeId: string, existingVoteId?: string | null): Promise<void> {
  if (existingVoteId) check(await supabase.from('trip_fun_votes').update({ nominee_id: nomineeId }).eq('id', existingVoteId));
  else check(await supabase.from('trip_fun_votes').insert({ trip_id: tripId, award_key: awardKey, voter_id: me, nominee_id: nomineeId }));
}

export async function withdrawAwardVote(voteId: string): Promise<void> {
  check(await supabase.from('trip_fun_votes').delete().eq('id', voteId));
}

/** Every post in a trip, oldest first (for the scrapbook and timeline). */
export async function listTripPosts(tripId: string): Promise<FeedPost[]> {
  return check(await supabase.from('trip_posts').select(FEED_SELECT).eq('trip_id', tripId).order('created_at', { ascending: true }).limit(1000)) as FeedPost[];
}

/** Scrapbook memories, oldest day first. */
export async function listMemories(tripId: string): Promise<TripMemory[]> {
  return check(
    await supabase.from('trip_memories').select('*').eq('trip_id', tripId).order('happened_on', { ascending: true }).order('created_at', { ascending: true }),
  ) as TripMemory[];
}

export type MemoryInput = { caption: string; description: string | null; happened_on: string; photo_paths: string[] };

/** Add a memory, or (with an id) change your own. */
export async function saveMemory(tripId: string, input: MemoryInput, id?: string | null): Promise<void> {
  const row = { caption: input.caption.trim(), description: input.description?.trim() || null, happened_on: input.happened_on, photo_paths: input.photo_paths };
  if (id) check(await supabase.from('trip_memories').update(row).eq('id', id));
  else check(await supabase.from('trip_memories').insert({ trip_id: tripId, ...row }));
}

export async function deleteMemory(id: string): Promise<void> {
  check(await supabase.from('trip_memories').delete().eq('id', id));
}

/** Your passport stamps (only yours are ever returned), newest visit first. */
export async function listStamps(): Promise<PassportStamp[]> {
  return check(await supabase.from('passport_stamps').select('*').order('visited_on', { ascending: false }).order('created_at', { ascending: false })) as PassportStamp[];
}

export type StampInput = Pick<PassportStamp, 'place' | 'country' | 'country_code' | 'lat' | 'lng' | 'visited_on' | 'trip_id' | 'note'>;

export async function addStamp(input: StampInput): Promise<void> {
  const res = await supabase.from('passport_stamps').insert(input);
  if ((res.error as { code?: string } | null)?.code === '23505') throw new Error('That place is already in your passport for that day.');
  check(res);
}

export async function deleteStamp(id: string): Promise<void> {
  check(await supabase.from('passport_stamps').delete().eq('id', id));
}

// ---------------------------------------------------------------- destination photo

// Photos already shown for a trip this session, so "Find another photo" moves on.
const seenPlacePhotos = new Map<string, string[]>();

/**
 * Look up a famous photo of the trip's destination on Wikipedia and save it on
 * the trip (the organizer's device does this; members only show it).
 * `another`: skip the photos already shown. Returns what happened, so the
 * screen can say so. A network failure saves nothing, so it's tried again later.
 */
export async function refreshPlacePhoto(
  trip: Pick<Trip, 'id' | 'destination' | 'place_photo_page'>,
  opts: { another?: boolean } = {},
): Promise<'found' | 'none' | 'no-more' | 'offline'> {
  const destination = trip.destination?.trim() ?? '';
  const clear = { place_photo_url: null, place_photo_page: null, place_photo_credit: null };
  if (!destination) {
    check(await supabase.from('trips').update({ ...clear, place_photo_for: null }).eq('id', trip.id));
    return 'none';
  }
  const seen = opts.another ? [...(seenPlacePhotos.get(trip.id) ?? []), ...(trip.place_photo_page ? [trip.place_photo_page] : [])] : [];
  let photo;
  try {
    photo = await findPlacePhoto(destination, { exclude: seen });
  } catch {
    return 'offline';
  }
  if (!photo) {
    if (opts.another) {
      seenPlacePhotos.delete(trip.id);
      return 'no-more';
    }
    check(await supabase.from('trips').update({ ...clear, place_photo_for: destination }).eq('id', trip.id));
    return 'none';
  }
  seenPlacePhotos.set(trip.id, [...seen, photo.page]);
  check(
    await supabase
      .from('trips')
      .update({ place_photo_url: photo.url, place_photo_page: photo.page, place_photo_credit: photo.credit, place_photo_for: destination })
      .eq('id', trip.id),
  );
  return 'found';
}
