"use client";
import { AboutData } from "@/components/About";
import { MoonDates } from "@/components/MoonDates";

export default function AdminData() {
  return (
    <>
      <AboutData company={false} />
      <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-6"><MoonDates /></div>
    </>
  );
}
