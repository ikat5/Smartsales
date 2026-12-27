"use client";
import { Suspense } from "react";
import { MyShop } from "@/components/MyShop";
import { Loading } from "@/components/ui";

export default function ShopMePage() {
  return <Suspense fallback={<Loading />}><MyShop /></Suspense>;
}
