/**
 * MET Norway asks apps to name themselves and a way to reach them in the
 * User-Agent (their terms of service); the phone app can set it.
 */
import { APP_USER_AGENT } from '@/brand';

export function weatherHeaders(): Record<string, string> {
  return { 'User-Agent': APP_USER_AGENT };
}
