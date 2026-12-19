import { Empty, Page } from "@/components/ui";

export default function DealerPage() {
  return (
    <Page title="Orders" icon="box">
      <Empty title="No orders yet">Shop orders to deliver will show here.</Empty>
    </Page>
  );
}
