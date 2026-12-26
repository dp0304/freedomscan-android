# fs-place

Where the phone is, and the address there, on Android: for the time-and-place camera, the evidence camera and codes
with a place in them. The API is `src/native/position.ts`; there the iPhone uses `expo-location`.

`expo-location` is left out of the Android app (`package.json`, `expo.autolinking.android.exclude`). It asks Google's
closed `play-services-location`, so on phones without Google's services it never finds a place, and free software it
is not. This module asks the system: `LocationManager` and `Geocoder`.

- **Several sources at once**: the system's own mixture (`fused`, from Android 12), satellites, masts and Wi-Fi. Each
  answers once. Which one to believe is decided in `src/lib/pictures/position.ts`, which has the tests.
- **Nothing runs on.** A search ends with the screen that wanted it, after 15 seconds, and when the app leaves the front.
- **"Approximate" is enough.** Then the position is right to a kilometre or two, and the address stops at the district.
- **The address** comes from whatever service the phone has for it, over the network, in the app's language. A phone
  without one, or without a network, gives the coordinates only. In basic mode (China edition) it isn't asked at all.
- The system's dialogs about "better accuracy" never show.
