import { Empty, Page } from "@/components/ui";

export default function CompanyFieldLivePage() {
  return (
    <Page title="Live map" icon="info">
      <Empty title="No salesman is on the map yet">Salesmen who checked in today will show here.</Empty>
    </Page>
  );
}
