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
      const { events } = await retrieve();

      // Make sure the input looks roughly correct
      expect(events).toHaveLength(1);

      const output = sortAndFilterMovies(await transform({ events }, {}));
      expect(
        output.every((movie) =>
          Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
        ),
      ).toBe(true);

      const data = JSON.parse(JSON.stringify(output))
        .map(removeMatchingHints)
        .map(addTestCategory);

      // Make sure the data looks roughly correct
      expect(data.map(({ title }) => title)).toEqual([
        "Lakeside Queer Film Club: Pride (2014) Screening",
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
      url: `${attributes.domain}/event/film/`,
      description: "",
      start_date: "2026-12-12 18:00:00",
      timezone: "UTC",
    };
    await expect(transform({ events: [event] }, {})).rejects.toThrow(
      'Unexpected timezone "UTC"',
    );
  });
});
