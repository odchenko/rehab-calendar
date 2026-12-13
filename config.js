// Public configuration. The Google OAuth client ID is public by design (it is restricted to this site's origin).
// Fill it in after creating the OAuth client in Google Cloud Console, or paste it in the app's Settings.
export const GOOGLE_CLIENT_ID = '898414488804-p3jorcote3q16084sus9abqgsaquecsd.apps.googleusercontent.com';
export const TIMEZONE = 'Europe/Helsinki';
export const REMINDER_MINUTES = 60;
export const DEFAULT_AI_MODEL = 'google/gemini-3.5-flash-lite';
// Shown at the bottom of the screen; keep in step with VERSION in sw.js.
export const APP_VERSION = 'v15';
export const APP_MARKER = '#rehab-calendar'; // in every event description; the cleanup script looks for it
