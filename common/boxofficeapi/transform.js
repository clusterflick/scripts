const { parseISO } = require("date-fns");
const slugify = require("slugify");
const {
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
  getValidFormat,
  generateShowingId,
} = require("../../common/utils");

// Performances which are announced but not yet on sale come back with an empty
// `ticketing` array, so fall back to the film page where they can be booked
// once they open. A missing `ticketing` key is a structure change, not a
// not-on-sale performance, so let that throw.
const getUrl = (data, moviePageUrl) =>
  data.ticketing[0]?.urls[0] ?? moviePageUrl;

// Every Everyman showtime names its screen, but Cineworld leaves the `screen`
// key off many of its showtimes - same-day ones included, so it is not just
// screens yet to be allocated - and that performance has no screen. A `screen`
// that is present without a name is a structure change, so throw.
const getScreenName = ({ id, screen }) => {
  if (screen === undefined) return undefined;
  if (typeof screen?.name !== "string" || !screen.name.trim()) {
    throw new Error(
      `Showtime ${id} has a screen without a name: ${JSON.stringify(screen)}`,
    );
  }
  return screen.name;
};

// The address the site's own code gives a film's page, `slugify` options
// included. The page exists before the page data has the film: with none built,
// the site fills it in in the browser, reading only the id from the address.
// Fetching it would prove nothing, since that HTML doesn't name the film.
const getMoviePath = (filmsPath, { id, title }) =>
  `/${filmsPath}/${slugify(`${id}-${title}`, { lower: true, strict: true })}`;

// Films scheduled at the venue but not in the page data yet, built from their
// details so they read like the ones that are. The details carry the same title
// but no page address, so that is built as the site builds it.
//
// One with no details can't be listed, and skipping it would lose its
// screenings without a word, so throw.
const getMoviesMissingFromPageData = (
  attributes,
  { movieListPage, movieData, movieDetails, filmsPath },
) =>
  Object.keys(movieListPage)
    .filter(
      (movieId) =>
        !movieData.some(({ id }) => id === movieId) &&
        Object.values(movieListPage[movieId]).flat().length > 0,
    )
    .map((movieId) => {
      const movieInfo = movieDetails.find((movie) => movie?.id === movieId);
      if (!movieInfo?.title) {
        throw new Error(
          `Film ${movieId} is scheduled at ${attributes.name} but has no page data or details`,
        );
      }
      const movie = { id: movieId, title: movieInfo.title };
      return { ...movie, path: getMoviePath(filmsPath, movie) };
    });

// `filmsPath` is the section the chain's film pages sit under.
//
// `accessibilityTags` maps a lower-cased showtime tag to the accessibility
// flags it sets. It is per chain because the chains don't tag the same way -
// a tag one chain leaves in the notes may be a dependable marker at another.
//
// A tag that isn't accessibility or format goes into the notes as its
// description. `getTagNote` lets a chain replace that with a short note of its
// own where the description is boilerplate - the API's own `label` is no help
// there, being shouty shorthand ("LASER", "AFS", "UNLIMITED"). Returning
// undefined keeps the description, so a tag the chain hasn't seen still comes
// through.
async function transform(
  attributes,
  { movieListPage, moviePages: { movieData, movieDetails, attributeData } },
  { filmsPath, accessibilityTags, getTagNote = () => undefined },
  sourcedEvents,
) {
  const { domain, cinemaId } = attributes;
  const allMovies = movieData.concat(
    getMoviesMissingFromPageData(attributes, {
      movieListPage,
      movieData,
      movieDetails,
      filmsPath,
    }),
  );
  // The schedule is this venue's own and live, so it alone decides what is
  // showing. The page data also lists each film's theaters, but it can be behind.
  const movies = allMovies.reduce((moviesAtThreate, movie) => {
    if (!movieListPage[movie.id]) return moviesAtThreate;

    const moviePageUrl = `${domain}${movie.path}`;
    const movieInfo = movieDetails.find(({ id }) => id === movie.id) || {};
    // Some chains leave the synopsis off the page data and only carry it on
    // the movie details - Cineworld's page data has none at all.
    const synopsis = movie.synopsis || movieInfo.synopsis;
    const overview = createOverview({
      duration: movieInfo.runtime ? movieInfo.runtime / 60 : undefined,
      categories: movieInfo.genres,
      actors: movieInfo.casting,
      directors: (movieInfo.direction || []).concat(
        movieInfo.coDirection || [],
      ),
      classification: movieInfo.certificate,
      trailer: movie.trailer?.youtube?.[0],
    });

    const performances = Object.values(movieListPage[movie.id])
      .flatMap((dayPerformances) => dayPerformances)
      .filter((performance, index, all) => {
        // The API occasionally returns duplicate performance entries.
        // Deduplicate by startsAt + booking URL to avoid schema validation failures.
        const matchingIndex = all.findIndex(
          ({ startsAt, data }) =>
            startsAt === performance.startsAt &&
            getUrl(data, moviePageUrl) ===
              getUrl(performance.data, moviePageUrl),
        );
        return index === matchingIndex;
      })
      .map((performance) => {
        let accessibility = {};
        let format = {};
        let notesList = [];

        performance.tags.forEach((tag) => {
          if (tag === "Format.Projection.Digital") return;

          const tagId = `${cinemaId}_${tag}`;
          const tagData = attributeData.find(({ id }) => id === tagId);
          if (!tagData) return;

          const tagAccessibility = accessibilityTags[tag.toLowerCase()];
          if (tagAccessibility) {
            accessibility = { ...accessibility, ...tagAccessibility };
            return;
          }

          // Format.Projection.35mm / .70mm etc. - capture the leaf as structured
          // format rather than leaving it in notes (Digital is skipped above).
          const tagFormat = getValidFormat(tag.split(".").pop());
          if (Object.keys(tagFormat).length > 0) {
            format = { ...format, ...tagFormat };
            return;
          }

          // Any tags which aren't accessibility related can be added to notes
          notesList = notesList.concat(
            getTagNote(tag) ?? tagData.localizations[0].description,
          );
        });

        const date = parseISO(performance.startsAt);
        return createPerformance({
          date,
          notesList,
          url: getUrl(performance.data, moviePageUrl),
          screen: getScreenName(performance),
          status: { soldOut: performance.occupancy.rate === 100 },
          accessibility: createAccessibility(
            movie.title,
            accessibility,
            synopsis,
          ),
          format: createFormat(movie.title, format, synopsis),
          occasions: createOccasions(movie.title, {}, synopsis, { date }),
        });
      });

    return moviesAtThreate.concat({
      showingId: generateShowingId(attributes, movie.id),
      title: movie.title,
      url: moviePageUrl,
      overview,
      performances,
      matchingHints: { overview: synopsis },
    });
  }, []);

  if (movies.length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  const listOfSourcedEvents = Object.values(sourcedEvents).flatMap(
    (events) => events,
  );

  return movies.concat(listOfSourcedEvents);
}

module.exports = transform;
