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

describe(attributes.name, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-12-03"));

  it(
    "retrieve and transform",
    async () => {
      const { eventPages } = await retrieve();

      // Make sure the input looks roughly correct: every upcoming event,
      // wherever it is
      expect(Object.keys(eventPages)).toHaveLength(11);

      const output = sortAndFilterMovies(await transform({ eventPages }, {}));
      expect(
        output.every((movie) =>
          Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
        ),
      ).toBe(true);

      const data = JSON.parse(JSON.stringify(output))
        .map(removeMatchingHints)
        .map(addTestCategory);

      // Make sure the data looks roughly correct. Only events at Casa Italia
      // count - Future Classics, at partner cinemas, is left to them - and a
      // talk whose blurb mentions cinema is let through for categorisation to
      // turn away.
      expect(data.map(({ title }) => title)).toEqual([
        "The Italian Library #37. Simon and the Stars",
      ]);

      expect(schemaValidate(data)).toBe(true);
      expect(data).toMatchSnapshot();
    },
    isRecording ? 240_000 : undefined,
  );

  it("reads a screening at the institute", async () => {
    const url = `${attributes.url}the-passionate-thief-a-film-by-mario-monicelli/`;
    const html = fs.readFileSync(
      path.join(__dirname, "fixtures", "the-passionate-thief.html"),
      "utf8",
    );
    const [movie] = await transform({ eventPages: { [url]: html } }, {});
    expect(movie.title).toBe("The Passionate Thief. A film by Mario Monicelli");
    expect(new Date(movie.performances[0].time)).toEqual(
      new Date("2026-12-02T18:00:00Z"),
    );
    expect(movie.performances[0].accessibility.subtitled).toBe(true);
  });
});
