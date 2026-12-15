import { CompanyShell } from "@/components/Shell";

export default function CompanyLayout({ children }: { children: React.ReactNode }) {
  return <CompanyShell>{children}</CompanyShell>;
}
