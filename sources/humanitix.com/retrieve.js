const crypto = require("node:crypto");
const { fetchJson, fetchText } = require("../../common/utils.js");
const { getEventUrl } = require("./utils");

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0";

// Humanitix moved its search from a POST to /api/recommendations onto tRPC in
// December 2026: the old endpoint now answers 405, allowing only GET. The query
// is the same object as before, sent as the first entry of a tRPC batch in the
// query string, and the events come back wrapped in that batch's result.
const API_URL = "https://humanitix.com/trpc/recommendations";

const GEOBOX = {
  slug: "gb--england--london",
  breadcrumbs: [
    { label: "United Kingdom", link: "united-kingdom" },
    { label: "England", link: "gb--england" },
    { label: "London", link: "gb--england--london" },
  ],
  countryCode: "gb",
  name: "London",
  address: "London, UK",
  latLng: { lat: 51.5072178, lng: -0.1275862 },
  northeast: { lat: 51.6723432, lng: 0.148271 },
  southwest: { lat: 51.38494009999999, lng: -0.3514683 },
  area: 1104.7930597176419,
  placeId: "ChIJdd4hrwug2EcRmSrV3Vo6llI",
};

async function fetchPage(page, stateKey) {
  const input = {
    0: {
      query: "",
      locationQuery: "",
      locationType: "",
      types: [],
      categories: ["filmMediaAndEntertainment"],
      subcategories: [],
      interests: [],
      prices: "all",
      dates: "",
      startDate: "",
      endDate: "",
      accessibility: [],
      page,
      // Safe search hides events Humanitix flags as mature, and a film's
      // description is enough to be flagged: on 3 December 2026 it hid Finch
      // Community Cinema's "L'Inferno (1911) with live score", leaving 36 of
      // London's 63 events. What it lets through is still matched to a venue
      // we hold, like everything else.
      safeSearch: false,
      category: "filmMediaAndEntertainment",
      stateKey,
      geobox: GEOBOX,
    },
  };
  const url = new URL(API_URL);
  url.searchParams.set("batch", "1");
  url.searchParams.set("input", JSON.stringify(input));
  const [response] = await fetchJson(url.href, {
    headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
  });
  const events = response?.result?.data;
  if (!Array.isArray(events)) {
    throw new Error(
      `Unexpected Humanitix response for page ${page}: ${JSON.stringify(response).slice(0, 500)}`,
    );
  }
  return events;
}

async function retrieve() {
  const allEvents = [];
  let page = 0;
  // The API rejects a request without a stateKey. The server remembers which
  // events it has served under a key and leaves them out of later answers -
  // asking for page 0 twice with one key returns nothing the second time - so
  // a fresh one is made per retrieve, as the site does per page load, and kept
  // for the whole walk.
  const stateKey = crypto.randomUUID();

  while (true) {
    const pageEvents = await fetchPage(page, stateKey);
    if (pageEvents.length === 0) break;
    allEvents.push(...pageEvents);
    page += 1;
  }

  // The search results carry no description, so each event's own page is
  // fetched for it - without one, matching and the film-listing filter have
  // only the title to go on.
  const eventPages = {};
  for (const event of allEvents) {
    const url = getEventUrl(event);
    if (eventPages[url]) continue;
    eventPages[url] = await fetchText(url, {
      headers: { "User-Agent": USER_AGENT },
    });
  }

  return { events: allEvents, eventPages };
}

module.exports = retrieve;
