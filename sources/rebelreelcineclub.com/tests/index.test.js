/** @jest-environment setup-polly-jest/jest-environment-node */
const { setupPolly, schemaValidate } = require("../../../common/test-utils");
const {
  readJSON,
  removeMatchingHints,
  addTestCategory,
} = require("../../../common/utils");
const { attributes, retrieve, findEvents } = require("..");
const plazaCamden = require("../../../cinemas/plazacamden.com/attributes");
const rioCinema = require("../../../cinemas/riocinema.org.uk/attributes");
const mildmayClub = require("../../../cinemas/mildmay.club/attributes");
const allIsJoySoho = require("../../../cinemas/allisjoysoho.com/attributes");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const isRecording = false;

describe(attributes.name, () => {
  setupPolly(isRecording, __dirname);
  // The shop keeps every listing it has ever sold, so the clock is set back to
  // when several of them were still to come.
  jest.useFakeTimers().setSystemTime(new Date("2024-12-01"));

  describe.each([
    { cinema: plazaCamden, expectedMatches: 1 },
    { cinema: rioCinema, expectedMatches: 2 },
    { cinema: mildmayClub, expectedMatches: 2 },
    {
      cinema: { name: "Some Other Cinema", alternativeNames: [] },
      expectedMatches: 0,
    },
  ])("$cinema.name", ({ cinema, expectedMatches }) => {
    it(
      "retrieve and find events",
      async () => {
        const { products } = await retrieve();

        // Make sure the input looks roughly correct
        expect(products).toHaveLength(71);

        readJSON.mockImplementation(() => ({ products }));

        const output = await findEvents(cinema);
        expect(
          output.every((movie) =>
            Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
          ),
        ).toBe(true);

        const data = JSON.parse(JSON.stringify(output))
          .map(removeMatchingHints)
          .map(addTestCategory);

        // Make sure the data looks roughly correct
        expect(schemaValidate(data)).toBe(true);
        expect(data).toHaveLength(expectedMatches);
        expect(data).toMatchSnapshot();
      },
      isRecording ? 600_000 : undefined,
    );
  });

  // "This Good Friday ... The Long Good Friday" at All is Joy, 18 April 2025,
  // gives no time anywhere in its listing
  it("throws for a matching screening with no start time", async () => {
    const { products } = await retrieve();

    readJSON.mockImplementation(() => ({ products }));

    await expect(findEvents(allIsJoySoho)).rejects.toThrow(/No start time/);
  });

  describe("a year-less listing put back on sale", () => {
    // The Swimmer screened on Friday 13 September 2024, and the club published
    // its listing again on 6 December 2026, title unchanged
    const product = (title) => ({
      id: "6a0c1e2f",
      title,
      fullUrl: "/bookhere/p/dungenessignup-tn58j",
      publishOn: Date.parse("2026-12-06T23:05:05.558Z"),
      excerpt:
        "<p>Screening at 8pm, gates open for drinks and food from 7.30pm</p>",
      variants: [{ qtyInStock: 0, unlimited: false }],
    });
    const venue = "Coal House Cafe, Woodberry Wetlands, London N16";

    beforeEach(() => jest.setSystemTime(new Date("2026-12-07")));
    afterEach(() => jest.setSystemTime(new Date("2024-12-01")));

    it("is skipped when its weekday places it in a past year", async () => {
      readJSON.mockImplementation(() => ({
        products: [product(`The Swimmer - Friday 13 September - ${venue}`)],
      }));

      await expect(findEvents(plazaCamden)).resolves.toEqual([]);
    });

    it("still throws when its weekday fits no nearby year", async () => {
      readJSON.mockImplementation(() => ({
        products: [product(`The Swimmer - Friday 14 September - ${venue}`)],
      }));

      await expect(findEvents(plazaCamden)).rejects.toThrow(
        /its weekday doesn't fall on that date/,
      );
    });
  });
});
