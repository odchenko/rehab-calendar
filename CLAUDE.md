# Rehab receipt → calendar (PWA)

Personal phone app. The user photographs (or picks from the gallery) paper appointment receipts ("Priminimas")
from a clinic and gets one Google Calendar event per procedure, with a 1-hour reminder.
Past events created by the app are deleted automatically (in-app on use + hourly Google Apps Script).

## Privacy rule (health data) — always
- `samples/` and any real receipt photo, OCR text of a real receipt, or `.ics` with real appointments
  **never** go to git, GitHub, issues, gists, artifacts or any public place. `.gitignore` covers `samples/`,
  images and `.ics`. Test fixtures in the repo are synthetic (made-up dates).
- The repo is public (GitHub Pages): keep clinic-specific procedure lists and addresses out of the code;
  the app learns them on the device (localStorage).
- OCR runs on the device (Tesseract.js, vendored in `vendor/`, no CDN). The optional AI reader (OpenRouter)
  sends the photo only when the user taps it or turns on "read every new photo with AI" (optionally translating names into a language the user picks, English by default), with the user's own key stored in localStorage, `data_collection: deny`.
- Never commit API keys. The Google OAuth client ID in `config.js` is public by design.

## Receipt format (thermal printer, no diacritics)
```
<clinic header, address line "<street> g. <nr> - <nr>, <city>">
Priminimas
U.sakymo data: YYYY-MM-DD          <- appointment date
Laikas: HH:MM iki HH:MM            <- visit block (start .. end)
U.sakymo laikas:          HH:MM    <- repeated: procedure start
<procedure name>                   <- next line
...
Jei negalesite atvykti ... 24 val. telefonu +NNN ..., +NNN ...
Kvitas Nr. ... / print date / EKA / Saugos modulio ID   <- ignore
```
The receipt prints only start times: events get no end (start time only) unless a document prints one for that
event; the visit block goes into the description. User can edit everything (end is optional).
OCR noise is expected ("U.sakymo"/"Užsakymo"/"U,sakyno", "+laz"→"+1az", "16:30"→"6230"); the parser repairs
times using the block range and ascending order, and flags guessed fields for review.

## Layout
- `index.html`, `styles.css`, `js/app.js` (UI), `js/i18n.js` (UI strings, English only)
- `js/parser.js` pure parser for the built-in receipt format · `js/general.js` pure keyword-driven reader for any
  other document (keywords English by default, editable in the app) · `js/preprocess.js` pure image ops (gray arrays; same code in browser and Node)
- `js/ocr.js` Tesseract worker · `js/ai.js` OpenRouter · `js/gcal.js` Google Calendar (GIS token client)
- `js/ics.js` .ics fallback (iPhone/Apple Calendar) · `sw.js` + `manifest.webmanifest` (installable, offline)
- `apps-script/cleanup.gs` hourly cleanup in the user's Google account · `private/` local-only notes and user guide (gitignored)
- `tools/vendor.mjs` copies Tesseract runtime + lit/eng data into `vendor/` · `tools/serve.mjs` local server

## Commands
- `npm install && npm run vendor` — dependencies + vendored OCR files
- `npm test` — unit tests on synthetic fixtures + check that sw.js and config.js versions match
- `npm run lint` — ESLint (CI runs lint + tests on every push: `.github/workflows/test.yml`)
- `npm run set-version -- 1.1` — set the app version in sw.js, config.js and package.json
- `npm run ocr` — full preprocess + OCR + parse on `samples/*.jpg` (local only; compares with `samples/expected.json`)
- `npm run serve` — http://localhost:8080
