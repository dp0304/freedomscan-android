import { Redirect } from "expo-router";
import { isOnboardingComplete } from "../src/lib/onboarding.ts";
import { useApp } from "../src/state/app.tsx";

export default function Index() {
  const { settings } = useApp();
  return <Redirect href={isOnboardingComplete(settings.onboarding) ? "/(tabs)" : "/onboarding"} />;
}
