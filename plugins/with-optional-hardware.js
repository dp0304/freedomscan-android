/**
 * What the app can use but does not need. Android reads a requirement out of permissions and a fixed orientation, and
 * the Play Store then hides the app from every device without it: tablets without GPS, screens that only lie on their side.
 */
const { withAndroidManifest } = require("expo/config-plugins");

const OPTIONAL = ["android.hardware.location", "android.hardware.location.gps", "android.hardware.location.network", "android.hardware.screen.portrait"];

module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const { manifest } = c.modResults;
    const rest = (manifest["uses-feature"] ?? []).filter((f) => !OPTIONAL.includes(f.$["android:name"]));
    manifest["uses-feature"] = [...rest, ...OPTIONAL.map((name) => ({ $: { "android:name": name, "android:required": "false" } }))];
    return c;
  });
