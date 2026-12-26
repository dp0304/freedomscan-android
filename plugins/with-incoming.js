/**
 * What other apps hand over. "Open with" becomes "share", which is what the app listens to (`src/native/incoming.ts`);
 * so does a shared text file, which expo-sharing would take for text without any. And nothing comes in twice: from the
 * list of recent apps, and when Android makes the activity again, the intent of the first start is handed out once more.
 */
const { withMainActivity } = require("expo/config-plugins");

const MARK = "plugins/with-incoming.js";
const CODE = `
  // ${MARK}
  private fun incoming(intent: Intent, again: Boolean): Intent {
    if (again) return Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(componentName)
    val open = intent.action == Intent.ACTION_VIEW && intent.scheme == ContentResolver.SCHEME_CONTENT
    val textFile = intent.action == Intent.ACTION_SEND && intent.type == "text/plain" && !intent.hasExtra(Intent.EXTRA_TEXT)
    if (!open && !textFile) return intent
    val uri = (if (open) intent.data else IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)) ?: return intent
    val type = if (open) intent.type else null
    return Intent(Intent.ACTION_SEND).setType(type ?: "application/octet-stream").putExtra(Intent.EXTRA_STREAM, uri).setComponent(componentName)
  }

  override fun onNewIntent(intent: Intent) {
    val given = incoming(intent, false)
    // For the case that the app is still starting: the listeners look at the activity's intent then.
    setIntent(given)
    super.onNewIntent(given)
  }
`;
const START = "super.onCreate(null)";

module.exports = (config) =>
  withMainActivity(config, (c) => {
    let s = c.modResults.contents;
    if (s.includes(MARK)) return c;
    if (c.modResults.language !== "kt" || !s.includes(START)) throw new Error(`${MARK}: MainActivity looks different`);
    const imports = ["android.content.ContentResolver", "android.content.Intent", "android.net.Uri", "androidx.core.content.IntentCompat"].filter((i) => !s.includes(`import ${i}\n`));
    s = s.replace(/^(package .*\n)/, `$1${imports.map((i) => `import ${i}\n`).join("")}`);
    s = s.replace(START, `setIntent(incoming(intent, savedInstanceState != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0))\n    ${START}`);
    c.modResults.contents = s.replace(/\}\s*$/, `${CODE}}\n`);
    return c;
  });
