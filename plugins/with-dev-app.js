/**
 * Debug builds are an app of their own (`<package>.dev`, "Freedomscan Dev"), so that they can live
 * next to the installed release and never touch its documents.
 */
const { withAppBuildGradle, withDangerousMod } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const SUFFIX = ".dev";
const MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>
    <application android:usesCleartextTraffic="true" android:label="Freedomscan Dev" tools:targetApi="28" tools:ignore="GoogleAppIndexingWarning" tools:replace="android:usesCleartextTraffic,android:label" />
</manifest>
`;

module.exports = function withDevApp(config) {
  config = withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes(`applicationIdSuffix "${SUFFIX}"`)) {
      c.modResults.contents = c.modResults.contents.replace(/(buildTypes\s*\{\s*debug\s*\{)/, `$1\n            applicationIdSuffix "${SUFFIX}"`);
    }
    return c;
  });
  return withDangerousMod(config, [
    "android",
    async (c) => {
      const src = path.join(c.modRequest.platformProjectRoot, "app", "src");
      for (const type of ["debug", "debugOptimized"]) {
        fs.mkdirSync(path.join(src, type), { recursive: true });
        fs.writeFileSync(path.join(src, type, "AndroidManifest.xml"), MANIFEST);
      }
      return c;
    },
  ]);
};
