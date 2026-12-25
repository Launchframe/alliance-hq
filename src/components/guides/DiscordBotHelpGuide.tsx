"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";

import { DiscordBotHelpLinkButton } from "@/components/guides/DiscordBotHelpLinkButton";
import { Link } from "@/i18n/navigation";
import type { DiscordBotHelpGuideState } from "@/lib/guides/discord-bot-help.server";
import {
  DISCORD_BOT_HELP_AUTH_CALLBACK,
  DISCORD_BOT_HELP_DOCUMENTED_COMMANDS,
  DISCORD_BOT_HELP_LINK_COMPLETE_PATH,
  DISCORD_BOT_HELP_STARTER_COMMANDS,
  DISCORD_HELP_SHOW_FREDBOT_190,
  type DiscordBotHelpReferenceCategoryId,
} from "@/lib/guides/discord-bot-help.shared";

type Props = {
  guide: DiscordBotHelpGuideState;
  linkedAtFormatted: string | null;
};

function CommandCode({ name }: { name: string }) {
  return (
    <code className="rounded border border-hq-border bg-hq-surface-muted px-1.5 py-0.5 font-mono text-xs text-hq-fg">
      /{name}
    </code>
  );
}

export function DiscordBotHelpGuide({ guide, linkedAtFormatted }: Props) {
  const t = useTranslations("guides.discordBotHelp");
  const tAccount = useTranslations("account");

  const linkErrorMessage =
    guide.linkError === "no_oauth"
      ? tAccount("discordLinkErrorNoOAuth")
      : guide.linkError
        ? tAccount("discordLinkErrorGeneric")
        : null;

  const categoryIds = Object.keys(
    DISCORD_BOT_HELP_DOCUMENTED_COMMANDS,
  ) as DiscordBotHelpReferenceCategoryId[];

  return (
    <div className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-10 pb-12">
      <header className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {t("title")}
        </h1>
        <p className="text-sm leading-relaxed text-hq-fg-muted sm:text-base">
          {t("intro")}
        </p>
      </header>

      {guide.state === "logged-out" ? (
        <section className="rounded-xl border border-hq-border bg-hq-surface p-5 sm:p-6">
          <h2 className="text-lg font-medium">{t("stateA.cardTitle")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-hq-fg-muted">
            {t("stateA.cardBody")}
          </p>
          <Link
            href={DISCORD_BOT_HELP_AUTH_CALLBACK}
            className="mt-4 inline-flex rounded-lg border border-hq-accent bg-hq-accent px-4 py-2 text-sm font-medium text-hq-selected-fg hover:opacity-90"
          >
            {t("stateA.signInCta")}
          </Link>
        </section>
      ) : null}

      {guide.state === "unlinked" || guide.state === "finish-link" ? (
        <section className="rounded-xl border border-hq-border bg-hq-surface p-5 sm:p-6">
          <p className="text-xs font-medium uppercase tracking-wide text-hq-fg-muted">
            {t("stateB.eyebrow")}
          </p>
          <h2 className="mt-1 text-lg font-medium">{t("stateB.cardTitle")}</h2>
          <p className="mt-2 text-sm leading-relaxed text-hq-fg-muted">
            {t("stateB.cardBody")}
          </p>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-hq-fg-muted">
            <li>{t("stateB.step1")}</li>
            <li>{t("stateB.step2")}</li>
            <li>{t("stateB.step3")}</li>
          </ol>
          {linkErrorMessage ? (
            <p className="mt-3 text-sm text-hq-danger">{linkErrorMessage}</p>
          ) : null}
          {guide.linkNotice === "linked" ? (
            <p className="mt-3 text-sm text-hq-green">{t("notices.linked")}</p>
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {guide.needsSignInForLink ? (
              <Link
                href={DISCORD_BOT_HELP_AUTH_CALLBACK}
                className="inline-flex rounded-lg border border-hq-accent bg-hq-accent px-4 py-2 text-sm font-medium text-hq-selected-fg hover:opacity-90"
              >
                {t("stateB.signInToLinkCta")}
              </Link>
            ) : guide.state === "finish-link" ? (
              <Link
                href={DISCORD_BOT_HELP_LINK_COMPLETE_PATH}
                className="inline-flex rounded-lg border border-hq-discord bg-hq-discord px-4 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                {t("stateBFinish.finishCta")}
              </Link>
            ) : (
              <DiscordBotHelpLinkButton disabled={!guide.discordAvailable} />
            )}
          </div>
          {!guide.discordAvailable && !guide.needsSignInForLink ? (
            <p className="mt-3 text-sm text-hq-fg-muted">
              {t("stateB.discordUnavailable")}
            </p>
          ) : null}
          <p className="mt-4 text-sm text-hq-fg-muted">{t("stateB.discordLinkAlt")}</p>
        </section>
      ) : null}

      {guide.state === "linked" ? (
        <section className="rounded-xl border border-hq-green/40 bg-hq-green/10 p-5 sm:p-6">
          <div className="flex items-start gap-2">
            <Check className="mt-0.5 h-5 w-5 shrink-0 text-hq-green" aria-hidden />
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium text-hq-fg">
                {t("stateC.bannerPrefix")}{" "}
                <strong>
                  {guide.linkedDisplayName ?? t("stateC.nameFallback")}
                </strong>
                {t("stateC.bannerSuffix")}
              </p>
              {guide.discordUsername ? (
                <p className="text-sm text-hq-fg-muted">
                  @{guide.discordUsername}
                </p>
              ) : null}
              {linkedAtFormatted ? (
                <p className="text-sm text-hq-fg-muted">
                  {t("stateC.linkedOn", { date: linkedAtFormatted })}
                </p>
              ) : null}
              <p className="text-sm">
                <Link href="/account" className="text-hq-accent hover:underline">
                  {t("stateC.accountSettingsLink")}
                </Link>
              </p>
            </div>
          </div>
          {guide.linkNotice === "linked" ? (
            <p className="mt-3 text-sm text-hq-green">{t("notices.linked")}</p>
          ) : null}
          {!guide.hasLinkedCommander ? (
            <p className="mt-4 text-sm leading-relaxed text-hq-fg-muted">
              {t("stateC.commanderReminder")}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-4">
        <h2 className="text-lg font-medium">{t("starter.heading")}</h2>
        <p className="text-sm leading-relaxed text-hq-fg-muted">
          {t("starter.intro")}
        </p>
        <div className="overflow-x-auto rounded-xl border border-hq-border">
          <table className="w-full min-w-0 text-left text-sm">
            <thead>
              <tr className="border-b border-hq-border bg-hq-surface-muted">
                <th className="px-4 py-2 font-medium">
                  {t("starter.commandColumn")}
                </th>
                <th className="px-4 py-2 font-medium">
                  {t("starter.descriptionColumn")}
                </th>
              </tr>
            </thead>
            <tbody>
              {DISCORD_BOT_HELP_STARTER_COMMANDS.map((command) => (
                <tr
                  key={command}
                  className="border-b border-hq-border last:border-0"
                >
                  <td className="px-4 py-3 align-top">
                    <CommandCode name={command} />
                  </td>
                  <td className="px-4 py-3 align-top text-hq-fg-muted">
                    {t(`starter.commands.${command}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {guide.state === "logged-out" ? (
          <p className="text-sm text-hq-fg-muted">{t("stateA.officerHint")}</p>
        ) : null}
      </section>

      {guide.showOfficer && guide.state !== "logged-out" ? (
        <section className="space-y-4 rounded-xl border border-hq-border bg-hq-surface p-5 sm:p-6">
          <h2 className="text-lg font-medium">{t("officer.heading")}</h2>
          <p className="text-sm leading-relaxed text-hq-fg-muted">
            {DISCORD_HELP_SHOW_FREDBOT_190
              ? t("officer.introFredBot")
              : t("officer.introCurrent")}
          </p>
          <p className="text-sm leading-relaxed text-hq-fg-muted">
            {t("officer.prerequisite")}
          </p>
          <div className="space-y-4 text-sm">
            <div>
              <p className="font-medium">
                <CommandCode name="commend" />
                <span className="ml-2">{t("officer.commendTitle")}</span>
              </p>
              <p className="mt-1 text-hq-fg-muted">{t("officer.commendBody")}</p>
            </div>
            <div>
              <p className="font-medium">
                <CommandCode name="violation" />
                <span className="ml-2">{t("officer.violationTitle")}</span>
              </p>
              <p className="mt-1 text-hq-fg-muted">{t("officer.violationBody")}</p>
            </div>
            {DISCORD_HELP_SHOW_FREDBOT_190 ? (
              <div>
                <p className="font-medium">
                  <CommandCode name="chastise" />
                  <span className="ml-2">{t("officer.chastiseTitle")}</span>
                </p>
                <p className="mt-1 text-hq-fg-muted">{t("officer.chastiseBody")}</p>
              </div>
            ) : null}
          </div>
          {DISCORD_HELP_SHOW_FREDBOT_190 ? (
            <>
              <h3 className="text-base font-medium">
                {t("officer.draftingHeading")}
              </h3>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-hq-fg-muted">
                <li>{t("officer.draftingStep1")}</li>
                <li>{t("officer.draftingStep2")}</li>
                <li>{t("officer.draftingStep3")}</li>
                <li>{t("officer.draftingStep4")}</li>
              </ol>
              <h3 className="text-base font-medium">{t("lockdown.heading")}</h3>
              <p className="text-sm text-hq-fg-muted">{t("lockdown.forbidden")}</p>
              <p className="text-sm text-hq-fg-muted">{t("lockdown.hours")}</p>
              <p className="text-sm text-hq-fg-muted">
                {t("lockdown.followLeadership")}
              </p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-hq-fg-muted">
                <li>{t("lockdown.markLockdown")}</li>
                <li>{t("lockdown.strikes")}</li>
                <li>{t("lockdown.noWaiver")}</li>
                <li>{t("lockdown.firstStrike")}</li>
                <li>{t("lockdown.secondStrike")}</li>
              </ul>
            </>
          ) : (
            <p className="text-sm text-hq-fg-muted">
              {t("officer.privateNoteCurrent")}
            </p>
          )}
          <p className="text-sm text-hq-fg-muted">{t("officer.otherCommands")}</p>
        </section>
      ) : null}

      <details className="rounded-xl border border-hq-border bg-hq-surface p-5 sm:p-6">
        <summary className="cursor-pointer text-lg font-medium">
          {t("reference.heading")}
        </summary>
        <p className="mt-4 text-sm text-hq-fg-muted">{t("reference.intro")}</p>
        <ul className="mt-4 space-y-4">
          {categoryIds.map((categoryId) => (
            <li key={categoryId}>
              <h3 className="text-sm font-medium">
                {t(`reference.categories.${categoryId}`)}
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-hq-fg-muted">
                {DISCORD_BOT_HELP_DOCUMENTED_COMMANDS[categoryId]
                  .map((cmd) => `/${cmd}`)
                  .join(", ")}
              </p>
            </li>
          ))}
        </ul>
      </details>

      <p className="text-sm text-hq-fg-muted">
        <Link
          href="/guides/discord-bot"
          className="text-hq-accent hover:underline"
        >
          {t("setupGuideLink")}
        </Link>
      </p>
    </div>
  );
}