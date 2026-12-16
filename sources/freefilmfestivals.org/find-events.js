const path = require("node:path");
const cheerio = require("cheerio");
const {
  createPerformance,
  createOverview,
  createAccessibility,
  createOccasions,
  createFormat,
  generateShowingId,
  readJSON,
  memoiseOnData,
  getText,
  basicNormalize,
} = require("../../common/utils");
const { venueMatchesCinema } = require("../../common/source-utils");
const startFromDoorsTime = require("../../common/doors-time");
const attributes = require("./attributes");

// Event pages are rendered by The Events Calendar, which publishes each
// screening as a schema.org Event. That gives an unambiguous start time and,
// where the venue has been geocoded, its coordinates — both of which the
// human-readable page only carries in looser forms ("Friday 04th September
// 2026" plus a separate "8:00PM").
function getEventData($, url) {
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    let parsed;
    try {
      parsed = JSON.parse($(script).html());
    } catch {
      continue;
    }

    const entries = Array.isArray(parsed) ? parsed : [parsed];
    const event = entries.find((entry) => entry?.["@type"] === "Event");
    if (event) return event;
  }

  throw new Error(
    `Unable to find schema.org event data on ${url} — the page structure may have changed`,
  );
}

// Running times are hand-entered and come in a mix of shapes: "120 mins",
// "106", "2hr", "1hr 49mins" and "2hr 7 mins".
function parseDuration(text) {
  if (!text) return undefined;
  // Double bills list both films ("84 mins / 87 mins"); there is no single
  // running time to report, so leave it off rather than pick one.
  if (text.includes("/")) return undefined;

  const hoursMatch = text.match(/(\d+)\s*hr/i);
  const remainder = hoursMatch
    ? text.slice(hoursMatch.index + hoursMatch[0].length)
    : text;
  const minutesMatch = remainder.match(/\d+/);

  const duration =
    (hoursMatch ? parseInt(hoursMatch[1], 10) * 60 : 0) +
    (minutesMatch ? parseInt(minutesMatch[0], 10) : 0);

  return duration || undefined;
}

// As with the running time, a double bill lists both films' years
// ("1970 / 1972") and neither one describes the event on its own.
function parseYear(text) {
  const match = text?.match(/^\s*(\d{4})\s*$/);
  return match ? match[1] : undefined;
}

// The "Other" meta group is a definition list of hand-entered film details:
// Director, Certificate, Running Time, Year and Country.
function getMeta($) {
  const meta = {};
  $(".tribe-events-meta-group-other dl dt").each((i, term) => {
    const $term = $(term);
    meta[getText($term).toLowerCase()] = getText($term.next("dd"));
  });
  return meta;
}

function getDescription($) {
  return getText($(".tribe-events-single-event-description"))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

// Festivals are named after the neighbourhood that runs them ("Streatham",
// "Peckham & Nunhead"). The catch-all bucket for one-off screenings is named
// "Other Screenings" rather than a place, so it doesn't take the suffix.
function getFestivalNote(festival) {
  return basicNormalize(festival).endsWith("screenings")
    ? `Part of Free Film Festivals' ${festival}`
    : `Part of the ${festival} Free Film Festival`;
}

function parseEvent(html, url, festival) {
  const $ = cheerio.load(html);

  const title = getText($("h1.tribe-events-single-event-title"));
  if (!title) {
    throw new Error(
      `Unable to extract a film title from ${url} — the page structure may have changed`,
    );
  }

  const eventData = getEventData($, url);
  if (!eventData.startDate) {
    throw new Error(
      `Unable to extract a start date from ${url} — the page structure may have changed`,
    );
  }

  const $venue = $(".tribe-events-meta-group-venue");
  const venueText = getText($venue.find(".tribe-venue"));
  if (!venueText) {
    throw new Error(
      `Unable to extract a venue name from ${url} — the page structure may have changed`,
    );
  }

  // Some venues have been entered with their address, or the district they sit
  // in, trailing the name ("The Mud Room, 25 Leigham Ct Rd, London SW16 2ND").
  // Both are carried by the address field below, so keep only the part before
  // the first comma rather than holding the whole string as a venue name.
  const venueName = venueText.split(",")[0].trim();

  // Venue addresses run across several elements, one per line; collapse them
  // back into the single comma-separated string postcode matching expects.
  const venueAddress = getText($venue.find("address.tribe-events-address"))
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .trim();

  // Only some venues have been geocoded; the rest fall back to matching on the
  // address's postcode.
  const { geo } = eventData.location ?? {};
  const coordinates = geo
    ? { lat: geo.latitude, lon: geo.longitude }
    : undefined;

  const meta = getMeta($);
  const description = getDescription($);

  // The event's start is what the organiser entered, which is sometimes when
  // the doors open; the description then says when the film starts ("Doors:
  // 20:00pm Start: 20:30pm").
  const { date, notesList: doorsNotes } = startFromDoorsTime(
    new Date(eventData.startDate),
    description,
  );
  return {
    venueName,
    venueAddress,
    coordinates,
    event: {
      showingId: generateShowingId(
        attributes,
        url.replace(/\/$/, "").split("/").pop(),
      ),
      title,
      url,
      overview: createOverview({
        duration: parseDuration(meta["running time"]),
        year: parseYear(meta.year),
        directors: meta.director,
        classification: meta.certificate,
      }),
      performances: [
        createPerformance({
          date,
          url,
          notesList: [getFestivalNote(festival), ...doorsNotes],
          accessibility: createAccessibility(title, {}, description),
          format: createFormat(title, {}, description),
          occasions: createOccasions(title, {}, description, { date }),
        }),
      ],
      matchingHints: { overview: description },
    },
  };
}

// The same for every cinema asked about, so built once per retrieved file -
// see memoiseOnData.
const parseEvents = memoiseOnData((data) =>
  Object.entries(data.moviePages ?? {}).map(([url, moviePage]) =>
    parseEvent(moviePage.html, url, moviePage.festival),
  ),
);

async function findEvents(cinema) {
  const dataSrc = path.join(
    process.cwd(),
    "retrieved-data",
    "freefilmfestivals.org",
  );

  let data = {};
  try {
    data = await readJSON(dataSrc);
  } catch {
    return [];
  }

  const events = [];

  for (const { venueName, venueAddress, coordinates, event } of parseEvents(
    data,
  )) {
    if (
      venueMatchesCinema(cinema, venueName, coordinates, {
        eventAddress: venueAddress,
      })
    ) {
      events.push(event);
    }
  }

  return events;
}

module.exports = findEvents;
