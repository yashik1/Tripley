/**
 * The app's name and identifiers, from brand.json at the repository root (the
 * one place to change them; scripts/rename.cjs does it and the wording).
 * EXPO_PUBLIC_APP_DOMAIN still overrides the domain per build.
 */
import brand from '../brand.json';

export const APP_NAME = brand.name;
export const APP_TAGLINE = brand.tagline;
/** The name in lowercase, for file names ("spasso-story.jpg"). */
export const APP_SLUG = brand.slug;
export const APP_DOMAIN = process.env.EXPO_PUBLIC_APP_DOMAIN || brand.domain;
/** How Spasso names itself to services that ask (MET Norway, Wikipedia). */
export const APP_USER_AGENT = `${brand.name}/1.0 (https://${APP_DOMAIN})`;
