"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

import { Dialog } from "@/components/ui/dialog";
import { notifyAllianceSessionContextChanged } from "@/lib/alliance/session-context-sync.shared";
import type { SessionAllianceOption } from "@/lib/alliance/types";

type Props = {
  alliances: SessionAllianceOption[];
};

export function AllianceMembershipManagementCard({ alliances }: Props) {
  const t = useTranslations("account.allianceManagement");
  const tLeave = useTranslations("alliancePicker");
  const [rows, setRows] = useState(alliances);
  const [leaveTarget, setLeaveTarget] = useState<SessionAllianceOption | null>(
    null,
  );
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const submitLeave = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!leaveTarget) return;
      setLeaving(true);
      setLeaveError(null);
      try {
        const res = await fetch("/api/settings/alliance-membership/leave", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ allianceId: leaveTarget.id }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          currentAllianceId?: string | null;
        };
        if (!res.ok) {
          setLeaveError(
            data.error === "last_owner"
              ? tLeave("lastOwner")
              : tLeave("leaveFailed"),
          );
          return;
        }
        if (data.currentAllianceId) {
          notifyAllianceSessionContextChanged(data.currentAllianceId);
        }
        setRows((current) =>
          current.filter((row) => row.id !== leaveTarget.id),
        );
        setLeaveTarget(null);
        window.location.reload();
      } catch {
        setLeaveError(tLeave("leaveFailed"));
      } finally {
        setLeaving(false);
      }
    },
    [leaveTarget, tLeave],
  );

  const leaveTag = leaveTarget
    ? (leaveTarget.tag ?? leaveTarget.slug)
    : "";

  return (
    <section
      aria-labelledby="alliance-membership-heading"
      className="rounded-xl border border-hq-border bg-hq-surface p-4 sm:p-6"
    >
      <div>
        <h2
          id="alliance-membership-heading"
          className="text-lg font-semibold text-hq-fg"
        >
          {t("title")}
        </h2>
        <p className="text-sm text-hq-fg-muted">{t("body")}</p>
      </div>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-hq-fg-muted">{t("empty")}</p>
      ) : (
        <ul className="mt-4 divide-y divide-hq-border border-t border-hq-border">
          {rows.map((alliance) => {
            const tag = alliance.tag ?? alliance.slug;
            const blocked = alliance.leaveBlockedReason === "last_owner";
            return (
              <li
                key={alliance.id}
                className="flex flex-wrap items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-hq-fg">
                    {tag}
                    {alliance.name && alliance.name !== tag ? (
                      <span className="font-normal text-hq-fg-muted">
                        {" "}
                        — {alliance.name}
                      </span>
                    ) : null}
                  </p>
                  {alliance.roleName ? (
                    <p className="mt-0.5 text-xs capitalize text-hq-fg-muted">
                      {alliance.roleName}
                    </p>
                  ) : null}
                  {blocked ? (
                    <p className="mt-1 text-xs text-hq-fg-subtle">
                      {tLeave("lastOwner")}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={leaving || blocked}
                  data-testid={`leave-alliance-${alliance.id}`}
                  onClick={() => {
                    setLeaveError(null);
                    setLeaveTarget(alliance);
                  }}
                  className="shrink-0 rounded-lg border border-hq-danger px-3 py-1.5 text-sm text-hq-danger hover:bg-[#f8514920] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {tLeave("leaveAlliance", { tag })}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={leaveTarget !== null}
        onOpenChange={(open) => {
          if (!open && !leaving) {
            setLeaveTarget(null);
            setLeaveError(null);
          }
        }}
        title={
          leaveTarget
            ? tLeave("leaveConfirmTitle", { tag: leaveTag })
            : undefined
        }
        data-testid="leave-alliance-dialog"
      >
        {leaveTarget ? (
          <form
            onSubmit={(event) => void submitLeave(event)}
            className="space-y-3"
          >
            <h2 className="text-base font-medium text-hq-fg">
              {tLeave("leaveConfirmTitle", { tag: leaveTag })}
            </h2>
            <p className="text-sm text-hq-fg-muted">
              {tLeave("leaveConfirmBody", { tag: leaveTag })}
            </p>
            {leaveError ? (
              <p className="text-sm text-hq-danger" role="alert">
                {leaveError}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={leaving}
              className="rounded-lg bg-hq-danger-emphasis px-3 py-2 text-sm font-medium text-white hover:bg-hq-danger disabled:opacity-50"
            >
              {tLeave("leaveConfirm")}
            </button>
          </form>
        ) : null}
      </Dialog>
    </section>
  );
}
