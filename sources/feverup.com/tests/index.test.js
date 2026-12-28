/** @jest-environment setup-polly-jest/jest-environment-node */
const {
  setupPolly,
  setupCacheMock,
  schemaValidate,
  silenceConsoleLog,
} = require("../../../common/test-utils");
const {
  readJSON,
  removeMatchingHints,
  addTestCategory,
} = require("../../../common/utils");
const { attributes, retrieve, findEvents } = require("..");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const isRecording = false;

// Reading the whole London catalogue is hundreds of requests, so retrieve()'s
// fetches replay from the cache files a real run wrote rather than from HTTP
// recordings of every one of them.
jest.mock("../../../common/cache");
setupCacheMock(__dirname, "2026-12-13");

silenceConsoleLog();

describe(attributes.name, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-12-13"));

  describe.each([
    {
      name: "Bloomsbury Central Baptist Church",
      alternativeNames: ["Bloomsbury Central", "Bloomsbury Church"],
      address: "235 Shaftesbury Avenue, London, WC2H 8EP, UK",
      geo: { lat: 51.51660374833877, lon: -0.12683130544795276 },
      expectedMatches: 8,
    },
    {
      name: "Firmdale Charlotte Street Hotel",
      alternativeNames: ["Charlotte Street Hotel"],
      address: "15-17 Charlotte Street, London, W1T 1RJ, UK",
      geo: { lat: 51.518512632609216, lon: -0.13488382829581588 },
      expectedMatches: 1,
    },
    {
      name: "Eventim Apollo",
      alternativeNames: [],
      address: "45 Queen Caroline Street, London, W6 9QH, UK",
      geo: { lat: 51.491011513823956, lon: -0.22460827691143148 },
      expectedMatches: 1,
    },
  ])("$name", ({ name, alternativeNames, address, geo, expectedMatches }) => {
    it(
      "retrieve and find events",
      async () => {
        const { movieListPage, planDetails, sessionPages } = await retrieve();

        // Make sure the input looks roughly correct
        expect(movieListPage).toBeTruthy();
        expect(Object.keys(planDetails)).toHaveLength(255);
        expect(Object.keys(sessionPages)).toHaveLength(17);

        readJSON.mockImplementation(() => ({
          movieListPage,
          planDetails,
          sessionPages,
        }));

        const cinema = { name, alternativeNames, address, geo };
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

  describe("when Fever has no plan list for a venue", () => {
    const notFound = Object.assign(new Error("404 Not Found"), { status: 404 });
    const { dailyCache } = require("../../../common/cache");
    const replay = dailyCache.getMockImplementation();
    const failWhere = (isMissing) =>
      dailyCache.mockImplementation(async (key, fetcher) => {
        if (isMissing(key)) throw notFound;
        return replay(key, fetcher);
      });

    afterEach(() => dailyCache.mockImplementation(replay));

    it("keeps the catalogue's plans there", async () => {
      failWhere((key) => key === "feverup-venue-plans-eventim-apollo-1");
      const { planDetails, sessionPages } = await retrieve();
      readJSON.mockImplementation(() => ({ planDetails, sessionPages }));

      const output = await findEvents({
        name: "Eventim Apollo",
        alternativeNames: [],
        address: "45 Queen Caroline Street, London, W6 9QH, UK",
        geo: { lat: 51.491011513823956, lon: -0.22460827691143148 },
      });
      expect(output).toHaveLength(1);
    });

    it("fails when every venue is missing", async () => {
      failWhere((key) => key.startsWith("feverup-venue-plans-"));
      await expect(retrieve()).rejects.toThrow(
        "404 for every known venue's plan list",
      );
    });
  });
});
