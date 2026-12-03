/** @jest-environment setup-polly-jest/jest-environment-node */
const { setupPolly, schemaValidate } = require("../../../common/test-utils");
const {
  sortAndFilterMovies,
  removeMatchingHints,
  addTestCategory,
} = require("../../../common/utils");
const { retrieve, transform, attributes } = require("..");

const isRecording = true;

describe(attributes.name, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-12-03"));

  it(
    "retrieve and transform",
    async () => {
      const { events } = await retrieve();

      // Make sure the input looks roughly correct: the season's films and a
      // course about film, which shares their category
      expect(events).toHaveLength(8);

      const output = sortAndFilterMovies(await transform({ events }, {}));
      expect(
        output.every((movie) =>
          Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
        ),
      ).toBe(true);

      const data = JSON.parse(JSON.stringify(output))
        .map(removeMatchingHints)
        .map(addTestCategory);

      // Make sure the data looks roughly correct - the films, not the course
      expect(data.map(({ title }) => title).sort()).toEqual([
        "A Private Life",
        "All That’s Left Of You",
        "Father Mother Sister Brother",
        "In The Mood For Love",
        "La Grazia",
        "My Father’s Shadow",
        "Sentimental Value",
      ]);

      expect(schemaValidate(data)).toBe(true);
      expect(data).toMatchSnapshot();
    },
    isRecording ? 240_000 : undefined,
  );

  it("fails on an event not in London time", async () => {
    const event = {
      id: 1,
      title: "Film",
      url: `${attributes.domain}/events/film/`,
      description: "",
      start_date: "2026-12-10 19:30:00",
      timezone: "UTC",
      categories: [{ slug: "films" }],
    };
    await expect(transform({ events: [event] }, {})).rejects.toThrow(
      'Unexpected timezone "UTC"',
    );
  });
});
