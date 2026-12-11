const cheerio = require("cheerio");
const {
  withPlaywrightSession,
} = require("../../common/get-page-with-playwright");
const {
  classifyPlaywrightResponse,
  describeClassification,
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
// The page is judged as soon as it has loaded, which only reads the text of a
// non-2xx response, and again if the selector never shows - by then the page is
// known not to be the one asked for, so its text is judged whatever the status.
const refusalError = (refusal, url) => {
  const error = new Error(
    `Ticketek refused ${url}: ${describeClassification(refusal)}`,
  );
  error.botRefusal = refusal;
  return error;
};

const readPage = async (page, response) => {
  await page.waitForLoadState();
  const loaded = classifyPlaywrightResponse(response, await page.content());
  if (loaded) throw refusalError(loaded, page.url());

  try {
    await page.locator(CONTENT_SELECTOR).waitFor({ strict: false });
  } catch (error) {
    const refusal = classifyPlaywrightResponse(response, await page.content(), {
      failed: true,
    });
    if (refusal) throw refusalError(refusal, page.url());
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
