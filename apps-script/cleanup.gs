/**
 * Rehab Calendar — hourly cleanup of past appointments.
 * Runs inside YOUR Google account (script.google.com). It deletes only events whose description
 * contains the marker "#rehab-calendar" (added by the app) and that have already ended.
 *
 * Setup (once):  select function "install" -> Run -> allow access.
 * Stop (after the course): select function "uninstall" -> Run. Or delete this project.
 */
const MARKER = '#rehab-calendar';
const LOOK_BACK_DAYS = 60;

function cleanupRehabEvents() {
  const cal = CalendarApp.getDefaultCalendar();
  const now = new Date();
  const from = new Date(now.getTime() - LOOK_BACK_DAYS * 24 * 3600 * 1000);
  let n = 0;
  cal.getEvents(from, now).forEach(function (e) {
    if (e.getEndTime() <= now && (e.getDescription() || '').indexOf(MARKER) !== -1) { e.deleteEvent(); n++; }
  });
  console.log('Deleted past rehab events: ' + n);
}

function install() {
  uninstall();
  ScriptApp.newTrigger('cleanupRehabEvents').timeBased().everyHours(1).create();
  cleanupRehabEvents();
  console.log('Installed: runs every hour.');
}

function uninstall() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'cleanupRehabEvents') ScriptApp.deleteTrigger(t);
  });
  console.log('Stopped.');
}
