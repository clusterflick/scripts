const zlib = require("node:zlib");
const { promisify } = require("node:util");
const { dailyCache } = require("../../common/cache");

const gunzip = promisify(zlib.gunzip);

const IMDB_RATINGS_URL = "https://datasets.imdbws.com/title.ratings.tsv.gz";
const CACHE_KEY = "imdb-ratings-dataset";

let ratingsMap = null;

const downloadAndParseRatings = async () => {
  const response = await fetch(IMDB_RATINGS_URL);
  if (!response.ok) {
    throw new Error(`Failed to download IMDB dataset: ${response.statusText}`);
  }

  const compressedData = Buffer.from(await response.arrayBuffer());
  const decompressedData = await gunzip(compressedData);
  const tsvContent = decompressedData.toString("utf-8");

  // Parse TSV: tconst, averageRating, numVotes
  const lines = tsvContent.trim().split("\n");
  const ratings = {};

  // Skip header row
  for (let i = 1; i < lines.length; i++) {
    const [tconst, averageRating, numVotes] = lines[i].split("\t");
    ratings[tconst] = {
      rating: parseFloat(averageRating),
      reviews: parseInt(numVotes, 10),
    };
  }

  return ratings;
};

const getRatingsMap = async () => {
  if (ratingsMap) return ratingsMap;

  ratingsMap = await dailyCache(CACHE_KEY, downloadAndParseRatings);
  return ratingsMap;
};

// IMDb's ratings dataset lists only titles that have votes, so a film missing
// from it has an IMDb page and no rating yet. It is matched, with
// `rating: null`, and counted as a match without a score rather than as no
// match at all - the IMDb id comes from TheMovieDB, so the page exists.
async function findImdbMatch({ imdbId }) {
  if (!imdbId) return undefined;

  const ratings = await getRatingsMap();
  const data = ratings[imdbId];

  return {
    id: imdbId,
    url: `https://www.imdb.com/title/${imdbId}`,
    reviews: data ? data.reviews : 0,
    rating: data ? data.rating : null,
  };
}

module.exports = findImdbMatch;
