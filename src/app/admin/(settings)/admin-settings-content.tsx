"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export default function AdminSettingsContent({ children, ragWizard }: { children: ReactNode; ragWizard: ReactNode }) {
  const isRagWizard = usePathname() === "/admin/rag-wizard";

  return <>
    <div hidden={!isRagWizard}>{ragWizard}</div>
    <div hidden={isRagWizard}>{children}</div>
  </>;
}
