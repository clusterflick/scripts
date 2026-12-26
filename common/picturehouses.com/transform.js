const cheerio = require("cheerio");
const slugify = require("slugify");
const {
  getText,
  createOverview,
  createPerformance,
  stripNoteLabels,
  createAccessibility,
  createOccasions,
  createFormat,
  getValidFormat,
  generateShowingId,
  isPrivateHire,
} = require("../utils");
const {
  extractPeopleNames,
  extractBracketedNames,
} = require("../extract-people");
const { isNotSportShowing } = require("../is-sport-showing");
const { parseDate } = require("./utils");
const startFromDoorsTime = require("../doors-time");

// Strand/marketing labels whose description is just blurb ("Screen Arts:
// Bringing world-class arts productions to the big screen") - keep the strand
// label alone. Info-bearing notes (Silver Screen, Toddler Time, ...) are left
// untouched.
const noteLabels = {
  strip: [
    "Laser Projection",
    "Screen Arts",
    "Picturehouse Docs",
    "Discover",
    "reDiscover",
    "Rephouse",
    "Preview",
    "Live via Satellite",
    "Q&A",
    "Ad and Trailer Free",
  ],
};

function getDetails(data) {
  const $ = cheerio.load(data);
  const details = {};
  $(".directorDiv .directorInner").each(function () {
    const key = getText($(this)).toLowerCase().replace(":", "").trim();
    details[key] = getText($(this).next());
  });
  return details;
}

function getSynopsis(data) {
  const $ = cheerio.load(data);
  return getText($(".synopsisDiv"));
}

// A festival hiring the screen is credited only in the blurb, mid-sentence:
// "... Liberating Cinema UK, a presentation of Serbian Film Festival UK: III.
// Edition in partnership with ..." (Finsbury Park). getPresenterNote reads a
// credit only at the start of the text, so it misses this. The name is a run of
// capitalised words that must include "Festival", since event cinema can as
// easily be "a presentation of" the work itself ("... of Mozart's Don
// Giovanni").
const FESTIVAL_CREDIT_PATTERN =
  /\ba presentation of (?:the )?((?:[A-Z][^\s.,;:!?]*\s+)*Festival(?:\s+[A-Z0-9][^\s.,;:!?]*)*)/;

function getFestivalNotes(synopsis) {
  const match = synopsis.match(FESTIVAL_CREDIT_PATTERN);
  return match ? [`Presented by ${match[1]}`] : [];
}

// `SoldoutStatus` is a four-state flag. Picturehouse's own film page shows
// "SELLING FAST" for 1, "LAST FEW" for 3 and "SOLD OUT" for 2, and the seat
// counts agree: 0 has 25+ seats left, 1 has 5-24, 3 has 2-4, 2 has none. 3 was
// first seen on 24 November 2026, and its page still links through to booking.
// The requested cinema's showings give it as a string and every other cinema's
// as a number, so compare the value rather than its truthiness. Only 2 is sold
// out; anything unlisted throws.
const soldOutStatuses = { 0: false, 1: false, 2: true, 3: false };

function isSoldOut({ SoldoutStatus: soldOutStatus, SessionId: sessionId }) {
  const soldOut = soldOutStatuses[String(soldOutStatus)];
  if (soldOut === undefined) {
    throw new Error(
      `Unexpected SoldoutStatus "${soldOutStatus}" for session ${sessionId}`,
    );
  }
  return soldOut;
}

async function transform(
  attributes,
  { movieListPage: { movies: moviesData }, moviePages },
  sourcedEvents,
) {
  const { domain, cinemaId } = attributes;
  const movies = moviesData
    .reduce((moviesAtCinema, movie) => {
      const slug = slugify(movie.Title, { strict: true }).toLowerCase();
      const showings = movie.show_times.filter(
        (showing) => showing.CinemaId === cinemaId,
      );

      if (showings.length === 0) return moviesAtCinema;

      // Remove private hire entries
      if (isPrivateHire(movie.Title)) return moviesAtCinema;

      const moviePage = moviePages[movie.ScheduledFilmId];
      const id = movie.ScheduledFilmId.trim();
      const details = getDetails(moviePage);
      const overview = createOverview({
        duration: movie.RunTime,
        classification: movie.Rating,
        trailer: movie.TrailerUrl,
        directors: details.director,
        actors: details.starring,
      });

      const synopsis = getSynopsis(moviePage);
      const festivalNotes = getFestivalNotes(synopsis);

      const transformedMovie = {
        showingId: generateShowingId(attributes, id),
        title: movie.Title,
        url: `${domain}/movie-details/${cinemaId}/${id}/${slug}`,
        overview,
        performances: showings.map((showing) => {
          const showingAttributes = showing.attributes || [];
          const hasAttribute = (value) =>
            !!showingAttributes.find(
              ({ attribute }) => attribute.toLowerCase() === value,
            );
          const isFormatAttribute = ({ attribute }) =>
            Object.keys(getValidFormat(attribute)).length > 0;

          const status = {
            soldOut: isSoldOut(showing),
          };

          const accessibility = createAccessibility(
            movie.Title,
            {
              audioDescription: hasAttribute("audio d"),
              relaxed: hasAttribute("relaxed") || hasAttribute("autism fri"),
              babyFriendly:
                hasAttribute("watch baby") ||
                hasAttribute("toddler ti") ||
                hasAttribute("kids' club"),
              dogFriendly: hasAttribute("dogfriend") || hasAttribute("dog fri"),
              hardOfHearing: hasAttribute("hohsub"),
              subtitled: hasAttribute("sub cinema"),
            },
            synopsis,
          );

          // Format markers come from two places: source/presentation (35mm,
          // 70mm, IMAX) live in the attribute objects, while dimension (2D/3D)
          // lives in SessionAttributesNames. Collect both into structured format
          // instead of leaving them in notes.
          //
          // The synopsis is deliberately not read for a format. One blurb is
          // shared by every venue and showing of a film, so "exclusive 70mm
          // presentations" at Central tagged Dune: Part Three as 70mm at every
          // Picturehouse in December 2026, laser screens included.
          const format = [
            ...showingAttributes.map(({ attribute }) => attribute),
            ...(showing.SessionAttributesNames || []),
          ].reduce((acc, token) => ({ ...acc, ...getValidFormat(token) }), {});

          // Some events are sold from their doors time - see
          // common/doors-time.js
          const { date, notesList: doorsNotes } = startFromDoorsTime(
            parseDate(showing.Showtime),
            synopsis,
          );
          return createPerformance({
            date,
            screen: showing.ScreenName,
            notesList: [
              ...festivalNotes,
              ...stripNoteLabels(
                showingAttributes
                  .filter(
                    (attribute) =>
                      ![
                        "audio d",
                        "relaxed",
                        "autism fri",
                        "hohsub",
                        "sub cinema",
                        "dogfriend",
                        "dog fri",
                      ].includes(attribute.attribute.toLowerCase()) &&
                      !isFormatAttribute(attribute),
                  )
                  .map(({ attribute_full: title, description }) =>
                    description ? `${title}: ${description}` : title,
                  ),
                noteLabels,
              ),
              ...doorsNotes,
            ],
            url: `https://web.picturehouses.com/order/showtimes/${cinemaId}-${showing.SessionId}/seats`,
            status,
            accessibility,
            format: createFormat(movie.Title, format),
            occasions: createOccasions(movie.Title, {}, synopsis, { date }),
          });
        }),
        matchingHints: {
          overview: synopsis,
          characters: extractPeopleNames(synopsis),
          cast: extractBracketedNames(synopsis),
          year: details["release date"]?.match(/\s+(\d{4})$/i)?.[1],
        },
      };

      return moviesAtCinema.concat(transformedMovie);
    }, [])
    .filter(isNotSportShowing);

  if (movies.length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  const listOfSourcedEvents = Object.values(sourcedEvents).flatMap(
    (events) => events,
  );
  return movies.concat(listOfSourcedEvents);
}

module.exports = transform;
