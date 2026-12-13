// UI strings (English). Kept in one place so the wording is easy to change.

const S = {
  en: {
    title: 'Rehab → Calendar',
    addPhotos: 'Add receipt photos',
    addPhotosHint: 'Take a photo or pick from the gallery. Several at once is fine.',
    tipsTitle: 'For best results',
    tips: 'Flat receipt, good light, no shadow, the whole receipt in the frame.',
    reading: 'Reading…',
    preparing: 'Preparing photo…',
    converting: 'Converting HEIC photo…',
    loadingOcr: 'Loading the reader (first time only)…',
    readDone: 'Done — please check',
    readDoneAi: 'Read by AI — please check',
    readFailed: 'Could not read this photo',
    reread: 'Read again',
    readAi: 'Read with AI',
    readingAi: 'Asking AI…',
    remove: 'Remove',
    review: 'Check and fix',
    reviewHint: 'Yellow fields were guessed — compare them with the photo.',
    date: 'Date',
    start: 'Start',
    end: 'End (optional)',
    procedure: 'Procedure',
    location: 'Address',
    addRow: '+ Add procedure',
    delRow: 'Delete',
    noItems: 'Nothing found. Add the events by hand or try "Read with AI".',
    addToGoogle: (n) => `Add ${n} to Google Calendar`,
    downloadIcs: 'Download .ics file',
    adding: 'Adding to Google Calendar…',
    added: (a, s) => `Added: ${a}. Already in calendar (skipped): ${s}.`,
    openCalendar: 'Open Google Calendar',
    cleaned: (n) => `Removed ${n} past event(s).`,
    settings: 'Settings',
    close: 'Close',
    save: 'Save',
    reminder: 'Reminder, minutes before',
    google: 'Google Calendar',
    clientId: 'Google OAuth client ID',
    clientIdHint: 'From Google Cloud Console (see the setup guide). Public, not a secret.',
    signIn: 'Connect Google Calendar',
    cleanupNow: 'Remove past events now',
    ai: 'AI reader (optional)',
    aiKey: 'OpenRouter API key',
    aiKeyHint: 'Get a key at openrouter.ai/keys. Stored only on this phone. The photo goes to OpenRouter only when you tap "Read with AI" or turn on the option above.',
    aiAuto: 'Read every new photo with AI (any document with dates). If AI fails, the phone reads it.',
    aiModel: 'Model',
    learned: 'Remembered names',
    forget: 'Forget remembered names and addresses',
    forgotten: 'Forgotten.',
    privacy: 'Photos are read on this phone. Nothing is uploaded unless you use the AI reader.',
    needClientId: 'Google is not set up yet: add the client ID in Settings.',
    errGoogle: 'Google Calendar error: ',
    errAi: 'AI error: ',
    invalid: 'Fill in date, start time and name for every row. End is optional but must be after the start.',
    descCancel: 'Cancel no later than 24 h before',
    phones: 'Phone',
    visit: 'Visit',
    offline: 'Works offline after the first load.',
    pasteHint: 'You can also paste a photo (Ctrl+V).',
  },
};

export function t(key, ...args) {
  const v = S.en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
}
