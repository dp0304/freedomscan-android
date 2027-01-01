/**
 * The way back from the browser after signing in with Google: `<name of the app>:/oauth2redirect`. Google sends an
 * Android app's answer to its own name (and only after "Enable custom URI scheme" was ticked for its client, see
 * README). Gradle fills the name in, so that the development app (`with-dev-app.js`) and a released one next to it do
 * not catch each other's answers.
 */
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

const SCHEME = "${applicationId}";

module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    const rest = (activity["intent-filter"] ?? []).filter((f) => !f.data?.some((d) => d.$["android:scheme"] === SCHEME));
    activity["intent-filter"] = [
      ...rest,
      {
        action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
        category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }, { $: { "android:name": "android.intent.category.BROWSABLE" } }],
        data: [{ $: { "android:scheme": SCHEME, "android:path": "/oauth2redirect" } }],
      },
    ];
    return c;
  });
