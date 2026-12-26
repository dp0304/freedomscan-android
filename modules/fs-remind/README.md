# fs-remind

Reminders on Android: what they say, when they ring, and the screen a tap opens. The API is `src/native/notifications.ts`;
there the iPhone uses `expo-notifications`.

`expo-notifications` is left out of the Android app (`package.json`, `expo.autolinking.android.exclude`). It brings
Google's push service and what belongs to it (Firebase, Play services), a dozen closed libraries for messages that this
app never gets. This module sets alarms of the system.

- **One plan.** `plan` gets all reminders to come and replaces the ones before. They lie in a file of the app; one alarm
  is set, for the next of them.
- **By the clock on the wall.** Nine o'clock is nine o'clock, also in another time zone.
- **Nothing is lost while the phone is off.** What was missed comes when it is switched on, once for each paper, without
  "in 7 days", which would be wrong by then.
- **A few minutes late is fine.** From Android 12 on, an alarm to the minute needs a permission of its own. The system
  may put these off for a while to save power.

`Rings.kt` is what has tests: `./gradlew :fs-remind:testDebugUnitTest` in `android/`.
