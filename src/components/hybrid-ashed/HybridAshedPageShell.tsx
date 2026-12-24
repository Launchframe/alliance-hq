"use client";

import { PanelLeftClose, PanelRightClose } from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { AshedEmbedPane } from "@/components/hybrid-ashed/AshedEmbedPane";
import { useHybridAshedLayout } from "@/components/hybrid-ashed/useHybridAshedLayout";
import type { HybridAshedPageId } from "@/lib/nav/hybrid-pages";
import { HYBRID_ASHED_PAGES } from "@/lib/nav/hybrid-pages";
import { clampHqRatio } from "@/lib/nav/hybrid-ashed-layout.shared";

type Props = {
  pageId: HybridAshedPageId;
  canUseAshedPane: boolean;
  children: ReactNode;
};

export function HybridAshedPageShell({ pageId, canUseAshedPane, children }: Props) {
  const t = useTranslations("hybridAshed");
  const tNav = useTranslations("nav");
  const page = HYBRID_ASHED_PAGES[pageId];
  const title = tNav(page.labelKey);
  const { prefs, setMobilePane, setHqRatio, setHqCollapsed, setAshedCollapsed } =
    useHybridAshedLayout(pageId);
  const { desktop, mobile } = prefs;
  const dragRef = useRef<{ startX: number; startRatio: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onDividerPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      dragRef.current = { startX: event.clientX, startRatio: desktop.hqRatio };
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    [desktop.hqRatio],
  );

  const onDividerPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      const container = document.getElementById(`hybrid-shell-${pageId}`);
      if (!container) return;
      const width = container.clientWidth;
      if (width <= 0) return;
      const delta = (event.clientX - dragRef.current.startX) / width;
      setHqRatio(clampHqRatio(dragRef.current.startRatio + delta));
    },
    [pageId, setHqRatio],
  );

  const endDividerDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  }, []);

  if (!canUseAshedPane) {
    return <>{children}</>;
  }

  const hqWidth = desktop.ashedCollapsed
    ? "100%"
    : desktop.hqCollapsed
      ? "0%"
      : `${Math.round(desktop.hqRatio * 100)}%`;
  const ashedWidth = desktop.hqCollapsed
    ? "100%"
    : desktop.ashedCollapsed
      ? "0%"
      : `${Math.round((1 - desktop.hqRatio) * 100)}%`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-hq-border bg-hq-surface-muted/60 px-3 py-2 lg:hidden">
        <div
          className="inline-flex rounded-xl border border-hq-border bg-hq-canvas p-1 shadow-sm"
          role="tablist"
          aria-label={t("hqPane")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobile.activePane === "hq"}
            onClick={() => setMobilePane("hq")}
            className={`min-h-10 rounded-lg px-4 py-2 text-sm font-medium ${
              mobile.activePane === "hq"
                ? "bg-hq-accent text-white shadow-sm"
                : "text-hq-fg-muted hover:text-hq-fg"
            }`}
          >
            {t("hqPane")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobile.activePane === "ashed"}
            onClick={() => setMobilePane("ashed")}
            className={`min-h-10 rounded-lg px-4 py-2 text-sm font-medium ${
              mobile.activePane === "ashed"
                ? "bg-hq-accent text-white shadow-sm"
                : "text-hq-fg-muted hover:text-hq-fg"
            }`}
          >
            {t("ashedPane")}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        {mobile.activePane === "hq" ? (
          <div className="min-h-0 flex-1 overflow-auto">{children}</div>
        ) : (
          <AshedEmbedPane path={page.ashedPath} title={title} />
        )}
      </div>

      <div
        id={`hybrid-shell-${pageId}`}
        className={`hidden min-h-0 flex-1 lg:flex ${dragging ? "select-none" : ""}`}
      >
        {!desktop.hqCollapsed ? (
          <div
            className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-hq-border"
            style={{ width: hqWidth }}
          >
            <div className="flex items-center justify-end border-b border-hq-border px-2 py-1">
              <button
                type="button"
                onClick={() => setHqCollapsed(true)}
                className="rounded p-1 text-hq-fg-muted hover:bg-hq-surface-muted hover:text-hq-fg"
                title={t("minimizeHq")}
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setHqCollapsed(false)}
            className="w-8 shrink-0 border-r border-hq-border bg-hq-surface text-xs text-hq-fg-muted hover:text-hq-fg"
            title={t("restoreHq")}
          >
            HQ
          </button>
        )}

        {!desktop.hqCollapsed && !desktop.ashedCollapsed ? (
          <div
            className="relative z-10 w-1 shrink-0 cursor-col-resize bg-hq-border hover:bg-hq-accent/60 before:absolute before:inset-y-0 before:-left-1 before:-right-1 before:content-['']"
            onPointerDown={onDividerPointerDown}
            onPointerMove={onDividerPointerMove}
            onPointerUp={endDividerDrag}
            onPointerCancel={endDividerDrag}
          />
        ) : null}

        {!desktop.ashedCollapsed ? (
          <div className="flex min-h-0 min-w-0 flex-col" style={{ width: ashedWidth }}>
            <div className="flex items-center justify-start border-b border-hq-border px-2 py-1">
              <button
                type="button"
                onClick={() => setAshedCollapsed(true)}
                className="rounded p-1 text-hq-fg-muted hover:bg-hq-surface-muted hover:text-hq-fg"
                title={t("minimizeAshed")}
              >
                <PanelRightClose className="h-4 w-4" />
              </button>
            </div>
            <AshedEmbedPane
              path={page.ashedPath}
              title={title}
              disablePointerEvents={dragging}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAshedCollapsed(false)}
            className="w-8 shrink-0 border-l border-hq-border bg-hq-surface text-xs text-hq-fg-muted hover:text-hq-fg"
            title={t("restoreAshed")}
          >
            A
          </button>
        )}
      </div>
    </div>
  );
}
