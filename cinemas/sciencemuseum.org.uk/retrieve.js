const cheerio = require("cheerio");
const { format, addMonths } = require("date-fns");
const { fetchText, fetchJson } = require("../../common/utils");
const { domain } = require("./attributes");

const stripClassification = (title) => title.replace(/\s+\([^)]+\)$/i, "");

// The calendar link on a film's page ("Book now") is filtered to the keyword
// its productions are tagged with, e.g. `events?view=calendar&kid=577`.
const getKeywordId = ($) => {
  const href = $('a[href*="events?view=calendar"]').attr("href");
  const match = href?.match(/[?&]kid=(\d+)/);
  return match ? Number(match[1]) : undefined;
};

async function retrieve() {
  const now = new Date();
  const getProductionSeasons = (keywordIds) =>
    fetchJson(
      `https://my.sciencemuseum.org.uk/api/products/productionseasons`,
      {
        method: "POST",
        headers: {
          Accept: "application/json, text/javascript, */*; q=0.01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          productionSeasonIdFilter: [],
          keywordIds,
          startDate: `${format(now, "yyyy-MM-dd")}T00:00`,
          // Only request 6 months ahead. The science museum doesn't schedule
          // further ahead than that, and requesting 1 year returns an error.
          endDate: `${format(addMonths(now, 6), "yyyy-MM-dd")}T23:59`,
          keywords: [],
        }),
      },
    );
  const movieListPage = await getProductionSeasons(null);

  // Expand season entries where performances have different titles
  // (e.g. "Star Trek Season" with 12 different films) into individual entries
  const expandedMovieListPage = movieListPage.productions.flatMap((entry) => {
    const uniqueBaseTitles = [
      ...new Set(
        entry.performances.map((p) => stripClassification(p.performanceTitle)),
      ),
    ];
    const isSeason = entry.productionTitle.toLowerCase().endsWith(" season");
    if (uniqueBaseTitles.length <= 1 && !isSeason) return [entry];

    return uniqueBaseTitles.map((baseTitle) => {
      const matchingPerformances = entry.performances.filter(
        (p) => stripClassification(p.performanceTitle) === baseTitle,
      );
      return {
        ...entry,
        productionSeasonId: `${entry.productionSeasonId}-${matchingPerformances[0].id}`,
        performances: matchingPerformances,
        searchTitle: matchingPerformances[0].performanceTitle,
      };
    });
  });

  const movies = expandedMovieListPage.filter(
    ({ performances }) => performances[0].productTypeId === 3, // Movie
  );
  // The listings carry no link to a film's page, so it is found through the
  // site search. The first result can't be trusted: "Dune (12A)" ranks Dune:
  // Part Three's page above Part One's. A page is only taken once the keyword
  // its booking link filters on covers this production.
  const pages = {};
  const getPage = async (url) => {
    if (!(url in pages)) pages[url] = await fetchText(url);
    return pages[url];
  };
  const productionsByKeyword = {};
  const getProductionIdsForKeyword = async (keywordId) => {
    if (!(keywordId in productionsByKeyword)) {
      const { productions } = await getProductionSeasons([keywordId]);
      // An ignored filter would hand back every production and match any page
      if (productions.length === movieListPage.productions.length) {
        throw new Error(
          `Keyword ${keywordId} returned every production - the keyword filter may have changed`,
        );
      }
      productionsByKeyword[keywordId] = new Set(
        productions.map(({ productionSeasonId }) => productionSeasonId),
      );
    }
    return productionsByKeyword[keywordId];
  };

  const moviePages = {};
  for (const movie of movies) {
    // Seasons split into one entry per film keep their own id as a prefix
    const productionSeasonId = movie.productionSeasonId.split("-")[0];
    const searchTerm = movie.searchTitle || movie.productionTitle;
    const searchResults = await fetchText(
      `${domain}/search?term=${encodeURIComponent(searchTerm)}`,
    );
    const $ = cheerio.load(searchResults);
    const resultPaths = Array.from($(".c-search-results__item h2 a"))
      .map((el) => $(el).attr("href"))
      .filter((href) => href?.startsWith("/"));

    for (const resultPath of resultPaths) {
      const url = `${domain}${resultPath}`;
      const page = await getPage(url);
      const keywordId = getKeywordId(cheerio.load(page));
      if (keywordId === undefined) continue;
      const productionIds = await getProductionIdsForKeyword(keywordId);
      if (productionIds.has(productionSeasonId)) {
        movie.moviePageUrl = url;
        moviePages[url] = page;
        break;
      }
    }

    if (!movie.moviePageUrl) {
      throw new Error(
        `No page found for "${searchTerm}" (${productionSeasonId}) among ${resultPaths.length} search results`,
      );
    }
  }

  return {
    movieListPage: expandedMovieListPage,
    moviePages,
  };
}

module.exports = retrieve;
