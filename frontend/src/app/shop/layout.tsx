import { RoleShell } from "@/components/Shell";
import "../sr/sr.css";

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleShell role="shop">
      <div className="sr-field">{children}</div>
    </RoleShell>
  );
}
