const path = require("node:path");
const { decode } = require("html-entities");
const cheerio = require("cheerio");
const { parse } = require("date-fns");
const { enGB } = require("date-fns/locale/en-GB");
const {
  readJSON,
  generateShowingId,
  createAccessibility,
  createOccasions,
  createFormat,
  basicNormalize,
  getText,
} = require("../../common/utils");
const { createOverview, createPerformance } = require("../../common/utils");
const { extractPeopleNames } = require("../../common/extract-people");
const getDirectors = require("./get-directors");
const attributes = require("./attributes");
const { venueMatchesCinema } = require("../../common/source-utils");
const startFromDoorsTime = require("../../common/doors-time");

// Some TicketSource promoters aren't the venue but film clubs or other organisers
// who put screenings on at venues they don't run, such as Deptford Cinema's
// residencies at The Brookmill and Telegraph Hill Centre. For those, note the
// provenance on each performance so consumers can see who is putting the
// screening on. Keyed on the promoter's URL slug and worded by hand, because
// the promoter name TicketSource hands back is free text - it carries
// addresses, charity numbers and company suffixes - and often just names the
// venue again.
const PROMOTER_NOTES = {
  deptfordcinema: "Presented by Deptford Cinema",
};

function createPerformanceFromHit(
  { dateTimeString, venueSlug, timeHash, hint, promoterNameURL },
  title,
  eventText,
  overview,
) {
  const note = PROMOTER_NOTES[promoterNameURL];

  const listedDate = parse(
    dateTimeString,
    "EEEE do MMMM yyyy hh:mm:ss aa",
    new Date(),
    {
      locale: enGB,
    },
  );
  // Some organisers list the doors time - see common/doors-time.js
  const { date, notesList: doorsNotes } = startFromDoorsTime(
    listedDate,
    overview,
  );
  return createPerformance({
    // `timestamp` is also available on the hit, but TicketSource encodes local
    // UK time as if it were UTC, making it wrong by 1 hour during BST.
    date,
    url: `${attributes.domain}/${venueSlug}/${timeHash}`,
    accessibility: createAccessibility(
      title,
      {
        subtitled:
          basicNormalize(hint).includes("subtitle") ||
          basicNormalize(eventText).includes("subtitle"),
      },
      overview,
    ),
    format: createFormat(title, {}, overview),
    occasions: createOccasions(title, {}, overview, { date }),
    notesList: [...(note ? [note] : []), ...doorsNotes],
  });
}

function convertTicketSourceEvent(hits, moviePages) {
  const {
    event,
    locationSlug,
    venueSlug,
    eventSlug,
    eventHash,
    eventDescription,
    hint,
  } = hits[0]; // Use the first entry for event-level data
  const moviePage = moviePages[eventHash];
  const $ = cheerio.load(moviePage);
  const $eventText = $(".eventText");
  $eventText.find("br").replaceWith("\n");
  const eventText = getText($eventText);

  // Extract movie title from eventDescription if it's in quotes
  // e.g., 'Screening of the movie "LE GANG DES AMAZONES"' -> 'LE GANG DES AMAZONES'
  let title = event;
  const quotedTitleMatch = eventDescription?.match(/"([^"]+)"/);
  if (quotedTitleMatch) title = quotedTitleMatch[1];
  title = decode(title);

  const overview =
    eventText || `${eventDescription || ""}\n${hint || ""}`.trim() || undefined;

  return {
    showingId: generateShowingId(attributes, eventHash),
    title,
    url: `${attributes.domain}/whats-on/${locationSlug}/${venueSlug}/${eventSlug}/${eventHash}`,
    overview: createOverview({}),
    performances: hits.map((hit) =>
      createPerformanceFromHit(hit, title, eventText, overview),
    ),
    matchingHints: {
      overview,
      cast: extractPeopleNames(eventText, { stripAttributions: true }),
      crew: eventText ? getDirectors(eventText) : undefined,
    },
  };
}

/**
 * Find events matching a specific cinema
 */
async function findEvents(cinema) {
  const dataSrc = path.join(
    process.cwd(),
    "retrieved-data",
    "ticketsource.co.uk",
  );

  let movieListPages = [];
  let moviePages = {};
  try {
    const data = await readJSON(dataSrc);
    movieListPages = data.movieListPages || [];
    moviePages = data.moviePages || {};
  } catch {
    // Source data may not always be available or required
  }

  const allHits = movieListPages
    .flatMap(({ hits }) => hits)
    // Remove duplicates; as we're running more than one search, it's possible
    // to get the same values back for both.
    .reduce((acc, hit) => {
      const missingValue = !acc.find(
        (item) => item.performanceId === hit.performanceId,
      );
      if (missingValue) acc.push(hit);
      return acc;
    }, []);

  const matchingEvents = allHits.filter((hit) => {
    const coordinates = { lat: hit._geo.lat, lon: hit._geo.lng };
    return venueMatchesCinema(cinema, hit.venue, coordinates, {
      supportMisconfiguredCoordinates: true,
      eventAddress: [
        hit.venueAdd1,
        hit.venueAdd2,
        hit.venueAdd3,
        hit.venueAdd4,
        hit.venuePostcode,
      ]
        .filter(Boolean)
        .join(", ")
        .trim(),
    });
  });

  // Group by eventId
  const groupedByEventId = matchingEvents.reduce((acc, hit) => {
    if (!acc[hit.eventId]) acc[hit.eventId] = [];
    acc[hit.eventId].push(hit);
    return acc;
  }, {});

  // Convert each group into a single event with multiple performances
  return Object.values(groupedByEventId).map((hits) =>
    convertTicketSourceEvent(hits, moviePages),
  );
}

module.exports = findEvents;
