const { format } = require("date-fns");
const { fetchWithRetry, fetchError } = require("../../common/utils");
const {
  isSiteGroundChallengeFetchResponse,
} = require("../../common/bot-challenge");
const {
  describeRefusal,
  requestFromPage,
  withSitePage,
} = require("../../common/camoufox-site-page");
const { retryThroughCamoufox } = require("../../common/camoufox-escalation");
const { id, domain, url } = require("./attributes");

// The Events Calendar's REST API, narrowed to the Films category: the society's
// monthly screenings, plus the occasional course about film, which the
// transform leaves out.
const getPageUrl = (page) =>
  `${domain}/wp-json/tribe/events/v1/events?${new URLSearchParams({
    categories: "films",
    start_date: format(new Date(), "yyyy-MM-dd"),
    per_page: "50",
    page: `${page}`,
  })}`;

// SiteGround answers plain requests with its 202 challenge - on 3 December
// 2026 every `fetch` from a cloud container got it after the first - so a
// challenge escalates to Camoufox and the same calls are made from inside the
// site's own films page, as Stanley Arts does (`common/tribe-events/browser.js`).
// A SiteGround challenge is a 202, which `fetch` counts as ok, so it has to be
// looked for.
const directTransport = {
  json: async (requestUrl) => {
    const response = await fetchWithRetry(requestUrl);
    if (isSiteGroundChallengeFetchResponse(response)) {
      const error = fetchError(requestUrl, response);
      error.message += " (SiteGround bot challenge)";
      error.siteGroundChallenge = true;
      throw error;
    }
    if (!response.ok) throw fetchError(requestUrl, response);
    return response.json();
  },
};

// Every Tribe view renders into this container, and SiteGround's interstitial
// - a bare meta refresh to `/.well-known/sgcaptcha/` - never has it.
const settleOnSite = (page) =>
  page.waitForSelector("[data-js='tribe-events-view']", { state: "attached" });

const overBrowser = (page) => ({
  json: async (requestUrl) => {
    const response = await requestFromPage(
      page,
      requestUrl,
      undefined,
      settleOnSite,
    );
    if (!response.ok || response.sgCaptcha === "challenge") {
      throw new Error(
        `Failed to fetch ${requestUrl} from inside the films page - ${describeRefusal(response)}`,
      );
    }
    return JSON.parse(response.body);
  },
});

async function retrieveEvents(transport) {
  const events = [];
  let page = 1;
  let totalPages = 1;
  do {
    const response = await transport.json(getPageUrl(page));
    if (!Array.isArray(response.events)) {
      throw new Error(`No events list in ${getPageUrl(page)}`);
    }
    events.push(...response.events);
    totalPages = response.total_pages;
    page += 1;
  } while (page <= totalPages);
  return events;
}

async function retrieve() {
  const events = await retryThroughCamoufox(
    () => retrieveEvents(directTransport),
    () =>
      withSitePage(
        url,
        `${id}-browser`,
        { settle: settleOnSite, label: "HLSI films page" },
        (page) => retrieveEvents(overBrowser(page)),
      ),
    { isRefusal: (error) => error.siteGroundChallenge },
  );
  return { events };
}

module.exports = retrieve;
