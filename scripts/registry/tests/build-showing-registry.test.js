const { buildShowingRegistry } = require("../index");
const { silenceConsoleLog } = require("../../../common/test-utils");

const RELEASE = "20260808.180256";
const TIME = new Date("2026-08-08T18:00:00Z").getTime();
const DAY = 24 * 60 * 60 * 1000;

const showing = ({ performances = { "": TIME }, ...overrides } = {}) => ({
  venueId: "a.com",
  title: "Japanese Film Club: Tampopo",
  category: "movie",
  url: "https://a.com/tampopo",
  performances: new Map(Object.entries(performances)),
  ...overrides,
});

const present = (entries) => new Map(Object.entries(entries));

const registry = (showings, release = "20260807.174932") => ({
  metadata: { release },
  showings,
});

silenceConsoleLog();

describe("buildShowingRegistry", () => {
  it("records what each listed showing was called, where, and when", () => {
    const result = buildShowingRegistry({
      present: present({
        "a.com-1": showing({
          performances: { "": TIME, "Japanese Film Club": TIME + DAY },
        }),
      }),
      release: RELEASE,
    });

    expect(result.showings).toEqual({
      "a.com-1": {
        venueId: "a.com",
        title: "Japanese Film Club: Tampopo",
        category: "movie",
        url: "https://a.com/tampopo",
        lastSeen: RELEASE,
        performances: [
          { time: TIME },
          { time: TIME + DAY, notes: "Japanese Film Club" },
        ],
      },
    });
    expect(result.metadata).toEqual({
      release: RELEASE,
      retentionDays: 365,
      showingCount: 1,
    });
  });

  it("carries forward a showing that has gone", () => {
    const gone = {
      venueId: "b.com",
      title: "Bar Trash: Showgirls",
      category: "movie",
      lastSeen: "20260801.061345",
      performances: [{ time: TIME - 7 * DAY }],
    };

    const result = buildShowingRegistry({
      present: present({ "a.com-1": showing() }),
      previousRegistry: registry({ "b.com-1": gone }),
      release: RELEASE,
    });

    expect(result.showings["b.com-1"]).toEqual(gone);
    expect(Object.keys(result.showings)).toEqual(["a.com-1", "b.com-1"]);
  });

  // A note can come and go between runs - a club runs one night of a film's
  // run - so a note seen before is kept with its time.
  it("keeps the latest time under every note the showing has carried", () => {
    const result = buildShowingRegistry({
      present: present({
        "a.com-1": showing({ performances: { "": TIME + DAY } }),
      }),
      previousRegistry: registry({
        "a.com-1": {
          venueId: "a.com",
          title: "Tampopo",
          lastSeen: "20260807.174932",
          performances: [
            { time: TIME + 2 * DAY },
            { time: TIME - DAY, notes: "Japanese Film Club" },
          ],
        },
      }),
      release: RELEASE,
    });

    expect(result.showings["a.com-1"].performances).toEqual([
      { time: TIME + 2 * DAY },
      { time: TIME - DAY, notes: "Japanese Film Club" },
    ]);
    expect(result.showings["a.com-1"].title).toBe(
      "Japanese Film Club: Tampopo",
    );
  });

  it("drops a showing gone for longer than the retention window", () => {
    const result = buildShowingRegistry({
      present: present({}),
      previousRegistry: registry({
        "old.com-1": {
          venueId: "old.com",
          title: "Old",
          lastSeen: "20250801.061345",
          performances: [{ time: TIME - 372 * DAY }],
        },
      }),
      release: RELEASE,
    });

    expect(result.showings).toEqual({});
  });

  // So a backfill can fold older releases straight into the published
  // registry, as it can the venue registry.
  describe("folding an older release", () => {
    const later = {
      venueId: "a.com",
      title: "Tampopo (4K restoration)",
      category: "movie",
      lastSeen: "20260810.061345",
      performances: [{ time: TIME + 2 * DAY }],
    };

    it("keeps the later description and release, and adds the older notes", () => {
      const result = buildShowingRegistry({
        present: present({
          "a.com-1": showing({ performances: { "Japanese Film Club": TIME } }),
        }),
        previousRegistry: registry({ "a.com-1": later }, "20260810.061345"),
        release: RELEASE,
      });

      expect(result.metadata.release).toBe("20260810.061345");
      expect(result.showings["a.com-1"]).toEqual({
        ...later,
        performances: [
          { time: TIME + 2 * DAY },
          { time: TIME, notes: "Japanese Film Club" },
        ],
      });
    });

    it("adds nothing from before the retention window", () => {
      const result = buildShowingRegistry({
        present: present({ "a.com-2": showing() }),
        previousRegistry: registry({}, "20270901.061345"),
        release: RELEASE,
      });

      expect(result.showings).toEqual({});
    });
  });

  it("refuses a release tag it cannot date", () => {
    expect(() =>
      buildShowingRegistry({ present: present({}), release: "latest" }),
    ).toThrow(/release tag "latest"/);
  });

  it("refuses a carried-forward entry it cannot date", () => {
    expect(() =>
      buildShowingRegistry({
        present: present({}),
        previousRegistry: registry({
          "a.com-1": { venueId: "a.com", title: "?", performances: [] },
        }),
        release: RELEASE,
      }),
    ).toThrow(/a\.com-1 has an unparseable lastSeen/);
  });
});
