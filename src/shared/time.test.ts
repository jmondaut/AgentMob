import { describe, expect, it } from "vitest";
import { timeAgo } from "./time";

describe("timeAgo", () => {
  const now = Date.UTC(2026, 10, 19, 12, 0, 0);
  const ago = (s: number) => timeAgo(now / 1000 - s, now);

  it("counts recent times", () => {
    expect(ago(5)).toBe("just now");
    expect(ago(-30)).toBe("just now"); // clock skew
    expect(ago(5 * 60)).toBe("5 min ago");
    expect(ago(3 * 3600)).toBe("3 h ago");
    expect(ago(30 * 3600)).toBe("yesterday");
    expect(ago(4 * 86400)).toBe("4 days ago");
  });

  it("falls back to a date", () => {
    expect(ago(60 * 86400)).toBe("Sep 20");
    expect(timeAgo(Date.UTC(2024, 0, 2, 12) / 1000, now)).toBe("Jan 2, 2024");
  });
});
