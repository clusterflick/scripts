const path = require("node:path");
const {
  readJSON,
  generateShowingId,
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
} = require("../../common/utils");
const { venueMatchesCinema } = require("../../common/source-utils");
const startFromDoorsTime = require("../../common/doors-time");
const attributes = require("./attributes");

function eventMatchesCinema(event, cinema, venuesById) {
  return (event.venues || []).some((venue) => {
    const fullVenue = venuesById.get(`${venue.id}`) || venue;
    const eventAddress = [fullVenue.address, fullVenue.city, fullVenue.postcode]
      .filter(Boolean)
      .join(", ");

    return venueMatchesCinema(cinema, fullVenue.name, null, { eventAddress });
  });
}

// Start times arrive as "2026-08-25T18:30:00Z", but the digits are the London
// wall-clock time the event is advertised at, not UTC - the descriptions say
// "18:30" and "3pm" for events stamped 18:30Z and 15:00Z. Taking the "Z" at
// face value puts every event an hour late through BST (and is right by
// accident through GMT). Drop the marker and parse as a local datetime, which
// is correct because the pipeline runs with TZ=Europe/London.
const parseStartTime = (startTime) => {
  if (!startTime) return undefined;
  const date = new Date(startTime.trim().replace(/Z$/, ""));
  return Number.isNaN(date.getTime()) ? undefined : date;
};

// Each tier carries how many tickets it has and how many have gone. An event
// with no tiers sells its tickets elsewhere, so says nothing either way.
const getStatus = ({ ticket_tiers: tiers }) => {
  if (!tiers?.length) return {};
  return {
    soldOut: tiers.every(
      ({ quantity_available: available, quantity_sold: sold }) =>
        available > 0 && sold >= available,
    ),
  };
};

function buildEvent(event) {
  const url = `${attributes.domain}/events/${event.id}`;
  const bookingUrl = event.external_url || url;

  // Some organisers list the event at its doors time and give the screening's
  // own time in the description's running order ("18:30 - Doors open",
  // "19:00 - Film screening").
  const { date: performanceDate, notesList } = startFromDoorsTime(
    parseStartTime(event.start_time),
    event.description,
  );
  return {
    showingId: generateShowingId(attributes, event.id),
    title: event.name,
    url,
    overview: createOverview({}),
    performances: [
      createPerformance({
        date: performanceDate,
        url: bookingUrl,
        notesList,
        status: getStatus(event),
        accessibility: createAccessibility(event.name, {}, event.description),
        format: createFormat(event.name, {}, event.description),
        occasions: createOccasions(event.name, {}, event.description, {
          date: performanceDate,
        }),
      }),
    ],
    matchingHints: { overview: event.description },
  };
}

async function findEvents(cinema) {
  const dataSrc = path.join(process.cwd(), "retrieved-data", "gel.now");

  let data = {};
  try {
    data = await readJSON(dataSrc);
  } catch {
    return [];
  }

  const { events = [], venues = [] } = data;
  const venuesById = new Map(venues.map((venue) => [`${venue.id}`, venue]));

  return events
    .filter((event) => eventMatchesCinema(event, cinema, venuesById))
    .map(buildEvent);
}

module.exports = findEvents;
