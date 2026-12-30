"use client";

// AI of the company (C2, I8, scenario 8). Step 167 D: the page says it in
// everyday terms; models and numbers are under Advanced.
import { AiOverview } from "@/components/xenaxio/ai-overview";
import { FreeTranslationSettings } from "@/components/xenaxio/translation-settings";
import { Notice } from "@/components/xenaxio/ui";
import { useMe, WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";

/** Step 110: XenRooms Free comes without the AI (step 97): the page says where it is. */
function AiBody() {
  const t = useXT();
  const me = useMe();
  if (me.tenant.product === "rooms" && me.tenant.plan === "free") {
    return (
      <div className="space-y-4">
        <Notice kind="info">{t("workspace.rooms_ai_free")}</Notice>
        {/* Step 140: translating messages works in Free too, with a monthly allowance. */}
        <FreeTranslationSettings />
      </div>
    );
  }
  return <AiOverview />;
}

export default function AiAdminPage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("aiadmin.title")} requireAdmin>
      <AiBody />
    </WorkspaceShell>
  );
}
