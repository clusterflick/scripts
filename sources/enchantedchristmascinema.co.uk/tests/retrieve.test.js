const { silenceConsoleLog } = require("../../../common/test-utils");
const { expectedClosures } = require("../../../common/expected-closures");
const attributes = require("../attributes");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  fetchText: jest.fn(),
  readJSON: jest.fn(),
}));
const { fetchText, readJSON } = require("../../../common/utils");
const retrieve = require("../retrieve");
const findEvents = require("../find-events");

// Read rather than hardcoded, so the test follows the entry when its dates move
// and is skipped once it lapses and is deleted.
const closure = expectedClosures.find(({ venue }) => venue === attributes.id);

const homePage = `<a href="/venue/camden">Camden, London</a>`;

// What a venue page becomes once the season is over: a sign-up form
const signUpPage = `<h1>Camden, London</h1>
  <p>Did you miss us in 2026? Don’t worry, we’ll be back next year.</p>
  <script>self.__next_f.push([1,"5:[\\"$\\",\\"form\\",null,{}]"])</script>`;

const schedulePage = `<h1>Camden, London</h1>
  <script>self.__next_f.push([1,"5:{\\"days\\":[]}"])</script>`;

describe("enchanted christmas cinema retrieve out of season", () => {
  const consoleLog = silenceConsoleLog();

  beforeEach(() => {
    fetchText.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const setToday = (date) => jest.useFakeTimers().setSystemTime(new Date(date));
  const serveVenuePage = (venuePage) =>
    fetchText.mockImplementation(async (url) =>
      url === attributes.url ? homePage : venuePage,
    );

  it("fails on a missing schedule when no closure is declared", async () => {
    setToday("2026-12-01");
    serveVenuePage(signUpPage);
    await expect(retrieve()).rejects.toThrow("Could not find the schedule");
  });

  (closure ? it : it.skip)(
    "saves no venue pages while it is expected to be closed",
    async () => {
      setToday(`${closure.from}T12:00:00`);
      serveVenuePage(signUpPage);
      const data = await retrieve();
      expect(data).toEqual({ venuePages: {} });
      expect(consoleLog()).toHaveBeenCalledWith(
        expect.stringContaining(closure.reason),
      );
      expect(consoleLog()).toHaveBeenCalledWith(
        expect.stringContaining("Could not find the schedule"),
      );

      readJSON.mockResolvedValue(data);
      await expect(findEvents({ name: "Plaza Camden" })).resolves.toEqual([]);
    },
  );

  (closure ? it : it.skip)(
    "saves the venue pages if a schedule is back early",
    async () => {
      setToday(`${closure.from}T12:00:00`);
      serveVenuePage(schedulePage);
      await expect(retrieve()).resolves.toEqual({
        venuePages: { "/venue/camden": schedulePage },
      });
    },
  );
});
