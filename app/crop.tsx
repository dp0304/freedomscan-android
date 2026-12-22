/** Adjust corners (§8.3 step 2): drag the four corners; re-detect or use the whole photo. */
import type { Point, Quad } from "@freedomscan/imaging";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { Image, PanResponder, useWindowDimensions, View } from "react-native";
import { clampQuad, fullFrameQuad, isConvexQuad } from "../src/lib/image-ops.ts";
import { analyzePage, nextRotation } from "../src/lib/pipeline/capture.ts";
import { sessionStore } from "../src/lib/session.ts";
import { renderSessionPage, sourceImageOf } from "../src/native/capture.ts";
import { useApp, useSession } from "../src/state/app.tsx";
import { Button, Chip, ChipRow, Screen, Txt } from "../src/ui/kit.tsx";
import { touchTarget, useTheme } from "../src/ui/theme.ts";
import { toast } from "../src/ui/toast.tsx";

const CORNERS = ["tl", "tr", "br", "bl"] as const;

export default function Crop() {
  const { t } = useApp();
  const { c } = useTheme();
  const { page: pageId } = useLocalSearchParams<{ page: string }>();
  const session = useSession();
  const page = session?.pages.find((p) => p.id === pageId);
  const { width: screenW } = useWindowDimensions();
  const [quad, setQuad] = useState<Quad | null>(page?.quad ?? null);
  const [rotation, setRotation] = useState(page?.rotation ?? 0);
  const [busy, setBusy] = useState(false);
  const quadRef = useRef(quad);
  quadRef.current = quad;
  if (!page || !session || !quad) return <Screen><Txt>{t("error.notFound")}</Txt></Screen>;

  const boxW = screenW - 32;
  const scale = Math.min(boxW / page.sourceWidth, 460 / page.sourceHeight);
  const w = page.sourceWidth * scale;
  const h = page.sourceHeight * scale;

  const done = async () => {
    if (!isConvexQuad(quad)) {
      toast(t("m.crop.invalid"));
      return;
    }
    setBusy(true);
    const next = { ...page, quad, rotation };
    sessionStore.updatePage(page.id, { quad, rotation, status: "processing" });
    sessionStore.replacePage(page.id, await renderSessionPage(next, session.mode));
    setBusy(false);
    router.back();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t("m.crop.title") }} />
      <Txt v="secondary" color={c.textSecondary}>
        {t("m.crop.hint")}
      </Txt>
      <View style={{ width: w, height: h, alignSelf: "center" }}>
        <Image source={{ uri: page.sourceUri }} style={{ width: w, height: h }} />
        {quad.map((p, i) => {
          const q = quad[(i + 1) % 4] as Point;
          const len = Math.hypot((q.x - p.x) * scale, (q.y - p.y) * scale);
          const angle = Math.atan2((q.y - p.y) * scale, (q.x - p.x) * scale);
          return (
            <View
              key={`e${i}`}
              pointerEvents="none"
              style={{ position: "absolute", left: ((p.x + q.x) / 2) * scale - len / 2, top: ((p.y + q.y) / 2) * scale - 1, width: len, height: 2, backgroundColor: c.primaryStrong, transform: [{ rotate: `${angle}rad` }] }}
            />
          );
        })}
        {CORNERS.map((corner, i) => (
          <Handle
            key={corner}
            label={t(`m.crop.corner.${corner}`)}
            point={quad[i] as Point}
            scale={scale}
            color={c.primaryStrong}
            onMove={(pt) => {
              const cur = quadRef.current;
              if (!cur) return;
              const next = [...cur] as Quad;
              next[i] = pt;
              setQuad(clampQuad(next, page.sourceWidth, page.sourceHeight));
            }}
          />
        ))}
      </View>
      <ChipRow>
        <Chip
          label={t("m.crop.detected")}
          onPress={async () => {
            const a = analyzePage(await sourceImageOf(page), session.mode);
            setQuad(a.quad);
          }}
        />
        <Chip label={t("m.crop.full")} onPress={() => setQuad(fullFrameQuad(page.sourceWidth, page.sourceHeight))} />
        <Chip label={t("m.crop.rotate")} icon="rotate" onPress={() => setRotation(nextRotation(rotation))} />
      </ChipRow>
      <Button title={t("common.done")} loading={busy} onPress={() => void done()} />
    </Screen>
  );
}

function Handle({ point, scale, onMove, label, color }: { point: Point; scale: number; onMove: (p: Point) => void; label: string; color: string }) {
  const start = useRef(point);
  const latest = useRef(point);
  latest.current = point;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          start.current = latest.current;
        },
        onPanResponderMove: (_e, g) => onMove({ x: start.current.x + g.dx / scale, y: start.current.y + g.dy / scale }),
      }),
    [scale],
  );
  const size = touchTarget;
  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityLabel={label}
      style={{ position: "absolute", left: point.x * scale - size / 2, top: point.y * scale - size / 2, width: size, height: size, alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 3, borderColor: color, backgroundColor: "rgba(255,255,255,0.6)" }} />
    </View>
  );
}
