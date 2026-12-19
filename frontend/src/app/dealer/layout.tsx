import { RoleShell } from "@/components/Shell";

export default function DealerLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="dealer">{children}</RoleShell>;
}
