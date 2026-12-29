import { redirect } from "next/navigation";

/** Emergencies are shown inside the salesman's route details. Old links and saved news still open the right page. */
export default async function DealerEmergenciesPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  redirect(id && /^\d+$/.test(id) ? `/dealer/live?emergency=${id}` : "/dealer/live");
}
