"use client";

import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

const ragWizardPath = "/admin/rag-wizard";

export default function AdminRouteCache({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isRagWizard = pathname === ragWizardPath;
  const [ragWizard, setRagWizard] = useState<ReactNode | null>(() => isRagWizard ? children : null);

  if (isRagWizard && ragWizard !== children) {
    setRagWizard(children);
  }

  return <>
    <div hidden={!isRagWizard}>{ragWizard}</div>
    {!isRagWizard && <div>{children}</div>}
  </>;
}
