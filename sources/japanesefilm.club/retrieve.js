const cheerio = require("cheerio");
const { fetchText } = require("../../common/utils");
const attributes = require("./attributes");

// The homepage lists the current programme in a ".event_list.now_showing"
// container. Past shows used to follow it on the same page under a "Past
// Shows" heading, but now live on their own page (/past-shows/), so everything
// in this container is current.
//
// When the club has nothing on, the site leaves the "Now Showing" container
// out altogether and marks the "All Films" back catalogue that follows it
// with "nothing_showing" (first seen 15 December 2026, when none of its 17
// film pages listed a screening). That marker is the site saying so, and is
// read as no films. Without it, a missing container is still a page we no
// longer recognise, and throws. The back catalogue is never read: its films
// are not on.
function getNowShowingMoviePageUrls(movieListPage) {
  const $ = cheerio.load(movieListPage);

  const nowShowing = $(".event_list.now_showing");
  if (
    nowShowing.length === 0 &&
    $(".recent_feed.all_films.nothing_showing").length === 1
  ) {
    return [];
  }
  if (nowShowing.length !== 1) {
    throw new Error(
      `Unable to locate the "Now Showing" section on ${attributes.url} — the page structure may have changed`,
    );
  }

  const moviePageUrls = [];
  nowShowing
    .find(".event_text")
    .filter((i, el) => !$(el).hasClass("merch_strip"))
    .each((i, el) => {
      const href = $(el).find("h2 a").attr("href");
      if (!href) return;
      const absoluteUrl = new URL(href, attributes.domain).href;
      if (!moviePageUrls.includes(absoluteUrl)) {
        moviePageUrls.push(absoluteUrl);
      }
    });

  return moviePageUrls;
}

// Each screening on a movie page links to its venue page via an
// "a.cinema_title" anchor. We fetch those pages so find-events can read each
// venue's address (postcode) and match it to a known cinema accurately —
// venue names alone collide across this UK-wide directory (e.g. "Showroom,
// Sheffield" vs the London "The Showroom").
function getVenuePageUrls(moviePages) {
  const venuePageUrls = [];
  for (const moviePage of Object.values(moviePages)) {
    const $ = cheerio.load(moviePage);
    $("a.cinema_title").each((i, el) => {
      const href = $(el).attr("href");
      if (!href) return;
      const absoluteUrl = new URL(href, attributes.domain).href;
      if (!venuePageUrls.includes(absoluteUrl)) {
        venuePageUrls.push(absoluteUrl);
      }
    });
  }
  return venuePageUrls;
}

async function retrieve() {
  const movieListPage = await fetchText(attributes.url);

  const moviePageUrls = getNowShowingMoviePageUrls(movieListPage);

  const moviePages = {};
  for (const moviePageUrl of moviePageUrls) {
    moviePages[moviePageUrl] = await fetchText(moviePageUrl);
  }

  const venuePageUrls = getVenuePageUrls(moviePages);

  const venuePages = {};
  for (const venuePageUrl of venuePageUrls) {
    venuePages[venuePageUrl] = await fetchText(venuePageUrl);
  }

  return {
    movieListPage,
    moviePages,
    venuePages,
  };
}

module.exports = retrieve;
