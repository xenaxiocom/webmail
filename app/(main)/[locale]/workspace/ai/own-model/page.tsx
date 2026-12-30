"use client";

// Step 44: the company's own AI model; step 167 D: the form and the guide on one page.
import { AiOwnModel } from "@/components/xenaxio/ai-own-model";
import { WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";

export default function OwnModelPage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("ownmodel.title")} requireAdmin>
      <AiOwnModel />
    </WorkspaceShell>
  );
}
