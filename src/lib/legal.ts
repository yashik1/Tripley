/**
 * The Privacy Policy and Terms of Use shown at /privacy and /terms.
 *
 * Written to match what the app actually does. If you change how data is
 * collected, shared or kept, change this text in the same commit:
 * tests/unit/legal.test.ts checks the retention periods stated here against
 * the database migrations.
 *
 * The contact address comes from EXPO_PUBLIC_SUPPORT_EMAIL (set it on the
 * Railway `web` service, then redeploy). Until it is set, the pages point
 * people to what they can do themselves in the app.
 */
import { analyticsConfig } from './analytics-core';
import { parseDsn } from './crash';
import { FLIGHT_STATUS_ON } from './features';
import { inboxConfigured } from './inbox';

export const LEGAL_UPDATED = '2 December 2026';

// Crash reports and usage analytics are described only in builds that have
// them switched on (src/lib/crash-reporting.ts, src/lib/analytics.ts).
export const CRASH_REPORTS_ON = parseDsn(process.env.EXPO_PUBLIC_SENTRY_DSN) !== null;
const ANALYTICS = analyticsConfig(process.env.EXPO_PUBLIC_POSTHOG_KEY, process.env.EXPO_PUBLIC_POSTHOG_HOST);
export const ANALYTICS_ON = ANALYTICS !== null;
/** Forwarding booking emails is on when the build has an inbound address (Postmark). */
export const EMAIL_IMPORT_ON = inboxConfigured(process.env.EXPO_PUBLIC_INBOUND_ADDRESS ?? '');
const ANALYTICS_WHERE = ANALYTICS && /(^|\.)eu\./.test(new URL(ANALYTICS.host).hostname) ? ' (in the EU)' : '';

/** One paragraph (optionally with a bold lead-in) or a bulleted list. */
export type LegalBlock = { text: string; lead?: string } | { list: string[] };
export type LegalSection = { id: string; heading: string; blocks: LegalBlock[] };
export type LegalDoc = {
  kind: 'privacy' | 'terms' | 'deletion';
  title: string;
  /** "The short version", shown first. */
  summary: string[];
  sections: LegalSection[];
};

/** The public contact address, or null when it isn't set or isn't an email address. */
export function supportEmail(raw: string | undefined = process.env.EXPO_PUBLIC_SUPPORT_EMAIL): string | null {
  const value = (raw ?? '').trim();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? value : null;
}

/** How to reach us, or what to do until a contact address is published. */
export function contactBlocks(email: string | null): LegalBlock[] {
  if (email) {
    return [
      { text: `Email ${email} with any question about these documents, or to ask for a copy of your data or a correction. We reply within one month. You can delete your account yourself in the app, from Profile, then Delete account.` },
      { text: 'For a privacy request, write from the email address or phone number on your account if you can, so we can confirm it’s you. If you’re in India, this address is also our grievance contact under the DPDP Act.' },
    ];
  }
  return [
    { text: 'We’re setting up a contact address for privacy and support requests, and it will appear here.' },
    {
      text: 'Until then, you can see and change most of your data yourself in the app:',
    },
    {
      list: [
        'Open Profile to edit your name, payment details, notification settings and badge privacy.',
        'Delete your account yourself, at any time, from Profile, then Delete account.',
        'Stop location sharing at any time from the trip’s map, or share only for an hour or until tonight.',
        'Delete your own posts and comments, or leave a trip, from inside the trip.',
        'Sign out to remove the copy of your trips kept on this device.',
      ],
    },
  ];
}

// What deleting an account does: the Privacy Policy and the deletion page say the same.
const DELETED_WITH_ACCOUNT =
  'your sign-in details, name, payment details, posts, comments, photos, scrapbook memories, food finds, songs, award votes, passport stamps, documents, private bookings, packing lists, templates, invite code, feedback and location are deleted straight away. Trips nobody else is on are deleted too.';
const KEPT_AFTER_DELETION =
  'On shared trips, bills, payments and plans stay in the group’s records under the name “Former member”, so everyone’s balances still add up.';
const BACKUPS_KEPT = 'Copies in our nightly backups (the database, and the photos and files you uploaded) are deleted after 14 days.';

// ---------------------------------------------------------------- privacy

export const PRIVACY: LegalDoc = {
  kind: 'privacy',
  title: 'Privacy Policy',
  summary: [
    'We collect what Tripley needs to run your trips: your name, how you sign in, the trips you’re on and what you add to them.',
    'Your location is shared only with people on the same trip, only while the trip is on and you’re sharing. We keep only your latest position, never a history, and delete it after the trip ends.',
    'We don’t sell your data, show ads, or use third-party analytics or advertising trackers.',
    'You can see and change most of your data in the app, delete your account there yourself, and ask us for a copy.',
  ],
  sections: [
    {
      id: 'who',
      heading: 'Who we are',
      blocks: [
        {
          text: 'Tripley (“we”, “us”) is an app for planning group trips, seeing your group on a map, and splitting costs. This policy explains what personal data Tripley handles, why, who can see it, how long we keep it, and the choices you have. It applies to the Tripley website and the iPhone and Android apps, wherever in the world you use them.',
        },
        {
          text: 'We decide how and why your data is used, which makes us the “controller” (or “data fiduciary” under India’s Digital Personal Data Protection Act). You can reach us using the details under “Contact us”.',
        },
      ],
    },
    {
      id: 'collect',
      heading: 'What we collect',
      blocks: [
        {
          lead: 'Your account.',
          text: 'Your name, your usual currency and, depending on how you sign in, your email address, your phone number, or the name and email address your Google or Apple account shares with us. Passwords are stored only in hashed form. A guest account has no email address or phone number. We also keep how you chose the app to look (System, Light or Dark, and a colour) so it matches on every device.',
        },
        {
          lead: 'Trips and plans.',
          text: 'Trip names, dates, destinations, themes, cover photos and the destination photo chosen from Wikipedia (its address and credit); who is on each trip and who invited them; plans, RSVPs, comments, places you pin, ideas, polls and votes (including how you ranked the options), the days you said you can go, stays, rooms and who sleeps where, group tasks, scavenger hunt challenges, award votes, and your own packing list.',
        },
        {
          lead: 'Your location, only if you share it.',
          text: 'While a trip is on and you have sharing turned on, your device sends your latest position, its accuracy, your direction and speed, your battery level and the time. On a phone this can continue in the background if you allow “Always” location access. We also work out whether you’re inside a place the group pinned for arrival alerts. Places and posts can also include a map point you choose to add.',
        },
        {
          lead: 'What you want from a trip.',
          text: 'If you fill them in: your budget for the trip, interests, pace, food needs and access needs. Only you see your answers. The others on the trip see everyone’s answers added up, without names; a budget range only once at least three people have given one. The AI plan draft gets the same totals, never names. Leaving the trip deletes your answers.',
        },
        {
          lead: 'Safety.',
          text: 'If you fill in a safety card: an emergency contact, travel insurance details and medical notes. Only you see it unless you choose “Share with the group”. Check-ins (“I’m safe” or “I need help”, with an optional note) are seen by everyone on the trip. To show local emergency numbers, the destination’s name is looked up on Wikidata. Tripley is not an emergency service.',
        },
        {
          lead: 'Money.',
          text: 'Bills (amounts, items, who had what and who paid), receipt photos, the exchange rate used, payments marked as made, cash kitties, and any payment details you choose to add to your profile, such as a UPI ID, Venmo username or IBAN. Each trip keeps a history of who added, changed or deleted a bill, who recorded or confirmed a payment, and who joined or left; everyone on the trip can see it, and it’s deleted with the trip. Tripley doesn’t process payments and never sees your card details or bank login.',
        },
        {
          lead: 'Bookings and documents.',
          text: `Bookings you add (such as flights, trains, stays and tickets, with times, places, booking codes and who they’re for) and the files you attach (PDFs and images). You can mark a booking or document “Only me”. Documents you choose to keep offline are saved on your device.${
            EMAIL_IMPORT_ON
              ? ' If you forward a booking email to your private address for a trip, we receive that email (with its sender, subject, text and attachments), keep the booking read from it and an attached PDF as “Only me” until you share them, and don’t keep the email itself.'
              : ''
          }`,
        },
        {
          lead: 'Templates and invites.',
          text: 'Trip templates you save (a trip’s plan, ideas, group tasks and your packing list, kept just for you), your invite code, and who joined Tripley with it.',
        },
        {
          lead: 'Posts and photos.',
          text: 'What you post to a trip’s feed, including photos, places, reactions and comments, and what you add to Trip Fun: scrapbook memories (a caption, a story, the day and photos), food finds (with notes and a photo), and songs with their links. Only people on the trip see these. Tripley links to songs; it never hosts or plays music.',
        },
        {
          lead: 'Your travel passport.',
          text: 'Places you add to your passport (a city or destination, its country, the date and an optional note) and which of your trips each one belongs to. Only you can see your stamps, and you can remove any of them.',
        },
        {
          lead: 'Tripley Pro.',
          text: 'If you subscribe, the app store and our subscription provider tell us your plan and when it renews or ends. We never see your card details. If you get Pro by inviting friends, we record until when. When you use the AI helpers (reading a receipt or a booking, drafting a plan), we keep a record of each request so we can count your monthly allowance.',
        },
        {
          lead: 'Notifications.',
          text: 'Your device’s push notification token and your notification settings.',
        },
        {
          lead: 'Feedback.',
          text: 'If you send feedback, your message and any screenshot you add, with the screen you sent it from (its name, not what was on it), the app version and your device type (Android, iPhone or web).',
        },
        {
          lead: 'Technical data.',
          text: 'Like any website, our servers receive your IP address, details of your browser or app, and the requests you make. These are kept in server logs for security and troubleshooting.',
        },
        ...(CRASH_REPORTS_ON
          ? [
              {
                lead: 'Crash reports.',
                text: 'If the app hits an error, we get a report: the error, the name of the screen, the app version and your device type. Emails, phone numbers, addresses and map points are removed from it first, and it isn’t linked to your account.',
              },
            ]
          : []),
        ...(ANALYTICS_ON
          ? [
              {
                lead: 'Usage, only if you say yes.',
                text: 'Which screens and features get used (for example, that a bill was saved, not the bill), with a random number made for this device, the app version and your device type. Not linked to your account, and never your trips, bills, location or anything you type.',
              },
            ]
          : []),
        {
          lead: 'Contacts.',
          text: 'If you pick a friend from your phone’s contacts to invite them, only the phone number you picked is used, to find their Tripley account. We don’t upload or store your address book.',
        },
        { text: 'We don’t collect anything else from your device, and we don’t buy data about you from anyone.' },
      ],
    },
    {
      id: 'use',
      heading: 'How we use it',
      blocks: [
        {
          list: [
            'To run Tripley: show your trips to the people on them, put your group on the map, split bills, work out balances, and send the notifications you’ve chosen.',
            'To keep Tripley safe: limit how fast accounts can post or invite, protect accounts, and look into problems and misuse.',
            `To read receipts, bookings${EMAIL_IMPORT_ON ? ', booking emails you forward' : ''}, draft plans and answer questions about a trip, when you ask: an open AI model that runs on Tripley’s own servers reads the receipt photo or booking file${EMAIL_IMPORT_ON ? ' or email' : ''}, drafts the plan, or answers your question, and the result is kept for one day so the app can use it. Nothing is sent to an outside AI company.`,
            'To answer a question about a trip, the AI reads only what you can see on that trip: its dates, budget and plan from today, bookings shared with the group (without booking codes, addresses, notes or files), spending by category, the bucket list and polls. It doesn’t receive names, anyone’s location, private bookings or documents, and it can’t book, pay, message anyone or change the trip. A stop it suggests is added to the plan only if you choose to add it.',
            'To manage your subscription and answer your requests, and to read your feedback and improve Tripley. Only the Tripley team sees feedback.',
            'To meet our legal obligations.',
          ],
        },
        {
          text: 'We don’t use your data for advertising, don’t sell it, and don’t share it for targeted advertising. We don’t make decisions about you by automated means alone that have legal or similarly significant effects on you.',
        },
      ],
    },
    {
      id: 'bases',
      heading: 'Our legal reasons',
      blocks: [
        { text: 'Where a law (such as the GDPR in Europe and the UK) asks for a legal basis, ours are:' },
        {
          list: [
            'Contract: most processing is needed to provide the service you signed up for.',
            'Consent: sharing your location, the AI helpers, and the device permissions for location, camera, photos, contacts and notifications. You can withdraw consent at any time in the app or in your device settings; this doesn’t affect what was done before.',
            'Legitimate interests: keeping Tripley secure and preventing misuse, balanced against your rights.',
            'Legal obligation: where the law requires us to keep or disclose information.',
          ],
        },
        {
          text: 'In India, we process your data with the consent you give when you create an account and when you turn on features such as location sharing, and for the other lawful uses the DPDP Act allows.',
        },
      ],
    },
    {
      id: 'share',
      heading: 'Who can see your data',
      blocks: [
        {
          lead: 'People on your trips.',
          text: 'Your name and profile photo, what you add to a trip, and your location while sharing is on are visible to the other members of that trip. Your packing list, your templates and bookings or documents you mark “Only me” are visible only to you. Your badges are private unless you choose to show them. Payment details on your profile are shown to people on your trips when they settle up with you. The trip’s organizer sees a summary of what members can already see (who’s sharing, who owes, who still has to answer).',
        },
        {
          lead: 'Anyone with a public link you make.',
          text: 'When you tap “Share this trip”, you make a public web page and picture for social media. Anyone with that link can see the trip’s name, destination, its destination photo, how many days and stops it has, and only what you choose to add: the dates, the day-by-day plan (sights, food and events, not where you stay or how you travel) and up to 12 photos you added yourself. A public link never shows money, bookings, documents, anyone’s location, safety cards, or other people’s names or photos. Public pages are kept out of search engines. You can turn your links off at any time; organizers can turn off any link on their trip; leaving the trip or deleting your account removes your links. Once you post a link or picture on another service, that service’s own rules apply to the copy there.',
        },
        {
          lead: 'Service providers.',
          text: 'These companies process data for us, only to run Tripley:',
        },
        {
          // The AI helpers run on our own Ollama server. If AI_PROVIDER=anthropic is ever
          // switched on (supabase/functions/_shared/ai.ts), add Anthropic here first.
          list: [
            'Railway: hosting. Our servers, database and stored photos are in the United States. The AI helpers run on these servers too, using an open model (Qwen, made by Alibaba Cloud) that we run ourselves, so the model’s makers never receive what it reads.',
            'Expo, with Apple and Google: delivering push notifications. They receive your push token and the notification text.',
            'RevenueCat, with Apple’s App Store and Google Play: subscriptions.',
            'Twilio and our email provider: sending sign-in codes and account emails, if you sign in that way.',
            'Google or Apple: if you choose to sign in with them.',
            'OpenFreeMap: the map images. It receives your IP address and the area of the map on your screen, not the location you share.',
            'Photon by komoot: address and place search. It receives what you type into a search box, a rough area to search near (such as the trip’s destination) and your IP address, not the location you share.',
            'Frankfurter: exchange rates. No personal data is sent.',
            'MET Norway (the Norwegian Meteorological Institute): the weather forecast for packing suggestions, when a trip starts within about nine days, and the weather at the departure and arrival airports of a flight you’ve booked. It receives the map point of the trip’s destination or of the airport, rounded to about a kilometre, and your IP address, not the trip’s dates, the flight or the location you share.',
            'Flightradar24 and FlightAware: when you tap “Track live” on a flight, their website opens with the flight number. Tripley sends them nothing else; their own privacy rules apply on their sites.',
            ...(CRASH_REPORTS_ON
              ? ['Sentry: crash reports. It receives the error report described above and your IP address, which it doesn’t store with the report.']
              : []),
            ...(ANALYTICS_ON
              ? [`PostHog${ANALYTICS_WHERE}: usage analytics, only if you say yes. It receives the usage described above and your IP address, which it isn’t asked to use for location.`]
              : []),
            'Wikipedia and Wikimedia Commons: a famous photo of the trip’s destination, shown with its photographer’s credit. They receive the destination’s name when the organizer’s device looks the photo up, and your IP address when a photo is shown, not the location you share.',
            'Wikivoyage: “Things to do” at the trip’s destination, when someone opens it. It receives the destination’s name and your IP address, not the location you share.',
            'Wikidata: the emergency numbers for the trip’s destination, when someone opens Safety. It receives the destination’s name and your IP address, not the location you share.',
            ...(FLIGHT_STATUS_ON
              ? ['AeroDataBox, through API.Market: a flight’s number and date, sent by our server when someone taps “Check flight status”. Neither receives anything about you.']
              : []),
            ...(EMAIL_IMPORT_ON
              ? ['Postmark (by ActiveCampaign): receiving booking emails you forward to your private address, and passing them to our servers. It keeps a copy of each email for up to 45 days.']
              : []),
          ],
        },
        {
          lead: 'Apps you open from Tripley.',
          text: 'Pay links open apps such as UPI apps, Venmo or PayPal, and Directions opens Google Maps or Apple Maps. Their own privacy policies apply there.',
        },
        {
          lead: 'When the law requires it.',
          text: 'We may disclose data to comply with the law, or to protect someone’s safety, our users or Tripley.',
        },
        {
          lead: 'If Tripley changes hands.',
          text: 'If Tripley is merged or sold, your data may pass to the new owner, who must keep the protections in this policy or tell you first.',
        },
        { text: 'We never sell your personal data.' },
      ],
    },
    {
      id: 'location',
      heading: 'Your location',
      blocks: [
        {
          list: [
            'Sharing is off until you turn it on, on the trip’s map. You choose for how long: an hour, until tonight, or the whole trip. It stops by itself then, and always when the trip is over: the day after its end date, or as soon as the organizer ends it.',
            'Only the people on that trip can see it. You can stop at any time.',
            'Positions are stored rounded to about 11 metres; nothing more precise is kept.',
            'We keep only your latest position for each trip, not a history of where you’ve been.',
            'When a trip ends, positions are deleted: straight away if the organizer ends it, and otherwise automatically within 3 days of the trip’s end date. Other members stop seeing them the day after the end date.',
            'Leaving a trip deletes your position for that trip straight away.',
            'In a browser, your location is sent only while the Tripley page is open. On a phone with “Always” access it can continue in the background; you can change this in your phone’s settings.',
          ],
        },
      ],
    },
    {
      id: 'retention',
      heading: 'How long we keep it',
      blocks: [
        {
          list: [
            'Shared location: until the trip ends or you leave it (see above).',
            'AI results (receipts, bookings, plan drafts): one day. Request records: 90 days.',
            ...(EMAIL_IMPORT_ON
              ? ['Forwarded booking emails: we don’t keep the email; a record that one arrived (no content) for 30 days. Postmark keeps its copy for up to 45 days.']
              : []),
            'Your account and trips: for as long as you have an account. Trip records such as bills, payments and plans are shared with your group, so what you added to a trip stays for the others after you leave it.',
            `When you delete your account, ${DELETED_WITH_ACCOUNT} ${KEPT_AFTER_DELETION}`,
            BACKUPS_KEPT,
            'Server logs: kept only for a limited time by our hosting provider.',
            'Data on your device: the copy kept for offline use, documents you keep offline, and plans or bills waiting to sync are tied to your account and removed when you sign out.',
          ],
        },
      ],
    },
    {
      id: 'rights',
      heading: 'Your choices and rights',
      blocks: [
        { text: 'Wherever you live, you can:' },
        {
          list: [
            'See and correct your profile, payment details and notification settings in Profile.',
            'Make, or replace, a private calendar link in Profile. Anyone you give it to can see your trips’ dates, plans and bookings in their calendar, so replacing it stops the old one.',
            ...(EMAIL_IMPORT_ON ? ['Get, or replace, your private address for forwarding booking emails on a trip’s Bookings screen. Replacing it stops the old one.'] : []),
            'Stop location sharing, or share it only for a while, and turn off location, camera, photos, contacts or notification access in your device settings.',
            ...(ANALYTICS_ON ? ['Turn usage analytics on or off at any time in Profile. It’s off unless you say yes.'] : []),
            'Delete your own posts and comments, and leave a trip.',
            'Delete your account and the data that goes with it, in Profile, then Delete account. It takes effect straight away.',
            'Ask us for a copy of your data, to correct it, or object to how we use it, using “Contact us”. We reply within one month, or sooner if your law requires.',
          ],
        },
        {
          lead: 'Europe and the UK.',
          text: 'You can also restrict how we use your data, receive it in a portable format, and complain to your local data protection authority.',
        },
        {
          lead: 'India.',
          text: 'Under the Digital Personal Data Protection Act 2023 you can get a summary of your data and who it has been shared with, have it corrected, completed or erased, withdraw consent, nominate someone to use your rights if you die or can’t act, and raise a grievance with us. If you’re not satisfied with our answer, you can complain to the Data Protection Board of India.',
        },
        {
          lead: 'United States.',
          text: 'If you live in California or another state with a consumer privacy law, you can ask to know, access, correct and delete your data, and opt out of its sale, of sharing for targeted advertising, and of profiling. We don’t do any of those, so there’s nothing to opt out of. We use precise location only for the feature you turned on, and we won’t treat you differently for using your rights.',
        },
        {
          lead: 'Everywhere else.',
          text: 'You have the rights your local law gives you, for example in Brazil, Canada, Australia, Japan, Singapore or South Africa. Contact us and we’ll help.',
        },
        {
          text: 'We may need to confirm it’s you before acting on a request. Where the law allows, someone you authorise can make a request for you.',
        },
      ],
    },
    {
      id: 'transfers',
      heading: 'International transfers',
      blocks: [
        {
          text: 'Tripley’s servers are in the United States, and some of our providers process data in other countries. If you use Tripley from elsewhere, your data is transferred to the United States. Where the law requires it, we rely on recognised safeguards, such as the standard contractual clauses in our providers’ data processing terms.',
        },
      ],
    },
    {
      id: 'security',
      heading: 'Security',
      blocks: [
        {
          text: 'Data is encrypted in transit (HTTPS). Database rules check on every request that you’re on a trip before showing you anything from it. Trip photos and receipts are stored privately and shown through links that expire after 10 minutes. A photo you put on a public link is shown by our own website, which checks the link each time the photo is viewed, so it stops the moment you turn the link off. No system is perfectly secure; if a breach affects your data, we’ll tell you and the authorities where the law requires.',
        },
      ],
    },
    {
      id: 'children',
      heading: 'Children',
      blocks: [
        {
          text: 'Tripley isn’t for children. You must be at least 16, or older where your local law sets a higher age for using online services without a parent’s consent (for example 18 in India). If you think a child has given us personal data, contact us and we’ll delete it.',
        },
      ],
    },
    {
      id: 'storage',
      heading: 'Cookies and storage on your device',
      blocks: [
        {
          text: `Tripley doesn’t use advertising or analytics cookies. The website keeps your sign-in and an offline copy of your trips in your browser’s storage, and its offline helper saves the app’s files and recent map images so Tripley works without a connection.${ANALYTICS_ON ? ' If you say yes to usage analytics, your answer and the random number for this device are kept there too.' : ''} Clearing this site’s data removes them; a guest account can’t be recovered after that.`,
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      blocks: [
        {
          text: 'If we change this policy in a way that matters, we’ll tell you in the app before the change applies. The date at the top shows when it was last updated.',
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------- terms

export const TERMS: LegalDoc = {
  kind: 'terms',
  title: 'Terms of Use',
  summary: [
    'Tripley helps groups plan trips, see each other on a map and split costs. It’s free, including (for now) a monthly allowance of AI helpers; Tripley Pro gets a bigger allowance.',
    'Only share your location with people who know, and never use Tripley to track someone.',
    'Tripley does the maths but never holds or moves money. Check amounts before you pay anyone.',
    'Locations can be wrong or late. In an emergency, contact local emergency services.',
  ],
  sections: [
    {
      id: 'agree',
      heading: 'Agreeing to these terms',
      blocks: [
        {
          text: 'By creating an account or using Tripley, you agree to these terms and confirm you’ve read our Privacy Policy. If you don’t agree, please don’t use Tripley. “Tripley”, “we” and “us” mean the people who run Tripley.',
        },
      ],
    },
    {
      id: 'eligibility',
      heading: 'Who can use Tripley',
      blocks: [
        {
          text: 'You must be at least 16, or older where your local law sets a higher age for using online services without a parent’s consent (for example 18 in India). You must be able to agree to these terms where you live, and not be barred by law from using the service.',
        },
      ],
    },
    {
      id: 'account',
      heading: 'Your account',
      blocks: [
        {
          list: [
            'Give accurate details, keep your sign-in secure, and tell us if you think someone else is using your account. You’re responsible for what happens in your account.',
            'A guest account lives only in the browser where it was made. If you sign out or clear that site’s data, it can’t be recovered. Save it with an email address to keep it.',
          ],
        },
      ],
    },
    {
      id: 'location',
      heading: 'Location sharing',
      blocks: [
        {
          list: [
            'Sharing is your choice. Only share with people who know they can see you, and only add people to a trip who want to be on it.',
            'Never use Tripley to track, monitor, stalk or harass anyone, or to share someone else’s location without their consent. We close accounts that do.',
            'Location, arrival alerts and the friend finder depend on your device, its GPS and your connection. They can be inaccurate, late or unavailable.',
            'Tripley isn’t a safety or emergency service. In an emergency, contact local emergency services.',
          ],
        },
      ],
    },
    {
      id: 'money',
      heading: 'Bills, balances and payments',
      blocks: [
        {
          list: [
            'Tripley works out splits and balances from what members enter. It’s a record-keeping tool, not a bank or payment service, and it never holds or moves money.',
            'Payments happen in other apps, such as UPI apps, Venmo, PayPal or your bank. Check the amount and the person before you pay. We aren’t responsible for payments made outside Tripley, or for disagreements between members about money.',
            'Exchange rates are published reference rates or rates entered by members, and can differ from what your bank or card charges.',
            'The AI helpers can make mistakes. Check the items, totals and details before you save.',
            'A cash kitty only records who is holding the group’s cash. Tripley never holds it.',
            'Nothing in Tripley is financial, tax or legal advice.',
          ],
        },
      ],
    },
    {
      id: 'content',
      heading: 'Your content',
      blocks: [
        {
          text: 'You own what you add to Tripley: posts, photos, comments, plans and bills. You give us a worldwide, non-exclusive, royalty-free licence to store, copy and show it to the people on your trips, and in any recap or public link you choose to share, only so we can run Tripley. The licence ends when the content is deleted, except for copies that stay in other members’ trip records (such as bills) or that we must keep by law.',
        },
        {
          text: 'Only post what you have the right to share, and ask people before posting photos of them where that’s needed.',
        },
      ],
    },
    {
      id: 'rules',
      heading: 'Rules',
      blocks: [
        { text: 'Don’t:' },
        {
          list: [
            'post anything illegal, hateful, harassing, sexually explicit, violent, or that infringes someone else’s rights;',
            'share other people’s personal data without their permission;',
            'spam, impersonate anyone, or mislead people;',
            'try to break into accounts or systems, get around limits or security, scrape, or reverse engineer Tripley, except where the law allows;',
            'overload or disrupt the service;',
            'use Tripley to break the law, including sanctions and export laws.',
          ],
        },
        {
          text: 'Trip organizers can remove posts and comments in their trips. We may remove content, or suspend or close accounts, that break these rules.',
        },
      ],
    },
    {
      id: 'pro',
      heading: 'Tripley Pro',
      blocks: [
        {
          list: [
            'Pro is a subscription billed by Apple’s App Store, Google Play or, where offered, our web checkout, at the price shown before you buy.',
            'It renews automatically until you cancel. Cancel at least 24 hours before it renews, in your app store account settings or from Tripley’s Pro screen.',
            'Refunds follow the store’s refund policy, and you keep any rights your local consumer law gives you.',
            'The AI helpers (receipt and booking reading, plan drafts) share a monthly allowance shown in the app. For now everyone gets a smaller allowance for free and Pro gets a bigger one; we may make them Pro-only again, and will say so in the app first. AI can make mistakes: check what it fills in before you save it.',
            'A month of Pro from inviting friends is a gift: it ends by itself, doesn’t renew and isn’t billed.',
            'We’ll tell you before a price change, and you can cancel before it applies.',
          ],
        },
      ],
    },
    {
      id: 'third',
      heading: 'Other services',
      blocks: [
        {
          text: 'Tripley works with services run by others, such as maps, payment apps, app stores and sign-in providers. Their terms apply when you use them, and we aren’t responsible for them.',
        },
        {
          lead: 'If you got Tripley from Apple’s App Store.',
          text: 'These terms are between you and us, not Apple. Apple isn’t responsible for Tripley or its content, has no obligation to provide support or maintenance for it, and isn’t responsible for any claims about it, including product liability, legal compliance or intellectual property claims. If Tripley fails to meet a warranty that applies, you can tell Apple, which may refund the purchase price; Apple has no other warranty obligation. Apple and its subsidiaries are third-party beneficiaries of these terms and may enforce them against you.',
        },
      ],
    },
    {
      id: 'changes',
      heading: 'Changes to Tripley and these terms',
      blocks: [
        {
          text: 'We’re improving Tripley all the time and may add, change or remove features. We try to keep it running, but can’t promise it will always be available or free of errors.',
        },
        {
          text: 'If we change these terms in a way that matters, we’ll tell you in the app before the change applies. If you keep using Tripley after that, the new terms apply. If you don’t agree with them, you can stop using Tripley.',
        },
      ],
    },
    {
      id: 'ending',
      heading: 'Ending',
      blocks: [
        {
          text: 'You can stop using Tripley at any time, and delete your account from your profile. Deleting it doesn’t cancel a Tripley Pro subscription; cancel that in your app store. We may suspend or close an account that seriously or repeatedly breaks these terms, or where the law requires; where it’s reasonable, we’ll tell you why. Parts of these terms that by their nature should continue (such as content licences already used, and limits on liability) continue after that.',
        },
      ],
    },
    {
      id: 'liability',
      heading: 'Our responsibility to you',
      blocks: [
        {
          text: 'Tripley is provided “as is”. As far as the law allows, we don’t give any promises beyond those in these terms, including implied promises that it will be fit for a particular purpose.',
        },
        {
          text: 'As far as the law allows, we aren’t liable for indirect or consequential losses, lost profits or lost data, or for losses caused by payments between members, inaccurate locations, or other people’s content or behaviour. Our total liability for all claims is limited to the greater of what you paid us in the 12 months before the claim and 50 US dollars (or the same in your currency).',
        },
        {
          text: 'Nothing in these terms limits liability that can’t be limited by law, such as for death or personal injury caused by negligence, or for fraud, or takes away rights you have as a consumer under the law where you live.',
        },
      ],
    },
    {
      id: 'law',
      heading: 'Law and disputes',
      blocks: [
        {
          text: 'These terms are governed by the law of the country where you live, and you can bring a claim in the courts where you live. If something goes wrong, please contact us first and we’ll try to put it right.',
        },
        {
          text: 'If part of these terms can’t be enforced, the rest still applies. If we don’t enforce something straight away, we can still do so later. We may transfer these terms to someone who takes over Tripley, and they must keep your rights under them.',
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------- account deletion

/** The public page Google Play links to: how to delete your account, and what happens. */
export const ACCOUNT_DELETION: LegalDoc = {
  kind: 'deletion',
  title: 'Delete your Tripley account',
  summary: [
    'You can delete your Tripley account yourself, at any time, in the app or on this website. It happens straight away.',
    'Your personal data is deleted. Bills, payments and plans on trips you shared with others stay for the group, under “Former member”.',
    'Deleting your account doesn’t cancel a Tripley Pro subscription. Cancel that in Google Play or the App Store.',
  ],
  sections: [
    {
      id: 'how',
      heading: 'How to delete your account',
      blocks: [
        {
          list: [
            'Open the Tripley app, or log in on this website.',
            'Open your Profile (your picture at the top of the home screen).',
            'At the bottom, tap Delete account.',
            'Read what will happen, type DELETE and confirm.',
          ],
        },
        { text: 'Forgot your password? Choose “Forgot password?” on the log-in page to set a new one first.' },
        { text: 'Guest accounts can only be opened on the device they were made on, so delete a guest account there.' },
      ],
    },
    {
      id: 'deleted',
      heading: 'What is deleted',
      blocks: [{ text: `Straight away, ${DELETED_WITH_ACCOUNT}` }],
    },
    {
      id: 'kept',
      heading: 'What is kept, and for how long',
      blocks: [
        {
          list: [
            KEPT_AFTER_DELETION,
            'If you organized a shared trip, the longest-standing other member becomes its organizer.',
            BACKUPS_KEPT,
            'Server logs are kept only for a limited time by our hosting provider.',
          ],
        },
      ],
    },
  ],
};
