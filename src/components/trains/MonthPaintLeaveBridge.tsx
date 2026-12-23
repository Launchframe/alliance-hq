"use client";

import { useEffect, type MutableRefObject } from "react";

import { useMonthPaintLeave } from "@/components/trains/MonthPaintLeave";

export function MonthPaintLeaveBridge({
  requestRef,
}: {
  requestRef: MutableRefObject<(action: () => void) => void>;
}) {
  const leave = useMonthPaintLeave();

  useEffect(() => {
    requestRef.current = leave?.requestLeave ?? ((action) => action());
    return () => {
      requestRef.current = (action) => action();
    };
  }, [leave, requestRef]);

  return null;
}
