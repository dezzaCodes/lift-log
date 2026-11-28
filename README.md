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
| "Squat tips" / "tips for deadlift" / "how do I do a hip thrust" | Opens the form guide in a bottom sheet |
| "Exercise tips" | Tips for the exercise you're logging (or your last one) |
| "Squat history" / "progress on hip thrust" / "bench stats" | Opens that exercise's History page |
| "Exercise history" | History for the exercise you're logging (or your last one) |

Dismissed a tips sheet? Tap **Review … tips** under the mic to bring it back.

History shows a **Next session** suggestion (double progression using the plan's rep
ranges: 6–10 for compound lifts, 10–15 for isolation), plus your best, last session,
4-week change, chart and every set. The dots in the top right show which days you trained
this week.

Every command opens a confirm card first; nothing is saved until you tap **Save**.
Pounds are converted to kg. Number words ("twelve and a half", "sixty point five") work too.

## Your data

Sets are always saved on the phone (`localStorage`, key `liftlog.v1`), so the app works
signed out and offline.

**Sign in with Google** (History → Account & backup) to keep your sets in your account and
use them on any device. It works like the rewards app: Firebase Authentication with Google,
and each person's sets in Firestore at `users/{uid}/sets/{setId}`. The security rules in
`firebase/firestore.rules` let only you read or write your own sets. Changes sync live
between devices; sets logged offline are queued and upload when you're back online. Sets
logged or deleted while signed out are merged in when you next sign in.

Firebase project: `lift-log-dezza` (Firestore in `australia-southeast1`), free Spark plan.
The Firebase web SDK is vendored in `vendor/firebase/` so the app has no CDN dependency.

**Export / Import** (History → Account & backup) still work for a JSON backup file.
Import merges a backup and skips duplicates.

## Development

Plain HTML, CSS and JavaScript: no framework, no build step, no dependencies, no API keys.

```
index.html            app shell
styles.css            dark theme
app.js                UI, storage, voice, chart, backup
parser.js             parse(text) → {exercise, weightKg, reps, unit, sets, intent}
progress.js           next-session weight/reps suggestion
sync.js               reconcile phone ↔ account on sign-in
cloud.js              Firebase sign-in + Firestore sync (ES module)
config.js             Firebase web config (public by design)
vendor/firebase/      Firebase JS SDK 13.4.0, served locally
firebase/             Firestore rules (firebase deploy --only firestore)
data/exercises.js     exercises + aliases, both training plans, full form guide
sw.js                 service worker (offline app shell)
manifest.webmanifest  PWA manifest
icons/                app icons
tests/                parser, progress and sync unit tests
```

Run the tests with `node --test`. Serve locally with `python3 -m http.server` and open
http://localhost:8000. When you change any app file, bump `CACHE` in `sw.js` so installed
copies pick up the update.

Hosted on GitHub Pages from `main` at the repo root.
