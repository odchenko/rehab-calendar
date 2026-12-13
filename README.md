# Snap to Calendar

[![test](https://github.com/odchenko/rehab-calendar/actions/workflows/test.yml/badge.svg)](https://github.com/odchenko/rehab-calendar/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A phone app (installable web app, PWA) that turns a photo of anything with dates on it (a letter, an appointment
card, a schedule, a ticket, a screenshot, a handwritten note) into Google Calendar events with a reminder.

App: https://odchenko.github.io/rehab-calendar/

## How it works

1. **Add photos.** Take a photo or pick several from the gallery. On Android you can also share photos into the app
   from the gallery or a messenger.
2. **Reading.** The photo is read in one of two ways:
   - **On the phone (default, free, offline).** Text recognition (Tesseract.js) runs on the device. The app then
     finds dates, times, event names and the address using **keywords**: words like "Date:", "Time:", "to",
     month and weekday names. They are English by default and can be changed to any language in Settings.
     It also remembers event names from earlier documents and uses them to fix reading errors.
     One printed reminder-slip format (from a clinic, the app's first use) is also built in.
   - **With AI (optional, recommended).** The photo goes to an AI model through OpenRouter, which reads any document
     with dates, in any language (several events, several days), and can translate event names into the language
     you choose (English by default). Keywords and remembered names are not needed for it.

   **Which to use.** AI reading is much more accurate and flexible. In our tests on real printed documents it got
   every date, time, event and address right (about 2 seconds and $0.001 a photo), while on-device reading needs
   checking, especially on creased or dark photos.

   **Without AI there is no guarantee.** The phone reads well only clear printed text where dates and times sit next
   to known words ("Date:", "Time:", or your own keywords), plus the one built-in slip format. Other layouts may be
   read partly, wrongly or not at all: always check every row, or use AI. AI also understands layouts the phone cannot: letters,
   schedules, screenshots, tables and handwritten notes (a handwritten note with an event name, a date and a time
   range was read correctly). On-device reading is free, works offline and keeps the photo on the phone; it works best on clear
   printed text.

   The app takes photos and screenshots (any image the phone can open). PDF files are not supported: take a
   screenshot of the page instead.
3. **Check.** Each event becomes a row: date, start, optional end, name, address. Fields the app had to guess are
   yellow. Rows whose time has already passed are red and are not added.
4. **Add.** One tap adds every event to Google Calendar with a reminder (1 hour by default). Events that are
   already in the calendar are skipped, so scanning the same document twice creates no duplicates.
   Without Google there is a **Download .ics** button (for Apple Calendar or any other calendar app).
5. **My events.** A list of the upcoming events the app created, synced with Google Calendar. Delete one or all.
6. **Cleanup.** Events the app created are removed after they end: in the app when you use it, and every hour by an
   optional Google Apps Script in your own account.

Where an event has no end time on the document, it gets only a start time.

## What you need

| What | Needed for | Where to put it |
|---|---|---|
| **Google OAuth client ID** | Adding events to Google Calendar (not needed for the .ics file) | `GOOGLE_CLIENT_ID` in `config.js`, or the app's Settings |
| **OpenRouter API key** (optional) | Reading with AI | The app's Settings. Stored only on the phone, never in this repo |
| **Apps Script** (optional) | Hourly cleanup of past events | Your own script.google.com project, code from `apps-script/cleanup.gs` |

### Google Calendar: client ID

Google asks every app that writes to a calendar for its own client ID. It is free and is not a secret (it only
works from the site's own address), so it can live in `config.js`.

1. Open https://console.cloud.google.com, create a project.
2. Enable **Google Calendar API**.
3. **Google Auth Platform** (OAuth consent screen): app name, your email, audience **External**.
   Under **Audience → Test users** add the Google account that will use the app.
4. **Clients → Create client**: type **Web application**, **Authorized JavaScript origins**: the site origin, for
   example `https://<user>.github.io` (no path, no trailing slash); add `http://localhost:8080` for local testing.
5. Copy the client ID into `config.js` (`GOOGLE_CLIENT_ID`), or paste it in the app: ⚙ Settings → Google OAuth
   client ID → Save.

On first sign-in Google shows "Google hasn't verified this app": that is expected for a personal app, press
**Continue**. The app asks only for `calendar.events` and writes to the primary calendar.

### AI reader: OpenRouter key and model

1. Sign up at https://openrouter.ai and add a few dollars of credit.
2. In OpenRouter **Settings → Privacy**, turn off anything that lets providers store or train on your data.
3. **Keys → Create key**, then paste it in the app: ⚙ Settings → OpenRouter API key → Save.
4. Use it with the **Read with AI** button on a photo, or turn on **Read every new photo with AI**.
   If the AI fails, the phone reads the photo itself.

Default model: **`google/gemini-3.5-flash-lite`** (`DEFAULT_AI_MODEL` in `config.js`; can be changed in Settings).
Why this one:
- reads photos of documents well: in our tests it read every document correctly, including dates, all events and
  the address;
- fast (about 2 seconds a photo) and cheap (about $0.001 a photo);
- works with `data_collection: deny`, which the app always sends, so providers may not store or train on the photo.
  Free OpenRouter models require allowing data collection, so they cannot be used.

Any OpenRouter model that accepts images and returns JSON should work.

### Hourly cleanup (optional)

1. https://script.google.com → **New project**, paste `apps-script/cleanup.gs`, save.
2. Choose the function **install** → **Run** → allow access. It now runs every hour.
3. To stop: run **uninstall**, or delete the project.

It deletes only events that have already ended and carry the app's marker (`#rehab-calendar`) in the description.

## Settings

- Reminder (minutes before), event colour in Google Calendar.
- Google: connect, remove past events now.
- AI: key, model, read every photo with AI, translate names, and into which language (any language; English by default).
- **Reading without AI → Names and keywords** (not needed when reading with AI):
  - **Keywords**, comma-separated, in the language of your documents: words before a date, before a time,
    between start and end time, before an address, lines to skip, weekday names, the 12 month names.
    **Reset keywords to English** restores the defaults.
  - **Remembered event names and addresses** learned from earlier documents. Fix or remove a wrong one, or give a
    name a different **Name in calendar**.

## Privacy

- Without AI, photos never leave the phone.
- With AI, the photo goes to OpenRouter only when you tap Read with AI or turn on the automatic option.
- Settings, keys, remembered names and the event list are stored only in the phone's browser storage.
- Event writes go straight from the phone to Google Calendar. There is no server of our own.

## iPhone

Works in Safari (Share → Add to Home Screen). Sharing photos into the app is Android-only (iOS does not support
it for web apps); on iPhone use **Add photos**.

## Architecture

A static PWA: plain ES modules, no framework and no build step, hosted on GitHub Pages. There is no server of our
own: the phone talks to Google Calendar and (optionally) OpenRouter directly.

```
photo ─► ocr.js ─► parser.js  (built-in slip format)  ─┐
   │        └────► general.js (keywords, any document) ─┼─► rows to check ─► gcal.js ─► Google Calendar
   └────► ai.js (OpenRouter, any document, translation) ┘                   └► ics.js ─► .ics file
```

| Module | Role |
|---|---|
| `js/app.js` | UI: state, rendering, dialogs, wiring |
| `js/ocr.js`, `js/preprocess.js`, `js/reread.js` | On-device reading: image clean-up, Tesseract.js, re-reading a weak date line |
| `js/parser.js` | Pure parser for the built-in slip format, tolerant of OCR noise; shared helpers |
| `js/general.js` | Pure keyword-driven reader for any other document (dates, times, ranges, names, addresses) |
| `js/ai.js` | AI reader: prompt, OpenRouter call, mapping the answer to the same row shape |
| `js/gcal.js`, `js/ics.js` | Google Calendar (sign-in, add, list, delete, recolour, cleanup) and .ics export |
| `js/store.js`, `js/i18n.js` | localStorage wrapper (everything stays on the phone) and UI strings |
| `sw.js`, `manifest.webmanifest` | Offline app shell, updates, Android share target |
| `apps-script/cleanup.gs` | Optional hourly cleanup of past events, in the user's own Google account |

Design choices:
- **Pure core, thin edges.** Parsing and image code has no DOM, so it runs and is tested in Node
  (`test/*.test.mjs`, synthetic documents only).
- **One row shape for every reader** (on-device, general, AI), so checking, adding and export do not care which
  reader was used.
- **No framework, no build.** The app is small; plain modules keep it fast to load, easy to host and easy to read.
- **Private by default.** OCR runs on the device; nothing is sent anywhere unless the user turns on AI or adds
  events to Google. Real documents never enter the repository.

## Development

Developer notes: [CLAUDE.md](CLAUDE.md).

```
npm install && npm run vendor   # OCR runtime + language data -> vendor/
npm test                        # unit tests (synthetic documents) + version check
npm run lint                    # ESLint
npm run serve                   # http://localhost:8080
npm run set-version -- 1.1      # new version in sw.js and config.js
```

Static files, no build step. After changing app files, raise the version with `npm run set-version -- <x.y>`
(it sets `VERSION` in `sw.js`, which makes installed apps update, and `APP_VERSION` in `config.js`; `npm test`
fails if they differ). GitHub Actions runs lint and tests on every push.

## License

[MIT](LICENSE)
