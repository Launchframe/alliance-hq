import { getLocale } from "next-intl/server";

import { DiscordBotHelpGuide } from "@/components/guides/DiscordBotHelpGuide";
import { Link } from "@/i18n/navigation";
import { loadDiscordBotHelpState } from "@/lib/guides/discord-bot-help.server";
import { standalonePageMetadata } from "@/lib/metadata/generate-page-metadata.server";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    discordLinked?: string;
    discordLinkError?: string;
  }>;
};

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "guides.discordBotHelp" });
  const meta = standalonePageMetadata(t("title"));
  return { ...meta, description: t("metaDescription") };
}

export default async function DiscordBotCommandsGuidePage({
  params,
  searchParams,
}: Props) {
  await params;
  const locale = await getLocale();
  const resolvedSearch = await searchParams;
  const tHub = await getTranslations("guides.discordBot");
  const guide = await loadDiscordBotHelpState(resolvedSearch);

  const linkedAtFormatted =
    guide.linkedAt != null
      ? guide.linkedAt.toLocaleDateString(locale, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : null;

  return (
    <div className="min-w-0">
      <p className="mb-6 text-xs text-hq-fg-muted">
        <Link
          href="/guides/discord-bot"
          className="text-hq-accent hover:underline"
        >
          {tHub("hub.title")}
        </Link>
      </p>
      <DiscordBotHelpGuide guide={guide} linkedAtFormatted={linkedAtFormatted} />
    </div>
  );
}