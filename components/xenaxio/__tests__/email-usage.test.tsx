import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ emailApiUsage: vi.fn() }));
vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => (key: string) => key }));
vi.mock("@/lib/xenaxio/api", async (orig) => ({ ...(await orig<typeof import("@/lib/xenaxio/api")>()), xenaxio: mocks }));

import { Usage } from "../email-usage";

describe("Usage (step 154, part E)", () => {
  it("shows today against the limit and the last days, newest first, failed apart", async () => {
    mocks.emailApiUsage.mockResolvedValue({
      today: 950,
      dailyLimit: 1000,
      campaigns: { today: 30, dailyLimit: 500 },
      days: [
        { day: "2026-12-03", count: 40, failed: 0 },
        { day: "2026-12-04", count: 950, failed: 3 },
      ],
    });
    render(<Usage />);
    const today = await screen.findByTestId("usage-today");
    expect(today.textContent).toContain("Heute 950 von 1000 Nachrichten");
    expect(today.querySelector(".bg-destructive")).toBeTruthy();
    expect(screen.getByTestId("usage-campaigns").textContent).toContain("Kampagnen heute: 30 von 500");
    expect(screen.getByText("Letzte 30 Tage: 990 Nachrichten")).toBeTruthy();
    const rows = screen.getByTestId("usage-days").querySelectorAll("li");
    expect(rows[0]!.textContent).toContain("950");
    expect(rows[0]!.textContent).toContain("3✕");
    expect(rows[1]!.textContent).toContain("40");
  });
});
