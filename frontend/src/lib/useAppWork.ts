"use client";
import { useEffect, useState } from "react";
import { appBridge, readAppWork, type AppWork } from "./phoneApp";

/** Start and Stop work of the Android app, for the page to show; null where the app does not offer it. */
export function useAppWork(): AppWork | null {
  const [w, setW] = useState<AppWork | null>(null);
  useEffect(() => {
    const read = () => setW(readAppWork(appBridge()));
    read();
    window.addEventListener("ss_work", read);
    return () => window.removeEventListener("ss_work", read);
  }, []);
  return w;
}
