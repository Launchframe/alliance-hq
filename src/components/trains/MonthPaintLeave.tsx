"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";

import {
  DirtyNavigation,
  useDirtyGuard,
  useDirtyNavigation,
} from "@/components/navigation/DirtyNavigation";

export type MonthPaintDraftSession = {
  dirty: boolean;
  busy: boolean;
  save: () => Promise<boolean>;
  discard: () => void;
};

type MonthPaintLeaveValue = {
  sessionRef: MutableRefObject<MonthPaintDraftSession | null>;
  publishSession: (session: MonthPaintDraftSession | null) => void;
  syncSessionFlags: (flags: { dirty: boolean; busy: boolean }) => void;
  requestLeave: (action: () => void) => void;
};

const MonthPaintLeaveContext = createContext<MonthPaintLeaveValue | null>(null);

function MonthPaintLeaveInner({ children }: { children: ReactNode }) {
  const sessionRef = useRef<MonthPaintDraftSession | null>(null);
  const navigation = useDirtyNavigation();
  const publishSession = useCallback((session: MonthPaintDraftSession | null) => {
    sessionRef.current = session;
  }, []);
  const syncSessionFlags = useCallback(
    (flags: { dirty: boolean; busy: boolean }) => {
      if (!sessionRef.current) return;
      sessionRef.current = { ...sessionRef.current, ...flags };
    },
    [],
  );

  useDirtyGuard(() => {
    const session = sessionRef.current;
    return {
      dirty: Boolean(session?.dirty),
      busy: session?.busy,
      keys: ["pathname"],
      save: async () => {
        const saved = await session?.save();
        if (saved) return;
        // Paint gates and request errors already surface on the page. Close
        // this interrupt so that confirmation or error is reachable, and keep
        // the drafts until the officer finishes or saves again.
        navigation?.store.reset();
      },
      discard: () => {
        session?.discard();
      },
    };
  });

  const requestLeave = useCallback(
    (action: () => void) => {
      if (!navigation) {
        action();
        return;
      }
      navigation.store.request({
        url: navigation.url,
        mode: "replace",
        action,
      });
    },
    [navigation],
  );

  const value = useMemo(
    () => ({ sessionRef, publishSession, syncSessionFlags, requestLeave }),
    [publishSession, requestLeave, syncSessionFlags],
  );

  return (
    <MonthPaintLeaveContext.Provider value={value}>
      {children}
    </MonthPaintLeaveContext.Provider>
  );
}

export function MonthPaintLeaveProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("trains.monthToolbar");
  return (
    <DirtyNavigation
      indexKey="__hqTrainsIndex"
      labels={{
        title: t("unsavedTitle"),
        body: t("unsavedBody"),
        keepEditing: t("unsavedStay"),
        discard: t("discard"),
        save: t("save"),
        saveFailed: t("saveFailed"),
      }}
    >
      <MonthPaintLeaveInner>{children}</MonthPaintLeaveInner>
    </DirtyNavigation>
  );
}

export function useMonthPaintLeave() {
  return useContext(MonthPaintLeaveContext);
}
