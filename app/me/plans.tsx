/** Plans (§10): all features are free; Plus is cloud + AI. Purchases arrive with accounts. */
import { PLUS_TRIAL_DAYS } from "@freedomscan/schema";
import { Stack } from "expo-router";
import { fromMinorUnits } from "../../src/lib/i18n/format.ts";
import { useApp } from "../../src/state/app.tsx";
import { Badge, Banner, Row, Screen, Section, Txt } from "../../src/ui/kit.tsx";

export default function Plans() {
  const { t, i18n, profile } = useApp();
  const price = (amount: number, currency: string) => i18n.money(fromMinorUnits(amount, currency), currency);
  return (
    <Screen>
      <Stack.Screen options={{ title: t("nav.plan") }} />
      <Txt v="headline">{t("plan.headline")}</Txt>
      <Txt v="secondary">{t("plan.noTraps")}</Txt>
      <Banner kind="info" text={t("m.me.planSoon")} />
      <Section>
        <Row title={t("plan.free")} right={<Badge tone="success" label={t("plan.current")} />} />
        {profile.plans.map((p) => {
          const parts = [
            p.yearly != null ? t("plan.perYear", { price: price(p.yearly, p.currency) }) : null,
            p.monthly != null ? t("plan.orPerMonth", { price: price(p.monthly, p.currency) }) : null,
          ].filter(Boolean);
          return <Row key={p.plan} title={t(`plan.${p.plan}`)} subtitle={parts.join(" ")} />;
        })}
      </Section>
      <Txt v="footnote">{t("plan.trial", { days: PLUS_TRIAL_DAYS })}</Txt>
      <Section title={t("plan.howToCancel")}>
        <Txt v="secondary">{t("plan.cancelInfo")}</Txt>
      </Section>
    </Screen>
  );
}
