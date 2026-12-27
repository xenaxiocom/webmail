"use client";

// Step 41: the own profile picture in Settings → Account (xenaxio build only).
import { SettingItem } from "@/components/settings/settings-section";
import { AvatarEditor } from "@/components/xenaxio/avatar-editor";
import { XENAXIO_BFF } from "@/lib/xenaxio/bff";
import { useXT } from "@/lib/xenaxio/i18n";
import { useXenaxioMe, useXenaxioMeStore } from "@/lib/xenaxio/me-store";

const GOOGLE_SIGN_UP = "https://accounts.google.com/signup";

/**
 * Step 165: pictures here stay inside the company; Gmail shows the picture of
 * the Google account with the sender's address. Says how to set that up.
 */
function OutsideHint({ email }: { email: string }) {
  const t = useXT();
  return (
    <details className="text-sm" data-testid="picture-outside-hint">
      <summary className="cursor-pointer select-none text-primary hover:underline">{t("avatar.outside_title")}</summary>
      <div className="mt-2 space-y-2 text-muted-foreground">
        <p>{t("avatar.outside_intro")}</p>
        <ol className="list-decimal space-y-1 ps-5 break-words">
          <li>
            {t("avatar.outside_step_account", { email })}{" "}
            <a href={GOOGLE_SIGN_UP} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              {t("avatar.outside_link")}
            </a>
          </li>
          <li>{t("avatar.outside_step_code")}</li>
          <li>{t("avatar.outside_step_photo")}</li>
          <li>{t("avatar.outside_step_test")}</li>
        </ol>
        <p>{t("avatar.outside_note")}</p>
      </div>
    </details>
  );
}

function ProfilePicture() {
  const t = useXT();
  const me = useXenaxioMe();
  if (!me) return null;
  return (
    <>
      <SettingItem label={t("avatar.title")} description={t("avatar.intro")}>
        <AvatarEditor
          target={null}
          url={me.avatarUrl}
          name={me.user.displayName}
          email={me.user.email}
          // Keeps the setting right when the page is opened again.
          onChanged={(avatarUrl) => useXenaxioMeStore.setState((s) => (s.me ? { me: { ...s.me, avatarUrl } } : s))}
        />
      </SettingItem>
      {/* A person without a mailbox (XenRooms) sends no mail. */}
      {me.user.kind !== "chat" && <OutsideHint email={me.user.email} />}
    </>
  );
}

export function ProfilePictureSetting() {
  return XENAXIO_BFF ? <ProfilePicture /> : null;
}
