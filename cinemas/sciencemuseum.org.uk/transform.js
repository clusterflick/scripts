const cheerio = require("cheerio");
const {
  generateShowingId,
  convertToList,
  getText,
  createOverview,
  createPerformance,
  getValidClassification,
  createAccessibility,
  createOccasions,
  createFormat,
} = require("../../common/utils");
const attributes = require("./attributes");
const { parseISO } = require("date-fns");

const directorMatch = /(^|\s)dirs?\.\s+/i;
const durationMatch = /\s+min(ute)?s?\.?/i;
const yearMatch = /(^|\s)\d{4}($|,)/i;
const classificationMatch = /\s+\(([^)]+)\)$/i;

// Written as free text: "172 mins", "60 minutes including adverts", or for a
// long film "2hrs 46 mins (excluding adverts ...)". Reading only the leading
// number made that last one 2 minutes, so hours are counted too.
const parseDurationMins = (text) => {
  if (!text) return undefined;
  const hours = text.match(/(\d+)\s*(hrs?|hours?)\b/i);
  const mins = text.match(/(\d+)\s*min/i);
  if (!hours && !mins) throw new Error(`Unreadable duration "${text}"`);
  return (
    (hours ? parseInt(hours[1], 10) : 0) * 60 +
    (mins ? parseInt(mins[1], 10) : 0)
  );
};

// A film showing from a 70mm print is headed "Dune: Part Three (cert 12A) 70mm
// IMAX®" on its own page. The feed's title leaves it out, and the description
// says it in wording that changes from film to film.
const imax70mmHeading = /\b70\s?mm\s+imax\b|\bimax\W*70\s?mm\b/i;

const getClassification = (colophonSource, detailsSource, titleSource) => {
  const validClassifications = [
    colophonSource,
    detailsSource,
    titleSource,
  ].filter((value) => getValidClassification(value));
  if (validClassifications.length > 0) {
    return getValidClassification(validClassifications[0]);
  }
  return undefined;
};

const getOverview = (fullColophon, details, trailer, title) => {
  const colophon = convertToList(fullColophon);
  const director = colophon.find((val) => val.match(directorMatch));
  const colophonDuration = colophon.find((val) => val.match(durationMatch));
  const classification = colophon.find((val) => val.match(classificationMatch));
  const rawDuration = details.duration || colophonDuration;

  return createOverview({
    duration: parseDurationMins(rawDuration),
    year: colophon.find((val) => val.match(yearMatch)),
    directors: director?.replace(directorMatch, ""),
    classification: getClassification(
      classification?.match(classificationMatch)?.[1],
      details.age?.replace(/\s+/g, ""),
      title.match(classificationMatch)?.[1],
    ),
    trailer,
  });
};

async function transform({ movieListPage, moviePages }, sourcedEvents) {
  const movies = [];

  for (const movie of movieListPage) {
    // Ignore entries which aren't actually movies
    if (!movie.moviePageUrl) continue;

    const moviePage = moviePages[movie.moviePageUrl];
    const $ = cheerio.load(moviePage);

    const trailer = $(".video-embed-field-provider-youtube iframe").attr("src");
    let $colophon = Array.from($(".c-wysiwyg").first().children()).find(
      (el) => {
        const value = getText($(el));
        return (
          value.match(directorMatch) &&
          value.match(durationMatch) &&
          value.match(yearMatch)
        );
      },
    );

    const details = {};
    Array.from($(".c-info-block--primary ul .o-label")).forEach((el) => {
      const key = getText($(el)).toLowerCase().replace(":", "");
      const parent = $(el).parent();
      $(el).remove();
      const value = getText(parent);
      details[key] = value;
    });

    const title = movie.searchTitle || movie.productionTitle;

    // The Science Museum's only cinema is its single IMAX screen (the Ronson
    // Theatre), so every screening is an IMAX presentation - a venue-level fact
    // that can't be read from the title. It has no other structured format data
    // and marks dimension only in the title as a bare "2D"/"3D" before the
    // classification (e.g. "T. Rex 3D (PG)", "Apollo 11 ... 2D (U)"). That bare
    // form is too risky to match generically ("Piranha 3D (18)"), but here every
    // "2D"/"3D" reliably denotes the screening, so read it as structured format.
    //
    // The feed's title doesn't always carry it: "A Beautiful Planet (U)" is
    // headed "A Beautiful Planet 3D (U)" on its own page, so that is read when
    // the title says nothing.
    const heading = getText($("h1").first());
    const dimensionPattern = /\b([23])d\b/i;
    const dimensionMatch =
      title.match(dimensionPattern) || heading.match(dimensionPattern);
    const format = {
      presentation: "imax",
      ...(imax70mmHeading.test(heading) ? { source: "imax-70mm" } : {}),
      ...(dimensionMatch ? { dimension: `${dimensionMatch[1]}d` } : {}),
    };

    const overview = Array.from($(".c-wysiwyg").first().children())
      .map((el) => getText($(el)))
      .join("\n")
      .split("\n")
      .map((value) => value.trim())
      .filter((value) => !!value)
      .join("\n");

    // The exhibition format ("IMAX 70mm screenings of ...") now lives only in the
    // page's meta description, not the body copy - the body just carries the
    // venue boast "70mm IMAX cinema", which the format matcher deliberately
    // ignores (it describes the room, not the print). Feed the meta descriptions
    // into format detection so a genuine "IMAX 70mm screenings" is picked up. Kept
    // out of `overview` so this marketing copy doesn't pollute the accessibility
    // text or the movie-matching hints.
    const metaDescription = [
      $('meta[name="description"]').attr("content"),
      $('meta[property="og:description"]').attr("content"),
    ]
      .filter(Boolean)
      .join("\n");
    const formatDescription = [overview, metaDescription]
      .filter(Boolean)
      .join("\n");

    movies.push({
      showingId: generateShowingId(attributes, movie.productionSeasonId),
      title,
      url: movie.moviePageUrl,
      overview: getOverview(getText($($colophon)), details, trailer, title),
      performances: movie.performances.map(
        ({
          iso8601DateString,
          actionUrl,
          performanceStatusMessage,
          hasLimitedSeatingAvailable,
        }) => {
          const date = parseISO(iso8601DateString);
          return createPerformance({
            date,
            notesList: hasLimitedSeatingAvailable
              ? ["Limited seating available"]
              : [],
            url: actionUrl,
            screen: details.location?.split(",")[0]?.trim(),
            status: {
              soldOut: performanceStatusMessage.toLowerCase() === "sold out",
            },
            accessibility: createAccessibility(title, {}, overview),
            format: createFormat(title, format, formatDescription),
            occasions: createOccasions(title, {}, overview, { date }),
          });
        },
      ),
      matchingHints: { overview },
    });
  }

  if (movies.length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  const listOfSourcedEvents = Object.values(sourcedEvents).flatMap(
    (events) => events,
  );
  return movies.concat(listOfSourcedEvents);
}

module.exports = transform;
