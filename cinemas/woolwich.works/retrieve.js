const { fetchJson, fetchText } = require("../../common/utils");
const { domain } = require("./attributes");

// The venue's what's-on page doesn't list events in its HTML - it fills itself
// in from Algolia in the browser, with these credentials (a search-only key,
// in the site's script bundle). Asking Algolia directly is the same request
// the page makes, without loading the page around it. A rotated key answers
// 403, which fails the retrieve.
const ALGOLIA = {
  appId: "N7R82KO77D",
  apiKey: "af27ea1eea7de1d671e955394bca3321",
  indexName: "instance_dates",
};
const SEARCH_URL = `https://${ALGOLIA.appId}-dsn.algolia.net/1/indexes/${ALGOLIA.indexName}/query`;

// A hit is one event, not one date. The filter is the one the what's-on page
// puts on its screening category: events still to come (or within their
// what's-on window) that the venue hasn't hidden. The category also carries
// TV finale watch parties and football - the transform pipeline's own checks
// take those out, as they do at every venue.
const getScreeningsFilter = (now) =>
  `(nextInstance >= ${now} OR whatsOnExpiryDate >= ${now}) AND ` +
  `eventCategories:screening AND NOT hideFromWhatsOn:true`;

// Algolia's ceiling for a page. The screening category has held 9 events in
// two years (measured 2026-12-14), so paging is slack rather than an
// expectation.
const HITS_PER_PAGE = 1000;
const MAX_PAGES = 10;

const search = (params) =>
  fetchJson(SEARCH_URL, {
    method: "POST",
    headers: {
      "X-Algolia-Application-Id": ALGOLIA.appId,
      "X-Algolia-API-Key": ALGOLIA.apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({ query: "", ...params }),
  });

async function fetchScreenings() {
  const filters = getScreeningsFilter(Math.floor(Date.now() / 1000));
  const hits = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await search({
      filters,
      hitsPerPage: HITS_PER_PAGE,
      page,
    });
    hits.push(...response.hits);
    if (page + 1 >= response.nbPages) return hits;
  }
  throw new Error(
    `Woolwich Works' screenings did not finish within ${MAX_PAGES} pages of ${HITS_PER_PAGE}`,
  );
}

// Screenings are rare enough that none at all is the usual answer, so it can't
// be what says the query has broken. The index as a whole is never empty - it
// keeps past events as well as future ones (319, measured 2026-12-14) - so
// that is asked first: an index renamed, or emptied, shows up as nothing at
// all rather than as the venue quietly going without its screenings.
async function assertIndexAnswers() {
  const { nbHits } = await search({ hitsPerPage: 0 });
  if (!nbHits) {
    throw new Error(
      `Woolwich Works' Algolia index "${ALGOLIA.indexName}" has no events - ` +
        `the index may have been renamed`,
    );
  }
}

async function retrieve() {
  await assertIndexAnswers();
  const screenings = await fetchScreenings();

  // Only the fields read downstream are kept. A hit's description is cut
  // short, and it has no booking link or per-performance times, so each
  // event's own page is fetched for those.
  const hits = screenings.map(({ objectID, title, uri }) => ({
    objectID,
    title,
    uri,
  }));

  const moviePages = {};
  for (const { uri } of hits) {
    const url = `${domain}${uri}`;
    moviePages[url] = await fetchText(url);
  }

  return { hits, moviePages };
}

module.exports = retrieve;
