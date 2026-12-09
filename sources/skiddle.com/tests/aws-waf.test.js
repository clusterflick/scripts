const { disableCache } = require("../../../common/test-utils");

// Passthrough the daily cache so each page really goes through the mocked
// fetch and browser below, rather than reading or writing cache files on disk.
jest.mock("../../../common/cache");
disableCache();

// A stand-in for Camoufox: every navigation is answered from `browserPages`,
// keyed by URL, and recorded in `browserVisits`. Only the calls the session
// helper and the retriever make are implemented.
const browserPages = {};
const browserVisits = [];
const launches = [];
jest.mock(
  "camoufox-js",
  () => ({
    Camoufox: async (options) => {
      launches.push(options);
      return {
        isConnected: () => true,
        close: async () => {},
        newContext: async () => ({
          setDefaultTimeout: () => {},
          newPage: async () => {
            let current;
            return {
              goto: async (url) => {
                browserVisits.push(url);
                current = url;
                return null;
              },
              waitForSelector: async () => {},
              waitForLoadState: async () => {},
              content: async () => browserPages[current],
              url: () => current,
              close: async () => {},
            };
          },
        }),
      };
    },
  }),
  { virtual: true },
);

const retrieve = require("../retrieve");

const EVENT_1 =
  "https://www.skiddle.com/whats-on/London/Plaza-Camden/The-Pioneers-live-in-London/43052245/";
const EVENT_2 =
  "https://www.skiddle.com/whats-on/London/Plaza-Camden/Fury-X-Joshua---At-The-Movies/43253490/";

const eventPage = (id) =>
  `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
    { props: { pageProps: { event: { id } } } },
  )}</script></body></html>`;

const response = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: "",
  headers: { get: (name) => headers[name] ?? null },
  text: async () => body,
  json: async () => JSON.parse(body),
});

// The film search finds both events; every seeded venue's search is empty.
const searchResponse = (url) => {
  const isFilmSearch = new URL(url).searchParams.get("eventcode") === "FILM";
  const results = isFilmSearch ? [{ link: EVENT_1 }, { link: EVENT_2 }] : [];
  return response(
    200,
    JSON.stringify({ error: 0, totalcount: results.length, results }),
  );
};

// AWS WAF's challenge, as CloudFront served it to a plain request for an event
// page on 9 December 2026.
const challenge = () => response(202, "", { "x-amzn-waf-action": "challenge" });

const fetchAnswering = (answerEventPage) =>
  jest.fn(async (url) =>
    url.includes("/api/v1/events/search/")
      ? searchResponse(url)
      : answerEventPage(url),
  );

const isEventPage = ([url]) => !url.includes("/api/v1/events/search/");

describe("Skiddle behind AWS WAF", () => {
  beforeEach(() => {
    browserVisits.length = 0;
    launches.length = 0;
    browserPages[EVENT_1] = eventPage("43052245");
    browserPages[EVENT_2] = eventPage("43253490");
    jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("escalates the event pages to Camoufox at the first challenge", async () => {
    global.fetch = fetchAnswering(() => challenge());

    const { events } = await retrieve();

    expect(events).toEqual([{ id: "43052245" }, { id: "43253490" }]);
    expect(launches).toHaveLength(1);
    // Once challenged, every later page goes straight to the browser.
    expect(global.fetch.mock.calls.filter(isEventPage)).toHaveLength(1);
    expect(browserVisits).toEqual([EVENT_1, EVENT_2]);
  });

  it("stays on fetch while Skiddle answers with its pages", async () => {
    global.fetch = fetchAnswering((url) => response(200, browserPages[url]));

    const { events } = await retrieve();

    expect(events).toEqual([{ id: "43052245" }, { id: "43253490" }]);
    expect(launches).toHaveLength(0);
    expect(global.fetch.mock.calls.filter(isEventPage)).toHaveLength(2);
  });

  it("fails rather than escalating on an ordinary error", async () => {
    global.fetch = fetchAnswering(() => response(404, "Not found"));

    await expect(retrieve()).rejects.toThrow(
      `Unexpected 404 response for ${EVENT_1}`,
    );
    expect(launches).toHaveLength(0);
  });
});
