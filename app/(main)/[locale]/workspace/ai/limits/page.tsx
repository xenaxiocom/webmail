"use client";

// Step 167 D: the technical settings of the company's AI.
import { AiLimits } from "@/components/xenaxio/ai-limits";
import { WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";

export default function AiLimitsPage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("aiadmin.limits_title")} requireAdmin>
      <AiLimits />
    </WorkspaceShell>
  );
}
