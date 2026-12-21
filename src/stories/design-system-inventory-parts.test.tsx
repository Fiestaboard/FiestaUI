import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AllComponents,
  SectionsPart1,
  SectionsPart2,
  SectionsPart3,
  SectionsPart4,
  SectionsPart5,
  SectionsPart6,
} from "./design-system-inventory.stories";

/*
 * The test-runner skips AllComponents (`!test`, see the story) and scans
 * SectionsPart1…6 instead. That is only safe while the parts render exactly
 * the sections AllComponents does, each once, and the page header somewhere.
 * If a part goes missing or the split drops a section, that section would
 * silently leave the accessibility scan; this fails instead.
 */
const PARTS = [SectionsPart1, SectionsPart2, SectionsPart3, SectionsPart4, SectionsPart5, SectionsPart6];

const sectionIds = (Story: () => React.ReactElement) => {
  const { container } = render(<Story />);
  const ids = [...container.querySelectorAll("section[id^='inv-section-']")].map((s) => s.id);
  // Demos have headings of their own; the page header is the one naming the page.
  const headers = [...container.querySelectorAll("h1")].filter((h) => h.textContent === "Component Inventory").length;
  cleanup();
  return { ids, headers };
};

describe("Foundations/Inventory accessibility parts", () => {
  afterEach(() => vi.restoreAllMocks());

  it("together render every AllComponents section exactly once, and the header once", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const all = sectionIds(AllComponents);
    expect(all.headers).toBe(1);
    expect(all.ids.length).toBeGreaterThanOrEqual(PARTS.length);
    const parts = PARTS.map(sectionIds);
    const covered = parts.flatMap((p) => p.ids);
    expect([...covered].sort()).toEqual([...all.ids].sort());
    expect(new Set(covered).size).toBe(covered.length);
    expect(parts.map((p) => p.headers)).toEqual([1, 0, 0, 0, 0, 0]);
    // Every part scans something: an empty part would be a test that checks nothing.
    for (const p of parts) expect(p.ids.length).toBeGreaterThan(0);
    // It renders the whole catalogue twice (once whole, once in parts): 7.9 s
    // under coverage on CI, past vitest's 5 s default.
  }, 30_000);

  it("keeps AllComponents out of the test-runner and the parts out of the docs page", () => {
    expect(AllComponents.tags).toEqual(["!test"]);
    for (const Part of PARTS) expect(Part.tags).toEqual(["!autodocs"]);
  });
});
