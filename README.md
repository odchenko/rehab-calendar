# Rehab Calendar

Installable web app (PWA): photograph a clinic appointment receipt, check the recognised table, and add each
procedure to Google Calendar with a reminder. Past events created by the app are cleaned up automatically.

- OCR runs on the device (Tesseract.js, bundled in `vendor/`). No backend, no tracking.
- Optional AI reader through OpenRouter with the user's own key: reads any document with dates (several events,
  several days); used on tap, or for every new photo if turned on in Settings, with on-device reading as fallback.

Developer notes: [CLAUDE.md](CLAUDE.md).

```
npm install && npm run vendor   # OCR runtime + language data -> vendor/
npm test                        # parser tests (synthetic receipts)
npm run serve                   # http://localhost:8080
```
