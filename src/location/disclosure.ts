/**
 * Google Play's "prominent disclosure" for background location: shown in the
 * app, accepted by the person, right before Android's "Allow all the time"
 * prompt. The same words go in the Play Console declaration
 * (docs/PLAY_BACKGROUND_LOCATION.md), so keep them in step.
 */
export const BACKGROUND_LOCATION_TITLE = 'Share your location while Tripley is closed?';

export const BACKGROUND_LOCATION_DISCLOSURE =
  'Tripley collects your location to show it to the friends on your trips and to tell them when you arrive at a saved place, ' +
  'even when the app is closed or not in use. Only people on your trips see it, and only while you share it. ' +
  'You can pause or stop sharing anytime from the trip map. On the next screen, choose "Allow all the time".';

export const BACKGROUND_LOCATION_ACCEPT = 'Continue';
