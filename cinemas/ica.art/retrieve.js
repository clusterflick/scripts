const cheerio = require("cheerio");
const {
  fetchText,
  fetchWithRetry,
  assertSelector,
} = require("../../common/utils");
const { url, domain } = require("./attributes");

async function retrieve() {
  // The ICA's /upcoming page returns a 404 status but still serves valid HTML
  // with all the film listings — this appears to be a server misconfiguration.
  // We accept 404 here but still throw on other error statuses (e.g. 500).
  const movieListResponse = await fetchWithRetry(url);
  if (!movieListResponse.ok && movieListResponse.status !== 404) {
    throw new Error(
      `Failed to fetch ${url} - ${movieListResponse.status} ${movieListResponse.statusText}`,
    );
  }
  const movieListPage = await movieListResponse.text();
  assertSelector(movieListPage, ".item.films");

  // /upcoming stops a few weeks out - on 3 December 2026 its last film was on
  // the 20th - while /films also lists what is booking further ahead (January's
  // "My Undesirable Friends"). Read both. /films lists season landing pages
  // too, which the transform skips.
  const filmsListPage = await fetchText(`${domain}/films`);
  assertSelector(filmsListPage, ".item.films");

  // A screening programmed alongside an exhibition is filed under it:
  // "Artist's Film Picks: Persepolis" (Cinema 2, 11 November 2026) was an
  // /exhibitions/ item on /upcoming and never a film one. The exhibition pages
  // are read too, and the transform keeps only what they screen in a cinema.
  const moviePageUrls = new Set();
  for (const listPage of [movieListPage, filmsListPage]) {
    const $ = cheerio.load(listPage);
    $(".item.films, .item.exhibitions").each(function () {
      const url = $(this).children("a").attr("href");
      if (!url) return;
      moviePageUrls.add(`${domain}${url}`);
    });
  }

  const moviePages = {};
  for (const moviePageUrl of [...moviePageUrls]) {
    moviePages[moviePageUrl] = await fetchText(moviePageUrl);
  }

  return {
    movieListPage,
    filmsListPage,
    moviePages,
  };
}

module.exports = retrieve;
