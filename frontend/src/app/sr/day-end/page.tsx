import { redirect } from "next/navigation";

/** The day ends by itself when the dealer accepts the goods and the money. Old links open that page. */
export default function DayEndPage() {
  redirect("/sr/closing");
}
