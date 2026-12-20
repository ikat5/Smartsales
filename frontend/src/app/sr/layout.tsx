import { LocationGate } from "@/components/LocationGate";
import { RoleShell } from "@/components/Shell";
import "./sr.css";

export default function SrLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleShell role="sr">
      <div className="sr-field">
        <LocationGate>{children}</LocationGate>
      </div>
    </RoleShell>
  );
}
