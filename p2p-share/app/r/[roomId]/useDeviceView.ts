"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

export type RoomViewMode = "mobile" | "desktop";

const MOBILE_QUERY =
  "(max-width: 767px), ((hover: none) and (pointer: coarse) and (max-width: 1024px))";

export function useDeviceView() {
  const searchParams = useSearchParams();
  const forcedView = searchParams.get("view");
  const [view, setView] = useState<RoomViewMode | null>(null);

  useEffect(() => {
    if (forcedView === "mobile" || forcedView === "desktop") {
      setView(forcedView);
      return;
    }

    const media = window.matchMedia(MOBILE_QUERY);
    const updateView = () => {
      setView(media.matches ? "mobile" : "desktop");
    };

    updateView();
    media.addEventListener("change", updateView);

    return () => {
      media.removeEventListener("change", updateView);
    };
  }, [forcedView]);

  return view;
}
