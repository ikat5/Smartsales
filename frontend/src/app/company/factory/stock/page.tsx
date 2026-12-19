import { Empty, Page } from "@/components/ui";

export default function CompanyFactoryStockPage() {
  return (
    <Page title="Company stock" icon="box">
      <Empty title="No company stock yet">Opening, produced, sold, damaged and closing cartons per product will show here.</Empty>
    </Page>
  );
}
