/**
 * expo-camera brings Google's ML Kit for two features this app does not use on Android: codes are read by our own
 * camera module, and pages are found by it too. The barcode part has a switch in the plugin; the document scanner
 * only has this Gradle property. Both count only when the module is built from source: the ready-made library asks for
 * ML Kit in any case (and with it for a service that reports usage to Google), hence `buildFromSource` in package.json.
 * What asks Google Play to fetch the models for it leaves the manifest.
 */
const { AndroidConfig, withAndroidManifest, withGradleProperties } = require("expo/config-plugins");

const KEY = "expo.camera.document-scanner-enabled";
const MODELS = "com.google.mlkit.vision.DEPENDENCIES";

module.exports = (config) => {
  config = withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter((p) => !(p.type === "property" && p.key === KEY));
    c.modResults.push({ type: "property", key: KEY, value: "false" });
    return c;
  });
  return withAndroidManifest(config, (c) => {
    AndroidConfig.Manifest.ensureToolsAvailable(c.modResults);
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    const rest = (app["meta-data"] ?? []).filter((e) => e.$["android:name"] !== MODELS);
    app["meta-data"] = [...rest, { $: { "android:name": MODELS, "tools:node": "remove" } }];
    return c;
  });
};
