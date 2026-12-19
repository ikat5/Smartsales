import { Empty, Page } from "@/components/ui";

export default function SrPage() {
  return (
    <Page title="Today" icon="route">
      <Empty title="No market for today yet">Your market, its routes and shops will show here.</Empty>
    </Page>
  );
}
