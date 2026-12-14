/** @jest-environment setup-polly-jest/jest-environment-node */
const fs = require("node:fs");
const path = require("node:path");
const { setupPolly, schemaValidate } = require("../../../common/test-utils");
const {
  sortAndFilterMovies,
  removeMatchingHints,
  addTestCategory,
} = require("../../../common/utils");
const { retrieve, transform, attributes } = require("..");

const isRecording = false;

// The venue deletes some events once they've run, so a recording can't hold
// a screening for long. This is the page for one it listed in November 2026,
// as the Wayback Machine captured it while it was on sale:
// https://web.archive.org/web/20261113204752/https://www.woolwich.works/events/priscilla-queen-of-the-desert
const priscillaUrl =
  "https://www.woolwich.works/events/priscilla-queen-of-the-desert";
const priscillaPage = fs.readFileSync(
  path.join(__dirname, "fixtures", "priscilla-queen-of-the-desert.html"),
  "utf8",
);

// What the venue's availability endpoint answered for Priscilla's one
// performance (instance 3727089) on 14 December 2026, after it had played
const priscillaAvailability = {
  3727089: {
    available: 61,
    wheelchairAvailable: 0,
    specialAvailable: 0,
    availabilityOverride: "syncValue",
  },
};

const transformPriscilla = (availability = priscillaAvailability) =>
  transform(
    {
      hits: [],
      moviePages: {
        [priscillaUrl]: { moviePage: priscillaPage, availability },
      },
    },
    {},
  );

describe(attributes.name, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-12-14"));

  it(
    "retrieve and transform",
    async () => {
      const { hits, moviePages } = await retrieve();

      // Nothing was in the screening category when this was recorded - the
      // venue goes months without one
      expect(hits).toHaveLength(0);
      expect(Object.keys(moviePages)).toHaveLength(0);

      const output = sortAndFilterMovies(
        await transform({ hits, moviePages }, {}),
      );
      const data = JSON.parse(JSON.stringify(output))
        .map(removeMatchingHints)
        .map(addTestCategory);

      expect(data).toHaveLength(0);
      expect(schemaValidate(data)).toBe(true);
      expect(data).toMatchSnapshot();
    },
    isRecording ? 240_000 : undefined,
  );

  it("transforms an event page", async () => {
    // The day the page was captured, so its screening is still to come
    jest.setSystemTime(new Date("2026-11-13"));

    const output = sortAndFilterMovies(await transformPriscilla());
    expect(
      output.every((movie) =>
        Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
      ),
    ).toBe(true);

    const data = JSON.parse(JSON.stringify(output))
      .map(removeMatchingHints)
      .map(addTestCategory);

    expect(data).toHaveLength(1);
    expect(data[0].performances).toHaveLength(1);
    expect(data[0].performances[0].status).toEqual({ soldOut: false });
    expect(schemaValidate(data)).toBe(true);
    expect(data).toMatchSnapshot();
  });

  // No sold-out performance has been seen yet, so these are the two ways the
  // venue's own script says one presents: no seats of any kind left, or the
  // venue setting the override
  it.each([
    [
      "no seats of any kind are left",
      { available: 0, wheelchairAvailable: 0, specialAvailable: 0 },
    ],
    ["the venue marks it sold out", { availabilityOverride: "soldOut" }],
  ])("marks a performance sold out when %s", async (_, change) => {
    const [movie] = await transformPriscilla({
      3727089: { ...priscillaAvailability[3727089], ...change },
    });
    expect(movie.performances[0].status).toEqual({ soldOut: true });
  });

  it("throws on a performance without its availability", async () => {
    await expect(transformPriscilla({})).rejects.toThrow(
      `No availability for instance 3727089 on ${priscillaUrl}`,
    );
  });

  it("throws on an event page without its performances", async () => {
    const moviePage = `<h1 class="c-page-header__title">Some Film</h1>`;

    await expect(
      transform(
        {
          hits: [],
          moviePages: { [priscillaUrl]: { moviePage, availability: {} } },
        },
        {},
      ),
    ).rejects.toThrow(`No performances listed on ${priscillaUrl}`);
  });
});
