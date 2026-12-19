import { RoleShell } from "@/components/Shell";

export default function ProductionLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="production">{children}</RoleShell>;
}
