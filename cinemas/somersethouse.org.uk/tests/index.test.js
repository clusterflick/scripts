/** @jest-environment setup-polly-jest/jest-environment-node */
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
      const { listings } = await retrieve();

      // Make sure the input looks roughly correct: the whole programme
      expect(listings).toHaveLength(38);

      const output = sortAndFilterMovies(await transform({ listings }, {}));
      expect(
        output.every((movie) =>
          Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
        ),
      ).toBe(true);

      const data = JSON.parse(JSON.stringify(output))
        .map(removeMatchingHints)
        .map(addTestCategory);

      // Make sure the data looks roughly correct - the screenings only
      expect(data.map(({ title }) => title).sort()).toEqual([
        "Máhccan – Homecoming: Screening and Director’s Talk",
        "Sámi National Day",
        "Sámi National Day Film Screenings",
      ]);

      expect(schemaValidate(data)).toBe(true);
      expect(data).toMatchSnapshot();
    },
    isRecording ? 240_000 : undefined,
  );

  it("fails on a screening with no start time", async () => {
    const listing = {
      id: "1",
      title: "A Screening",
      url: "/whats-on/a-screening",
      listingText: "",
      dateStart: "2026-12-08T00:00",
      eventTypes: [{ slug: "screening" }],
    };
    await expect(transform({ listings: [listing] }, {})).rejects.toThrow(
      "No start time",
    );
  });
});
