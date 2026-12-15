const normalizeName = require("../../common/normalize-name");
const normalizeTitle = require("../../common/normalize-title");
const {
  compareAsSimilar,
  basicNormalize,
  sleep,
} = require("../../common/utils");

const getNameOptions = (name) => [
  normalizeName(name),
  // Reverse order of names
  normalizeName(name.split(" ").reverse().join(" ")),
  // Remove middle names
  normalizeName(`${name.split(" ").at(0)} ${name.split(" ").at(-1)}`),
  // Just first initial of first name, in case abreviations are being used
  normalizeName(`${name.split(" ").at(0)[0]} ${name.split(" ").at(-1)}`),
];

const getDirectors = (credits) =>
  (credits?.crew ?? [])
    .filter(({ job }) => basicNormalize(job) === "director")
    .flatMap(({ name }) => getNameOptions(name));

// A source can list a film under a title TheMovieDB only has as an
// alternative: Rotten Tomatoes calls Star Wars "Star Wars: Episode IV - A New
// Hope" and Mad Max 2 "Mad Max 2: The Road Warrior". So a result is a candidate
// if it matches any of the film's titles. That is loose, and it's the year and
// director checks that keep it safe, so every candidate is checked in turn
// rather than only the first: with dozens of alternative titles, a film of the
// same name from the same years is more likely to come first.
const getMovieTitles = (movie) =>
  new Set(
    [
      movie.title,
      movie.originalTitle,
      movie.americanTitle,
      ...(movie.alternativeTitles ?? []),
    ]
      .filter(Boolean)
      .map(normalizeTitle)
      .filter(Boolean),
  );

const getMatchFromSearchResults = async (
  movie,
  searchResults,
  matcher,
  getDirectorsForMatch,
) => {
  const movieTitles = getMovieTitles(movie);
  const candidates = searchResults.filter(
    ({ title, year }) =>
      movieTitles.has(normalizeTitle(title)) && matcher({ title, year }, movie),
  );
  if (candidates.length === 0) return;

  // Don't try to check director for theatre recordings
  if (
    normalizeTitle(movie.title).startsWith("metropolitan opera ") ||
    normalizeTitle(movie.title).startsWith("national theatre ")
  ) {
    return candidates[0];
  }

  const movieDirectors = getDirectors(movie.credits);
  for (const candidate of candidates) {
    const directorsForMatch = await getDirectorsForMatch(candidate);
    const directorsForMatchOptions = directorsForMatch.flatMap(getNameOptions);
    const matchingDirector = movieDirectors.find((movieDirector) =>
      directorsForMatchOptions.some((directorForMatchOption) =>
        compareAsSimilar(
          normalizeName(movieDirector),
          normalizeName(directorForMatchOption),
        ),
      ),
    );
    if (matchingDirector) return candidate;
  }
};

const narrowYearRangeMatcher = (searchResult, movie) => {
  const searchResultYear = parseInt(searchResult.year, 10);
  const movieYear = parseInt(movie.year, 10);
  return searchResultYear >= movieYear - 1 && searchResultYear <= movieYear + 1;
};

const broadYearRangeMatcher = (searchResult, movie) => {
  const searchResultYear = parseInt(searchResult.year, 10);
  const movieYear = parseInt(movie.year, 10);
  return searchResultYear >= movieYear - 7 && searchResultYear <= movieYear + 7;
};

const noYearRangeMatcher = () => {
  return true;
};

const normaliseAndParseInt = (value) => parseInt(value.replaceAll(",", ""), 10);

const getMatch = async (movie, getSearchResults, getDirectorsForMatch) => {
  // Search using the US title
  const searchResultsTitleUs = await getSearchResults(movie.americanTitle);

  const matchFromTitleResultsUs = await getMatchFromSearchResults(
    movie,
    searchResultsTitleUs,
    narrowYearRangeMatcher,
    getDirectorsForMatch,
  );
  if (matchFromTitleResultsUs) return matchFromTitleResultsUs;

  const looserMatchFromTitleResultsUs = await getMatchFromSearchResults(
    movie,
    searchResultsTitleUs,
    broadYearRangeMatcher,
    getDirectorsForMatch,
  );
  if (looserMatchFromTitleResultsUs) return looserMatchFromTitleResultsUs;

  // Then search using the title
  const searchResultsTitle = await getSearchResults(movie.title);

  const matchFromTitleResults = await getMatchFromSearchResults(
    movie,
    searchResultsTitle,
    narrowYearRangeMatcher,
    getDirectorsForMatch,
  );
  if (matchFromTitleResults) return matchFromTitleResults;

  const looserMatchFromTitleResults = await getMatchFromSearchResults(
    movie,
    searchResultsTitle,
    broadYearRangeMatcher,
    getDirectorsForMatch,
  );
  if (looserMatchFromTitleResults) return looserMatchFromTitleResults;

  // Then seaech without year
  const closeMatchFromTitleResultsUs = await getMatchFromSearchResults(
    movie,
    searchResultsTitleUs,
    noYearRangeMatcher,
    getDirectorsForMatch,
  );
  if (closeMatchFromTitleResultsUs) return closeMatchFromTitleResultsUs;

  const closeMatchFromTitleResults = await getMatchFromSearchResults(
    movie,
    searchResultsTitle,
    noYearRangeMatcher,
    getDirectorsForMatch,
  );
  if (closeMatchFromTitleResults) return closeMatchFromTitleResults;
};

async function findSourceMatch(
  {
    title,
    original_title: originalTitle,
    alternative_titles: alternativeTitles,
    release_date: releaseDate,
    credits,
  },
  { getMatch, getSearchResults, getDirectorsForMatch, getScore },
) {
  const americanTitleDetails = alternativeTitles?.titles?.find(
    ({ iso_3166_1: country }) => basicNormalize(country) === "us",
  );
  const americanTitle = americanTitleDetails?.title ?? title;
  const year = releaseDate.split("-")[0];
  const match = await getMatch(
    {
      title,
      originalTitle,
      americanTitle,
      alternativeTitles: alternativeTitles?.titles?.map(
        ({ title: alternativeTitle }) => alternativeTitle,
      ),
      year,
      credits,
    },
    getSearchResults,
    getDirectorsForMatch,
  );
  if (!match) return undefined;

  let score;
  try {
    score = await getScore(match);
  } catch {
    // If something goes wrong, wait 3 seconds and try again
    await sleep(3_000);
    try {
      score = await getScore(match);
    } catch {
      console.log(`Error retriving score for "${match.title}"`);
    }
  }
  if (!score) return undefined;

  return score;
}

module.exports = {
  getNameOptions,
  getDirectors,
  getMatchFromSearchResults,
  narrowYearRangeMatcher,
  broadYearRangeMatcher,
  normaliseAndParseInt,
  getMatch,
  findSourceMatch,
};
