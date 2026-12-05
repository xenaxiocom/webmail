"use client";

// Step 154: the email API — keys for the company's programs and the suppression list (admin).
import { EmailApiView } from "@/components/xenaxio/email-api";
import { WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";

export default function EmailApiPage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("emailApi.title")} backHref="/workspace" requireAdmin>
      <EmailApiView />
    </WorkspaceShell>
  );
}
