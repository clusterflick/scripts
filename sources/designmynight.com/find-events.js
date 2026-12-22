const path = require("node:path");
const { parse, format, differenceInMinutes } = require("date-fns");
const { enGB } = require("date-fns/locale/en-GB");
const slugify = require("slugify");
const {
  readJSON,
  createOverview,
  createPerformance,
  generateShowingId,
  basicNormalize,
  sanitizeRichText,
  createAccessibility,
  createOccasions,
  createFormat,
} = require("../../common/utils");
const { venueMatchesCinema } = require("../../common/source-utils");
const attributes = require("./attributes");

function parseDateTime(date, time) {
  return parse(`${date} ${time}`, "yyyy-MM-dd HH:mm", new Date(), {
    locale: enGB,
  });
}

/**
 * Extract movie titles from ticket types by removing date/day patterns
 * e.g., "Saturday 1st November- The Addam's Family" -> "The Addam's Family"
 * Returns null if no date pattern was found (indicating it's a generic ticket name)
 */
function extractMovieTitleFromTicketName(ticketName) {
  if (!ticketName) return null;

  const originalName = ticketName;

  let title = ticketName
    // A pop-up that sells the same screening by seat leads with the seating
    // rather than the date ("1 sofa, 2 people - Friday 4th December - Elf"),
    // so the date patterns below - which anchor on the front - never reach it
    // and the seating ends up as the title. Take the seating off first and
    // the film is what's left. The event title is no help here: it names the
    // pop-up ("JOIA Rooftop Christmas Movie Pop Up & Dinner at art'otel London
    // Battersea Power Station") and every film it runs would collapse into it.
    .replace(/^\d+\s+\w+,\s*\d+\s+(?:person|persons|people)\s*[-:]\s*/i, "")
    // Remove common date patterns at the start:
    // - "Saturday 1st November- "
    // - "Sunday 2nd November: "
    .replace(
      /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+.*?[-:]\s*/i,
      "",
    )
    // Remove common date patterns at the end:
    // - "(30th October)"
    // - "(2nd Nov)"
    .replace(
      /\s*\(\d+\w*\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\)\s*$/i,
      "",
    )
    .trim();

  // If the title is unchanged, and it includes a keyword that looks like a
  // ticket name then let's assume it's not a movie title
  const normalizeTitle = basicNormalize(title);
  if (
    title === originalName &&
    (normalizeTitle.includes("admission") ||
      normalizeTitle.includes("cinema") ||
      normalizeTitle.includes("seating") ||
      normalizeTitle.includes("ticket") ||
      normalizeTitle.includes("2 for £") || // E.g. 2 for £20
      normalizeTitle.includes("royal box") ||
      normalizeTitle.includes("table for") ||
      normalizeTitle.includes("advance adult") ||
      normalizeTitle.includes("advance child") ||
      // A bundle priced by who it lets in ("Family Pack Deals (Admits 2
      // adults & 2 children)") is a ticket, not a film
      normalizeTitle.match(/\badmits \d/) ||
      normalizeTitle === "advance" ||
      normalizeTitle === "patreon" ||
      normalizeTitle.match(/^entry\b/i)) // e.g. "Entry" or "Entry with Pizza"
  ) {
    return undefined;
  }

  // A ticket that was nothing but seating ("1 sofa, 2 people") names no film,
  // so it falls back to the event title rather than grouping under an empty one
  if (!title) return undefined;

  return title;
}

/**
 * art'otel Hoxton sells each screening of its Halloween season as a ticket
 * type named only for its date ("Saturday 24 October"), with the film in the
 * ticket's description and the time on the ticket. Every occurrence carries
 * every one of those tickets, so a ticket is only a screening on the
 * occurrence whose date it names - and that occurrence supplies the year the
 * name leaves out.
 */
const DATE_ONLY_TICKET_NAME =
  /^(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\s+\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)$/i;

function isTicketForOccurrenceDate(ticketName, occurrenceDate) {
  const date = parse(occurrenceDate, "yyyy-MM-dd", new Date(), {
    locale: enGB,
  });
  const ticketDate = ticketName.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1");
  return (
    format(date, "EEEE d MMMM", { locale: enGB }).toLowerCase() ===
    ticketDate.toLowerCase().replace(/\s+/g, " ")
  );
}

function getMovieTitleFromTicketDescription(ticketType) {
  const title = sanitizeRichText(ticketType.description ?? "").trim();
  if (!title || title.includes("\n")) {
    throw new Error(
      `DesignMyNight ticket "${ticketType.name}" is named only for its date, but its description ${JSON.stringify(ticketType.description)} is not a single film title`,
    );
  }
  return title;
}

/**
 * The key a movie title is grouped and identified by. The showing id is built
 * from this same value, so grouping on anything else lets two ticket names
 * that slugify alike claim one id as two events - which is what art'otel
 * Battersea sold on 29th October, the chair naming the film "Edward
 * Scissorhands (29th October) - Dinner in TOZI Pizzeria & Cicchetti Bar" and
 * the sofa naming it "Edward Scissorhands (29th October)  Dinner in TOZI
 * Pizzeria & Cicchetti Bar". One screening, two spellings, one id.
 */
const getMovieTitleKey = (movieTitle) =>
  slugify(basicNormalize(movieTitle), { strict: true });

/**
 * Whether an occurrence never had a ticket to sell. An empty `ticket_types`
 * doesn't say so on its own: one whose online sales have closed comes back empty
 * too, and is not listed. (One that has sold out normally keeps its ticket
 * types, and is listed as sold out.) The King's Arms Wandsworth's weekly movie
 * night never had any - 49 dates, none with a ticket ever on offer - and all of
 * them were being dropped.
 */
const isUnticketed = (occurrence) =>
  occurrence.ticket_types.length === 0 &&
  occurrence.total_tickets_ever_available === 0;

const isListed = (occurrence) =>
  !occurrence.cancelled &&
  (occurrence.ticket_types.length > 0 || isUnticketed(occurrence));

/**
 * When an occurrence starts and ends. The tickets say where there are any,
 * since films sharing an occurrence each have their own time on their own
 * ticket; an unticketed one has only the occurrence's own times.
 */
function getOccurrenceTimes(occurrence) {
  const { start_time: startTime, end_time: endTime } = isUnticketed(occurrence)
    ? occurrence
    : occurrence.ticket_types[0];
  return { startTime, endTime };
}

/**
 * Check if occurrences contain multiple different movies based on ticket names
 */
function extractMovieGroupsFromOccurrences(occurrences) {
  const movieGroups = new Map();

  const addToGroup = (key, title, occurrence) => {
    if (!movieGroups.has(key)) movieGroups.set(key, { title, occurrences: [] });
    movieGroups.get(key).occurrences.push(occurrence);
  };

  for (const occurrence of occurrences) {
    if (occurrence.cancelled) continue;

    // Get all unique movie titles from this occurrence's ticket types, keyed by
    // the key they will be identified by, so an occurrence sold under two
    // spellings of one film is added to that film's group once. Each title
    // keeps its own tickets, since films sharing an occurrence each have their
    // own time on their own ticket
    const ticketMovieTitles = new Map();
    const datedScreenings = [];
    for (const ticketType of occurrence.ticket_types ?? []) {
      if (DATE_ONLY_TICKET_NAME.test(ticketType.name.trim())) {
        if (
          isTicketForOccurrenceDate(ticketType.name.trim(), occurrence.date)
        ) {
          datedScreenings.push(ticketType);
        }
        continue;
      }

      const extractedTitle = extractMovieTitleFromTicketName(ticketType.name);
      if (!extractedTitle) continue;
      const key = getMovieTitleKey(extractedTitle);
      // A title left with nothing to slugify can carry no key of its own, so
      // it falls back to the event title the way a missing title does
      if (!key) continue;
      if (!ticketMovieTitles.has(key)) {
        ticketMovieTitles.set(key, { title: extractedTitle, ticketTypes: [] });
      }
      ticketMovieTitles.get(key).ticketTypes.push(ticketType);
    }

    // Each dated ticket is a screening of its own, at its own time, so it is
    // grouped as an occurrence carrying that ticket alone
    for (const ticketType of datedScreenings) {
      const movieTitle = getMovieTitleFromTicketDescription(ticketType);
      addToGroup(getMovieTitleKey(movieTitle), movieTitle, {
        ...occurrence,
        is_sold_out: occurrence.is_sold_out || ticketType.is_sold_out,
        ticket_types: [ticketType],
      });
    }
    const hasDatedTickets = (occurrence.ticket_types ?? []).some(({ name }) =>
      DATE_ONLY_TICKET_NAME.test(name.trim()),
    );

    // If we found movie titles in tickets, group this occurrence by those
    // titles, each carrying only the tickets for its film - art'otel Hoxton
    // sells four films on one date as four tickets, and taking the first
    // ticket's time put all four at 11:00
    if (ticketMovieTitles.size > 0) {
      for (const [key, { title, ticketTypes }] of ticketMovieTitles) {
        addToGroup(key, title, {
          ...occurrence,
          is_sold_out:
            occurrence.is_sold_out ||
            ticketTypes.every(({ is_sold_out: soldOut }) => soldOut),
          ticket_types: ticketTypes,
        });
      }
    } else if (!hasDatedTickets) {
      // No movie title found in tickets, use null key (will use event title)
      addToGroup(null, null, occurrence);
    }
  }

  return movieGroups;
}

function convertDesignMyNightEvent(
  eventId,
  eventData,
  listingData,
  movieTitle,
  movieTitleKey,
  occurrences,
) {
  const { event } = eventData;

  // Use provided movie title or fall back to event title
  const title = movieTitle || event.title;

  // Get the full URL from the listing data or construct it
  const listingUrl =
    listingData?.path || `${attributes.domain}${event.event_url}`;
  const eventUrl = `${listingUrl}#:~:text=${encodeURIComponent(title)}`;

  // Calculate duration for each occurrence to check if they're consistent
  const durations = occurrences.filter(isListed).map((occurrence) => {
    const { startTime, endTime } = getOccurrenceTimes(occurrence);
    const startDateTime = parseDateTime(occurrence.date, startTime);
    const endDateTime = parseDateTime(occurrence.end_date, endTime);
    return differenceInMinutes(endDateTime, startDateTime);
  });

  // Only include duration if all occurrences have the same duration
  const uniqueDurations = [...new Set(durations)];
  const durationMinutes =
    uniqueDurations.length === 1 && uniqueDurations[0] > 0
      ? uniqueDurations[0]
      : undefined;

  const performances = occurrences.filter(isListed).map((occurrence) => {
    const { date: startDate, is_sold_out: soldOut } = occurrence;
    const { startTime } = getOccurrenceTimes(occurrence);
    const date = parseDateTime(startDate, startTime);
    return createPerformance({
      date,
      url: eventUrl,
      status: { soldOut },
      accessibility: createAccessibility(title, {}, listingData?.excerpt),
      format: createFormat(title, {}, listingData?.excerpt),
      occasions: createOccasions(title, {}, listingData?.excerpt, { date }),
    });
  });

  // Generate a unique showing ID - if we have a movie title, include the key it
  // was grouped by in the hash
  const showingIdSuffix = movieTitleKey ? `-${movieTitleKey}` : "";
  const showingId = generateShowingId(
    attributes,
    `${eventId}${showingIdSuffix}`,
  );

  return {
    showingId,
    title,
    url: eventUrl,
    overview: createOverview({
      duration: durationMinutes,
    }),
    performances,
    matchingHints: { overview: listingData?.excerpt },
  };
}

async function findEvents(cinema) {
  const dataSrc = path.join(
    process.cwd(),
    "retrieved-data",
    "designmynight.com",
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

  const uniqueListings = Object.values(
    movieListPages.reduce((acc, listing) => {
      acc[listing.designmynight_id] = listing;
      return acc;
    }, {}),
  );

  // Filter movieListPages to find events at this cinema
  const matchingListings = uniqueListings.filter(({ location, venue }) => {
    const coordinates = location
      ? { lat: location.lat, lon: location.lon }
      : null;
    return venueMatchesCinema(cinema, venue.title, coordinates);
  });

  // For each matching listing, get the event data from moviePages
  const events = [];
  for (const listing of matchingListings) {
    const eventId = listing.designmynight_id;
    const eventData = moviePages[eventId];

    if (eventData?.occurrences?.length > 0) {
      // Split event into separate movies if it contains multiple
      const movieGroups = extractMovieGroupsFromOccurrences(
        eventData.occurrences,
      );

      for (const [
        movieTitleKey,
        { title: movieTitle, occurrences },
      ] of movieGroups.entries()) {
        const event = convertDesignMyNightEvent(
          eventId,
          eventData,
          listing,
          movieTitle,
          movieTitleKey,
          occurrences,
        );
        if (event.performances.length > 0) {
          events.push(event);
        }
      }
    }
  }

  return events;
}

module.exports = findEvents;
