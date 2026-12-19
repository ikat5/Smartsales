import { Empty, Page } from "@/components/ui";

export default function CompanyFactoryPage() {
  return (
    <Page title="Production" icon="building">
      <Empty title="No production entries yet">Daily raw materials, finished goods and wastage will show here.</Empty>
    </Page>
  );
}
