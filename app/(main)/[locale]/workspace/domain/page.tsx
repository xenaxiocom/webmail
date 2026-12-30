"use client";

import { DomainsView } from "@/components/xenaxio/domains";
import { WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";

export default function DomainPage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("domain.title")} requireAdmin>
      <DomainsView />
    </WorkspaceShell>
  );
}
