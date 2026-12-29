const { startOfDay, format, endOfDay, addYears } = require("date-fns");
const { fetchJson, fetchText } = require("../../common/utils");
const { dailyCache } = require("../cache");

// Shared by every chain whose site is Webedia's Gatsby build, which proxies
// Boxoffice's API under `/api/gatsby-source-boxofficeapi/`. The chain module
// supplies which page to bootstrap from and how to key the chain-wide caches;
// everything after that is identical.
//
// Only the calls to the chain's own domain go through `transport`. The build
// assets (page-data) live on Webedia's CDN, a different host - one Cineworld's
// bot challenge does not cover - so they are always fetched directly.
const directTransport = { text: fetchText, json: fetchJson };

const formatDate = (date) => format(date, "yyyy-MM-dd'T'HH:mm:ss");

async function retrieve(
  { domain, cinemaId },
  { listingPath, cachePrefix, transport = directTransport },
) {
  const mainPage = await dailyCache(`${cachePrefix}-main-page`, async () =>
    transport.text(`${domain}/${listingPath}`),
  );

  // Extract the CMS hash URL from the main page
  const requestPrefix = mainPage.match(/src="([^"]+)webpack-runtime-/i)[1];
  const pageData = await dailyCache(`${cachePrefix}-page-data`, async () =>
    fetchJson(`${requestPrefix}page-data/${listingPath}/page-data.json`),
  );

  if (
    !Array.isArray(pageData.staticQueryHashes) ||
    pageData.staticQueryHashes.length === 0
  ) {
    console.log("Unexpected page data format:");
    console.log(JSON.stringify(pageData, null, 2));
    throw new Error("Unable to retrieve page data blob list");
  }

  let movieData = null;
  let attributeData = null;
  // Run through all page data blobs until we find the ones we want to keep
  for (const hash of pageData.staticQueryHashes) {
    const data = await dailyCache(`${cachePrefix}-${hash}`, async () =>
      fetchJson(`${requestPrefix}page-data/sq/d/${hash}.json`),
    );
    if (data?.data?.allMovie) movieData = data.data.allMovie.nodes;
    if (data?.data?.allAttribute) attributeData = data.data.allAttribute.nodes;
  }

  if (!movieData || !attributeData) {
    console.log("Missing movie or attribute data:");
    console.log(JSON.stringify(movieData, null, 2));
    console.log(JSON.stringify(attributeData, null, 2));
    throw new Error("Unable to retrieve all move or all attribute data");
  }

  const movieIds = movieData.map(({ id }) => id);

  const getMovieDetails = (ids) => {
    const moviesParams = new URLSearchParams();
    moviesParams.append("basic", "false");
    moviesParams.append("castingLimit", "10");
    ids.forEach((movieId) => moviesParams.append("ids", movieId));
    return transport.json(
      `${domain}/api/gatsby-source-boxofficeapi/movies?${moviesParams}`,
    );
  };
  const movieDetails = await getMovieDetails(movieIds);

  const today = new Date();
  const scheduleParams = new URLSearchParams({
    theaters: JSON.stringify({ id: cinemaId, timeZone: "Europe/London" }),
    from: formatDate(startOfDay(today)),
    to: formatDate(endOfDay(addYears(today, 1))),
  });
  const schedule = await transport.json(
    `${domain}/api/gatsby-source-boxofficeapi/schedule?${scheduleParams}`,
  );

  const movieListPage = schedule[cinemaId].schedule;

  // The page data is fixed when the site is built and the schedule is live, so
  // a film can go on sale before the page data has it: "Ice Age: Boiling Point"
  // was bookable at five Cineworlds in December 2026 with no entry there. Its
  // details have to be asked for separately. If none come back the transform
  // throws, which fails this retrieve - see `check-retrieved-data.js`.
  const missingIds = Object.keys(movieListPage).filter(
    (id) =>
      !movieIds.includes(id) &&
      Object.values(movieListPage[id]).some(({ length }) => length > 0),
  );
  if (missingIds.length > 0) {
    console.log(
      `    - Scheduled but not in the page data, fetching details: ${missingIds.join(", ")}`,
    );
    movieDetails.push(...(await getMovieDetails(missingIds)));
  }

  return {
    movieListPage,
    moviePages: { movieData, movieDetails, attributeData },
  };
}

module.exports = retrieve;
