import { RoleShell } from "@/components/Shell";

export default function SrLayout({ children }: { children: React.ReactNode }) {
  return <RoleShell role="sr">{children}</RoleShell>;
}
