const cheerio = require("cheerio");
const { fetchText, assertSelector, getListingLinks } = require("../utils");

// The What's On page groups its results into a section per gallery
// (`data-list-id`), all of them shown whatever the gallery filter says. A
// gallery with nothing on gets `event-group-cluster--empty` and no card list,
// so the venue's own section is the one to read, and its emptiness is stated
// rather than inferred from a missing list.
//
// Each section ends "Showing 1–2 out of 2 results" and loads more on request,
// so the cards on the page are only trusted when they are all of them.
async function retrieve(attributes) {
  const { url } = attributes;
  const gallery = new URL(url).searchParams.get("gallery_group");
  if (!gallery) {
    throw new Error(`tate.org.uk: no gallery_group in "${url}"`);
  }

  const movieListPage = await fetchText(url);
  const clusterSelector = `section.event-group-cluster[data-list-id="${gallery}"]`;
  assertSelector(movieListPage, clusterSelector);
  const $ = cheerio.load(movieListPage);
  const cluster = $(clusterSelector);

  if (cluster.hasClass("event-group-cluster--empty")) {
    return { movieListPage, moviePages: {} };
  }

  const cards = cluster.find(".card-list .card");
  const countText = cluster
    .find(".event-group-cluster__count-line")
    .first()
    .text();
  const total = countText.match(/out of (\d+) results?/i);
  if (!total) {
    throw new Error(
      `tate.org.uk: no result count for ${gallery} ("${countText.trim()}") — the page structure may have changed`,
    );
  }
  if (cards.length !== Number(total[1])) {
    throw new Error(
      `tate.org.uk: ${gallery} lists ${cards.length} of ${total[1]} results — the rest are behind "load more"`,
    );
  }

  const moviePageUrls = new Set(getListingLinks($, cards, "a"));

  const moviePages = {};
  for (const moviePageUrl of moviePageUrls) {
    const fullUrl = moviePageUrl.startsWith("http")
      ? moviePageUrl
      : `${attributes.domain}${moviePageUrl}`;
    moviePages[fullUrl] = await fetchText(fullUrl);
  }

  return { movieListPage, moviePages };
}

module.exports = retrieve;
