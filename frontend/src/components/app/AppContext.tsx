"use client";
import { createContext, useContext } from "react";

export type AppRole = "sr" | "dealer" | "shop";
/** `tab`: the page is one of the bottom menu, so it needs no back arrow. Null on the company pages. */
export const AppCtx = createContext<{ role: AppRole; tab: boolean; wide: boolean } | null>(null);
export const useApp = () => useContext(AppCtx);
