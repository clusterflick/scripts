const path = require("node:path");
const cheerio = require("cheerio");
const {
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
  generateShowingId,
  readJSON,
} = require("../../common/utils");
const { venueMatchesCinema } = require("../../common/source-utils");
const attributes = require("./attributes");

// A performance is a wall-clock date and time with its zone in a sibling field,
// read in the pipeline's own Europe/London. Only events at a London venue get
// this far, so any other zone means the record disagrees with itself.
const EXPECTED_TIME_ZONE = "Europe/London";

function getPerformanceDate({ id, startDate, startTime, timeZone }, url) {
  if (timeZone !== EXPECTED_TIME_ZONE) {
    throw new Error(
      `Line-Up performance ${id} of ${url} is dated in ${timeZone} - ` +
        `its times cannot be read as ${EXPECTED_TIME_ZONE}`,
    );
  }
  const date = new Date(`${startDate}T${startTime}`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(
      `Unable to parse "${startDate} ${startTime}" for Line-Up performance ${id} of ${url}`,
    );
  }
  return date;
}

// The event's notes are the description, as HTML paragraphs.
function getDescription(html) {
  if (!html) return "";
  const $ = cheerio.load(html);
  return $("p")
    .map((i, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .join("\n");
}

function getVenueAddress({ address }) {
  if (!address) return undefined;
  return [address.street, address.town, address.city, address.postcode]
    .filter(Boolean)
    .join(", ");
}

function isAtCinema({ event }, cinema) {
  const { venue } = event;
  if (!venue?.name) return false;
  const coordinates =
    venue.lat != null && venue.lng != null
      ? { lat: venue.lat, lon: venue.lng }
      : null;
  return venueMatchesCinema(cinema, venue.name, coordinates, {
    eventAddress: getVenueAddress(venue),
  });
}

function convertLineUpEvent({ boxOffice, url, event, performances }) {
  const title = event.name;
  const description = getDescription(event.notes);

  return {
    showingId: generateShowingId(attributes, `${boxOffice}/event/${event.id}`),
    title,
    url,
    overview: createOverview({ duration: event.runTime ?? undefined }),
    performances: performances.map((performance) => {
      const date = getPerformanceDate(performance, url);
      return createPerformance({
        date,
        url: `${boxOffice}/event/${event.id}/performance/${performance.id}`,
        status: { soldOut: performance.totalCapacityRemaining === 0 },
        accessibility: createAccessibility(title, {}, description),
        format: createFormat(title, {}, description),
        occasions: createOccasions(title, {}, description, { date }),
      });
    }),
    // An empty overview makes the matching LLM discard the event outright.
    matchingHints: { overview: description || title },
  };
}

async function findEvents(cinema) {
  const dataSrc = path.join(process.cwd(), "retrieved-data", attributes.id);

  let events = [];
  try {
    const data = await readJSON(dataSrc);
    events = Object.values(data.events || {});
  } catch {
    // Source data may not always be available or required
  }

  return events
    .filter((entry) => entry.performances.length > 0)
    .filter((entry) => isAtCinema(entry, cinema))
    .map(convertLineUpEvent);
}

module.exports = findEvents;
