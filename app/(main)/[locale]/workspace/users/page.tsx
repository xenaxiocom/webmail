"use client";

import { EmployeesView } from "@/components/xenaxio/employees";
import { WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";

export default function UsersPage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("users.title")} requireAdmin>
      <EmployeesView />
    </WorkspaceShell>
  );
}
