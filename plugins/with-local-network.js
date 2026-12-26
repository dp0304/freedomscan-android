/**
 * Servers in one's own home (a NAS, an AI model on the computer) rarely have a certificate. Android
 * blocks http by default, so allow it: the app only calls addresses the user typed in, and says so
 * when one is not encrypted.
 */
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$["android:usesCleartextTraffic"] = "true";
    return c;
  });
