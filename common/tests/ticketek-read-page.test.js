const { silenceConsoleLog } = require("../test-utils");
const { readPage } = require("../ticketek.co.uk/retrieve");

// Akamai's edge refusal as Ticketek served Backyard Cinema's show page on 13
// December 2026 - with a 200.
const AKAMAI_DENIED =
  '<html><head>\n<title>Access Denied</title>\n</head><body>\n<h1>Access Denied</h1>\n \nYou don\'t have permission to access "http://premier.ticketek.co.uk/shows/show.aspx?" on this server.<p>\nReference #18.161a1202.1797008908.7b8fa05f\n</p><p>https://errors.edgesuite.net/18.161a1202.1797008908.7b8fa05f</p>\n</body></html>';

const REAL_PAGE =
  '<html><body><div id="contentShell">Shows</div></body></html>';

// Just enough of a Playwright page and response for `readPage`.
const fakePage = ({ content, hasSelector, waitFor = async () => {} }) => ({
  waitForLoadState: jest.fn(async () => {}),
  content: jest.fn(async () => content),
  url: () => "https://premier.ticketek.co.uk/shows/show.aspx?sh=BYCXMAS25",
  locator: () => ({
    count: async () => (hasSelector ? 1 : 0),
    waitFor,
  }),
});

const fakeResponse = (status) => ({
  status: () => status,
  headers: () => ({}),
});

describe("Ticketek readPage", () => {
  const consoleLog = silenceConsoleLog();

  it("throws Akamai's refusal served with a 200 without waiting for the selector", async () => {
    const waitFor = jest.fn(async () => {});
    const page = fakePage({
      content: AKAMAI_DENIED,
      hasSelector: false,
      waitFor,
    });
    await expect(readPage(page, fakeResponse(200))).rejects.toMatchObject({
      botRefusal: { kind: "block", vendor: "akamai", status: 200 },
    });
    expect(waitFor).not.toHaveBeenCalled();
  });

  it("logs a refusal served with a 200 as a bot line", async () => {
    const page = fakePage({ content: AKAMAI_DENIED, hasSelector: false });
    await expect(readPage(page, fakeResponse(200))).rejects.toThrow();
    expect(consoleLog()).toHaveBeenCalledWith(
      expect.stringContaining("🤖 Bot 200 block (akamai"),
    );
  });

  // A 403's text is already logged by the browser session's own reporting.
  it("leaves a refusal served with an error status for the session to log", async () => {
    const page = fakePage({ content: AKAMAI_DENIED, hasSelector: false });
    await expect(readPage(page, fakeResponse(403))).rejects.toMatchObject({
      botRefusal: { vendor: "akamai", status: 403 },
    });
    expect(consoleLog()).not.toHaveBeenCalledWith(
      expect.stringContaining("🤖 Bot"),
    );
  });

  it("returns the real page", async () => {
    const page = fakePage({ content: REAL_PAGE, hasSelector: true });
    await expect(readPage(page, fakeResponse(200))).resolves.toBe(REAL_PAGE);
  });

  it("waits for a page still rendering its content", async () => {
    const page = fakePage({
      content: "<html><body>Loading</body></html>",
      hasSelector: false,
    });
    await expect(readPage(page, fakeResponse(200))).resolves.toBe(
      "<html><body>Loading</body></html>",
    );
  });

  it("throws the timeout when the selector never shows on a page that isn't a refusal", async () => {
    const timeout = new Error("locator.waitFor: Timeout 90000ms exceeded.");
    const page = fakePage({
      content: "<html><body>Something else</body></html>",
      hasSelector: false,
      waitFor: async () => {
        throw timeout;
      },
    });
    await expect(readPage(page, fakeResponse(200))).rejects.toBe(timeout);
  });
});
