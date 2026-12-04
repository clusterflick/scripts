const cheerio = require("cheerio");
const {
  fetchText,
  assertSelector,
  getListingLinks,
} = require("../../common/utils");
const { url, domain } = require("./attributes");

async function retrieve() {
  const movieListPage = await fetchText(url);
  // ACF's film tag can have nothing on: the page then drops its "Coming Up"
  // grid entirely and says nothing in its place (December 2026). So the
  // listing is told apart from a changed page by the tag header it carries
  // either way, and each event it does list must have its link.
  assertSelector(movieListPage, "body.event-index .type-tags .type-tag.film");
  const $ = cheerio.load(movieListPage);

  const moviePageUrls = new Set(
    getListingLinks($, $(".event-wrapper"), ".event-title a").map(
      (href) => `${domain}${href}`,
    ),
  );

  const moviePages = {};
  for (const moviePageUrl of [...moviePageUrls]) {
    moviePages[moviePageUrl] = await fetchText(moviePageUrl);
  }

  return {
    movieListPage,
    moviePages,
  };
}

module.exports = retrieve;
