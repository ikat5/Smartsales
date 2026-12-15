"use client";
import { useState } from "react";

/** Shows a new sign-in once, with a copy button. The password is not stored anywhere in the app. */
export function Credentials({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm" data-testid="credentials">
      <div className="font-semibold text-emerald-900">Give these sign-in details to the user</div>
      <p className="mt-0.5 text-xs text-emerald-800">The password is shown only now. Copy it before closing.</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-emerald-800">Email</dt><dd className="font-mono" data-testid="cred-email">{email}</dd>
        <dt className="text-emerald-800">Password</dt><dd className="font-mono" data-testid="cred-password">{password}</dd>
      </dl>
      <div className="mt-3 flex gap-2">
        <button className="rounded-lg bg-emerald-700 px-3 py-1.5 text-white hover:bg-emerald-800" onClick={() => navigator.clipboard?.writeText(`Email: ${email}\nPassword: ${password}`).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
        <button className="rounded-lg px-3 py-1.5 text-emerald-900 ring-1 ring-emerald-300 hover:bg-emerald-100" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
