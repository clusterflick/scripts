const cheerio = require("cheerio");
const {
  withPlaywrightSession,
} = require("../../common/get-page-with-playwright");
const {
  classifyPlaywrightResponse,
  describeClassification,
  logRefusal,
} = require("../../common/bot-challenge");
const { generateShowingId, getListingLinks } = require("../../common/utils");

// Only Ticketek's real page carries it, its "doesn't exist" page included.
const CONTENT_SELECTOR = "#contentShell";

// Ticketek sits behind Akamai, whose edge can refuse a request before it
// reaches Ticketek. Waiting out the selector would only turn that into a
// 90-second timeout that reads like a changed page, so a refusal is thrown as
// one, marked `botRefusal`, for a venue to escalate on - see
// `retryThroughCamoufox` in `common/camoufox-escalation.js`.
//
// Akamai serves its "Access Denied" page with a 200 (13 December 2026), so a
// check that only reads the text of an error response lets it through. Once the
// page has loaded without the selector it is known not to be the page asked
// for, so its text is judged whatever the status - first straight away, and
// again if the selector never shows, for a page that settles into a refusal
// later. A real page still rendering its content is safe to judge early: only
// the Akamai reference link and the classifier's block and challenge copy
// count, none of which a Ticketek page carries.
const refusalError = (refusal, url) => {
  const error = new Error(
    `Ticketek refused ${url}: ${describeClassification(refusal)}`,
  );
  error.botRefusal = refusal;
  return error;
};

// The browser sessions log a refusal they can see - a vendor header, or the
// text of an error response - so one served with a 2xx is logged here, keeping
// to one `🤖 Bot` line per refusal.
const throwIfRefused = async (page, response) => {
  const refusal = classifyPlaywrightResponse(response, await page.content(), {
    failed: true,
  });
  if (!refusal) return;
  const ok = refusal.status >= 200 && refusal.status < 300;
  if (refusal.via === "response-text" && ok) {
    logRefusal(refusal, page.url());
  }
  throw refusalError(refusal, page.url());
};

const readPage = async (page, response) => {
  await page.waitForLoadState();
  if ((await page.locator(CONTENT_SELECTOR).count()) === 0) {
    await throwIfRefused(page, response);
  }

  try {
    await page.locator(CONTENT_SELECTOR).waitFor({ strict: false });
  } catch (error) {
    await throwIfRefused(page, response);
    throw error;
  }
  return await page.content();
};

// `withSession` is the browser session the pages are loaded through: Playwright
// by default, or `withCamoufoxSession` for a venue escalating after a refusal.
// The cache keys are the same either way, so an escalated retry reuses whatever
// the first attempt already fetched.
async function retrieve(
  attributes,
  { withSession = withPlaywrightSession } = {},
) {
  return withSession(async (getPage) => {
    const url = `https://premier.ticketek.co.uk/shows/show.aspx?sh=${attributes.siteId}`;
    const movieListPage = await getPage(url, attributes.id, readPage);

    const $ = cheerio.load(movieListPage);
    // Out of season the page is Ticketek's "doesn't exist" one, with no events
    const movieUrls = getListingLinks($, $(".event-item"), ".event-buttons a");

    const moviePages = {};
    for (const movieUrl of movieUrls) {
      const showingUrl = new URL(movieUrl);
      const showingId = showingUrl.searchParams.get("sh");
      moviePages[movieUrl] = await getPage(
        movieUrl,
        generateShowingId(attributes, showingId),
        readPage,
      );
    }

    return { movieListPage, moviePages };
  });
}

module.exports = retrieve;
module.exports.readPage = readPage;
