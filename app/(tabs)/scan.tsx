import { Redirect } from "expo-router";

/** The Scan tab is a button (see _layout); this route only exists for the tab slot. */
export default function ScanTab() {
  return <Redirect href="/camera" />;
}
