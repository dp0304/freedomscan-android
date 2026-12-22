/** Device services: permissions-gated wrappers over Expo modules. Every call fails soft. */
import Constants from "expo-constants";
import * as LocalAuthentication from "expo-local-authentication";
import * as ImagePicker from "expo-image-picker";
import { Asset, Album, requestPermissionsAsync as requestPhotosPermission } from "expo-media-library";
import * as Notifications from "expo-notifications";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Linking, Platform } from "react-native";
import { File, Paths } from "expo-file-system";

export const platform: "ios" | "android" = Platform.OS === "ios" ? "ios" : "android";
export const appVersion: string = Constants.expoConfig?.version ?? "0.1.0";
export const deviceName: string = Constants.deviceName ?? (platform === "ios" ? "iPhone" : "Android");

export function openSystemSettings(): void {
  void Linking.openSettings().catch(() => undefined);
}

// App lock ----------------------------------------------------------------------------------
export async function canUseAppLock(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}
export async function authenticate(promptMessage: string, cancelLabel: string): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel });
    return r.success;
  } catch {
    return false;
  }
}

// Photos ------------------------------------------------------------------------------------
/** Save image files to Photos (album "Freedomscan" when we may read albums). */
export async function saveToPhotos(uris: string[], albumName: string): Promise<boolean> {
  try {
    const perm = await requestPhotosPermission(true);
    if (!perm.granted) return false;
    let album: Album | null = null;
    try {
      album = await Album.get(albumName);
    } catch {
      album = null;
    }
    for (const uri of uris) {
      const asset = await Asset.create(uri, album ?? undefined);
      if (!album) {
        try {
          album = await Album.create(albumName, [asset]);
        } catch {
          // add-only permission: the asset is in Photos without an album.
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export interface PickedImage {
  uri: string;
  width: number;
  height: number;
}
export async function pickImages(multiple: boolean): Promise<PickedImage[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: multiple,
    quality: 1,
  });
  if (res.canceled) return [];
  return res.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

// Sharing & printing ------------------------------------------------------------------------
export async function shareFile(uri: string, mimeType: string, title?: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) return;
  await Sharing.shareAsync(uri, {
    mimeType,
    UTI: mimeType === "application/pdf" ? "com.adobe.pdf" : mimeType === "image/jpeg" ? "public.jpeg" : undefined,
    dialogTitle: title,
  });
}
export async function printPdf(uri: string): Promise<void> {
  await Print.printAsync({ uri });
}
export async function printImages(uris: string[]): Promise<void> {
  const pages = uris
    .map((u) => `<div style="page-break-after:always;text-align:center"><img src="${u}" style="max-width:100%;max-height:100vh"/></div>`)
    .join("");
  await Print.printAsync({ html: `<html><body style="margin:0">${pages}</body></html>` });
}

// Notifications -----------------------------------------------------------------------------
let handlerSet = false;
export function setupNotifications(): void {
  if (handlerSet) return;
  handlerSet = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Not available (e.g. Expo Go limitations) — reminders stay in the app.
  }
}
export async function requestNotifications(): Promise<boolean> {
  try {
    const r = await Notifications.requestPermissionsAsync();
    return r.granted;
  } catch {
    return false;
  }
}
export async function scheduleNotification(title: string, body: string, date: Date): Promise<string | null> {
  try {
    return await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
  } catch {
    return null;
  }
}
export async function cancelAllNotifications(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // ignore
  }
}
export async function cancelNotification(id: string): Promise<void> {
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // already fired or unknown
  }
}

// Settings file -----------------------------------------------------------------------------
const settingsFile = () => new File(Paths.document, ".freedomscan-app.json");
export async function readSettingsJson(): Promise<unknown> {
  try {
    const f = settingsFile();
    return f.exists ? JSON.parse(await f.text()) : null;
  } catch {
    return null;
  }
}
export async function writeSettingsJson(value: unknown): Promise<void> {
  const f = settingsFile();
  if (!f.exists) f.create();
  await f.write(JSON.stringify(value));
}
