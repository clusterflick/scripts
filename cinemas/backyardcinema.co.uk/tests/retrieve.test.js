const { silenceConsoleLog } = require("../../../common/test-utils");
const { expectedClosures } = require("../../../common/expected-closures");
const attributes = require("../attributes");

jest.mock("../../../common/ticketek.co.uk/retrieve", () => jest.fn());
const ticketekRetrieve = require("../../../common/ticketek.co.uk/retrieve");
const retrieve = require("../retrieve");

// The declared closure this venue's carve-out rides on. Read rather than
// hardcoded, so the test follows the entry when its dates move and disappears
// with it when it lapses.
const closure = expectedClosures.find(({ venue }) => venue === attributes.id);

// What the retrieve throws while Ticketek refuses last season's show: Akamai's
// "Access Denied" never renders the page it waits for.
const refusal = new Error("locator.waitFor: Timeout 90000ms exceeded.");

const retrieved = { movieListPage: "<html></html>", moviePages: {} };

describe("backyard cinema retrieve when Ticketek refuses the show", () => {
  const consoleLog = silenceConsoleLog();

  beforeEach(() => {
    ticketekRetrieve.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const setToday = (date) => jest.useFakeTimers().setSystemTime(new Date(date));

  it("fails when the venue is not expected to be closed", async () => {
    setToday("2026-07-11");
    ticketekRetrieve.mockRejectedValue(refusal);
    await expect(retrieve()).rejects.toThrow(refusal.message);
  });

  (closure ? it : it.skip)(
    "saves no events while the venue is expected to be closed",
    async () => {
      setToday(`${closure.from}T12:00:00`);
      ticketekRetrieve.mockRejectedValue(refusal);
      await expect(retrieve()).resolves.toEqual({
        movieListPage: null,
        moviePages: {},
      });
      // Both halves matter in the log: which closure was stood down for, and
      // the error that was swallowed to do it.
      expect(consoleLog()).toHaveBeenCalledWith(
        expect.stringContaining(closure.reason),
      );
      expect(consoleLog()).toHaveBeenCalledWith(
        expect.stringContaining(refusal.message),
      );
    },
  );

  (closure ? it : it.skip)(
    "passes Ticketek's pages through when they load",
    async () => {
      setToday(`${closure.from}T12:00:00`);
      ticketekRetrieve.mockResolvedValue(retrieved);
      await expect(retrieve()).resolves.toEqual(retrieved);
    },
  );
});
