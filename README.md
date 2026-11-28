# Lift Log

A free voice workout tracker for iPhone. Say "squat 60 kilos 8 reps", confirm, done.
It shows form tips for every exercise, charts your progress, and works offline.

**Live app: https://dezzacodes.github.io/lift-log/**

## Add it to your iPhone home screen

1. Open the link above in **Safari** (voice recognition works best there).
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open Lift Log from the home screen. Allow the microphone the first time you tap the mic.

After the first visit the app loads without a connection. In Chrome on iOS, or wherever
voice recognition isn't available, a small text box appears instead: tap it, tap the
keyboard's dictation mic, speak, and press Go.

## What you can say

| Say | Does |
| --- | --- |
| "Squat 60 kilos 8 reps" | Logs Squat, 60 kg × 8 |
| "Lateral raise 10 kg for 12" | Logs Dumbbell lateral raise, 10 kg × 12 |
| "3 sets of 8 at 80 kilos bench" | Logs 3 sets of Incline barbell press, 80 kg × 8 |
| "Pull-ups bodyweight 10 reps" | Logs Pull-up, bodyweight × 10 |
| "Copenhagen plank 20 seconds" | Logs a 20-second hold |
| "60 kilos 8 reps" | Uses the last exercise you logged |
| "Undo" / "delete last" / "scratch that" | Removes the most recent set |
| "Tips for deadlift" / "how do I do a hip thrust" / "form squat" | Opens the form guide |

Every command opens a confirm card first; nothing is saved until you tap **Save**.
Pounds are converted to kg. Number words ("twelve and a half", "sixty point five") work too.

## Your data

Sets are stored in this browser's `localStorage` under `liftlog.v1`, on this phone only.
Use **History → Backup → Export** now and then. Import merges a backup and skips duplicates.

## Development

Plain HTML, CSS and JavaScript: no framework, no build step, no dependencies, no API keys.

```
index.html            app shell
styles.css            dark theme
app.js                UI, storage, voice, chart, backup
parser.js             parse(text) → {exercise, weightKg, reps, unit, sets, intent}
data/exercises.js     exercises + aliases, both training plans, full form guide
sw.js                 service worker (offline app shell)
manifest.webmanifest  PWA manifest
icons/                app icons
tests/parser.test.js  parser unit tests
```

Run the tests with `node --test`. Serve locally with `python3 -m http.server` and open
http://localhost:8000. When you change any app file, bump `CACHE` in `sw.js` so installed
copies pick up the update.

Hosted on GitHub Pages from `main` at the repo root.
