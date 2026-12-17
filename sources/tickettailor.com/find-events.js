const path = require("node:path");
const cheerio = require("cheerio");
const { parse, differenceInMinutes, isValid } = require("date-fns");
const {
  createPerformance,
  createOverview,
  generateShowingId,
  getText,
  createAccessibility,
  createOccasions,
  createFormat,
  readJSON,
  memoiseOnData,
  getPresenterNote,
} = require("../../common/utils");
const attributes = require("./attributes");
const { venueMatchesCinema } = require("../../common/source-utils");
const startFromDoorsTime = require("../../common/doors-time");
const {
  extractEventIdFromUrl,
  isAccessCodePage,
  isMultipleDates,
  parseDateText,
  parseWithFormats,
  TIME_FORMATS,
} = require("./utils");

function parseEventsFromPage(html, slug) {
  const $ = cheerio.load(html);
  const events = [];

  // Parse each event from the listing page
  $(".events-listing__item").each((index, element) => {
    const $event = $(element);

    // Extract basic event information
    const title = getText($event.find(".event__title a"));
    const eventUrl = $event.find(".event__title a").attr("href");
    const dateText = getText($event.find(".event-meta__date"));
    const locationText = getText($event.find(".event-meta__location"));
    const fullUrl = `https://www.tickettailor.com${eventUrl}`;
    const eventId = extractEventIdFromUrl(eventUrl);
    const event = { slug, title, fullUrl, eventId, locationText };

    // The occurrences of a multi-date event are read off its date picker
    if (isMultipleDates(dateText)) {
      events.push({ ...event, hasMultipleDates: true });
      return;
    }

    // Skip listings that are not a single timed showing
    const parsedDate = parseDateText(dateText);
    if (!parsedDate) return;

    events.push({ ...event, parsedDate });
  });

  return events;
}

// Pull the promoter's own copy off an event page. It's rich text, so take the
// block-level chunks and join them with blank lines rather than letting
// cheerio run every paragraph together into one line.
function parseEventDescription(html) {
  const $ = cheerio.load(html);
  const $description = $(".detail-content__description");
  if ($description.length === 0) return "";

  const parts = [];
  $description.find("p, li, h1, h2, h3, h4, h5").each((index, element) => {
    const text = $(element).text().replace(/\s+/g, " ").trim();
    if (text) parts.push(text);
  });

  return parts.join("\n\n");
}

// Ticket Tailor's escapes for the strings in its inline script, e.g. "\x2F"
function unescapeScriptString(text) {
  return text
    .replace(/\\x([0-9a-f]{2})/gi, (match, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\\(["'\\/])/g, "$1");
}

// The date picker builds its calendar from an inline script, a block per date
// holding each of that day's times, e.g.
//   var thisDate = { available: true, sold_out: false, ... };
//   var time = { id: "9340678", url: "\x2Fcheckout...", date_string: "..." }
//   times.push(time);
//   selectableDates["2026\x2D11\x2D20"] = thisDate;
// The markup only lists a date's times when it has a single one, so read the
// script instead.
function parseDatePage(html, fullUrl) {
  if (!html.includes("var selectableDates = {}")) {
    throw new Error(`No date picker found on the date page for ${fullUrl}`);
  }

  const occurrences = [];
  const dateBlocks = html.matchAll(
    /var thisDate = \{([^}]*)\};([\s\S]*?)selectableDates\["([^"]+)"\] = thisDate;/g,
  );
  for (const [, dateFields, dateBody, dateKey] of dateBlocks) {
    const day = parse(unescapeScriptString(dateKey), "yyyy-MM-dd", new Date());
    if (!isValid(day)) {
      throw new Error(`Unable to parse date "${dateKey}" for ${fullUrl}`);
    }
    const soldOut = /sold_out:\s*true/.test(dateFields);

    for (const [, timeFields] of dateBody.matchAll(
      /var time = \{([\s\S]*?)\}\s*times\.push\(time\);/g,
    )) {
      const field = (name) => {
        const match = timeFields.match(new RegExp(`${name}: "([^"]*)"`));
        if (!match) {
          throw new Error(
            `No ${name} for an occurrence on ${dateKey} for ${fullUrl}`,
          );
        }
        return unescapeScriptString(match[1]);
      };

      // e.g. "<var>7:30 PM</var> - <var>10:00 PM</var>"
      const timeText = cheerio.load(field("date_string")).text().trim();
      const [startText, endText] = timeText.split(" - ");
      const start = parseWithFormats(startText, TIME_FORMATS, day);
      if (!start) {
        throw new Error(
          `Unable to parse time "${timeText}" on ${dateKey} for ${fullUrl}`,
        );
      }
      const end = endText ? parseWithFormats(endText, TIME_FORMATS, day) : null;

      occurrences.push({
        start,
        end,
        url: `https://www.tickettailor.com${field("url")}`,
        status: { soldOut },
      });
    }
  }

  return occurrences;
}

// Some Ticket Tailor slugs aren't venues but festivals, film clubs or other
// organisers who hire out real venues for their screenings. For those, note the
// provenance on each performance so consumers can see who is putting the
// screening on — plain venue slugs (whose events are already matched to that
// venue) need no note. Names are as the organiser gives them on their own
// Ticket Tailor page.
const SLUG_NOTES = {
  colfilmslimited: "Part of the London Colombian Film Festival",
  eastlondonexperimentalfilmclub:
    "Presented by East London Experimental Film Club",
  fridayknights: "Presented by Friday Knights",
  idealcinemaclub: "Presented by Ideal Cinema Club",
  koreanfilmclub: "Presented by Korean Film Club",
  maghrebcine: "Presented by Maghreb Ciné",
  midweekcinema: "Presented by Midweek Cinema",
  offbeatfolkfilm: "Presented by OffBeat Folk Film",
  sickgirlfilms: "Presented by Sick Girl Films",
  sirenscreen: "Presented by Siren Screen",
  wimbledonfilmclub: "Presented by Wimbledon Film Club",
};

// The organisers whose whole programme is film, so every event they list is a
// screening whatever its blurb says. A venue that is mostly not film filters
// its sourced listings on film wording (`common/is-film-event.js`), and that
// test can miss a film club's own copy - Midweek Cinema's "Double Bill: Lady
// Bird (2017) + The Souvenir (2019)" describes a "double-bill" of "films" and
// was dropped. Friday Knights is left out: it runs quizzes, a book club and
// Mario Kart nights alongside its movie club.
const FILM_ORGANISER_SLUGS = new Set(
  Object.keys(SLUG_NOTES).filter((slug) => slug !== "fridayknights"),
);

function convertTicketTailorEvent(event, occurrences, description) {
  const { title, fullUrl, eventId, slug } = event;

  // An organiser slug is the authoritative attribution, so only fall back to
  // the description's opening line for plain venue slugs - where the club
  // putting the screening on is named nowhere else. Promoters pad the rest of
  // the description with prose, so only that opening line is offered.
  const note = SLUG_NOTES[slug] || getPresenterNote(description);

  // Only give a duration when every occurrence agrees on it
  const durations = new Set(
    occurrences.map(({ start, end }) =>
      end ? differenceInMinutes(end, start) : undefined,
    ),
  );

  return {
    showingId: generateShowingId(attributes, eventId),
    title,
    url: fullUrl,
    overview: createOverview({
      duration: durations.size === 1 ? [...durations][0] : undefined,
    }),
    performances: occurrences.map(({ start, url, status }) => {
      // Some organisers list the doors time - see common/doors-time.js
      const { date, notesList: doorsNotes } = startFromDoorsTime(
        start,
        description,
      );
      return createPerformance({
        date,
        url,
        status,
        accessibility: createAccessibility(title, {}, description),
        format: createFormat(title, {}, description),
        occasions: createOccasions(title, {}, description, { date }),
        notesList: [...(note ? [note] : []), ...doorsNotes],
      });
    }),
    // Fall back to the title when a promoter left the description empty - an
    // empty overview makes the matching LLM discard the event outright.
    matchingHints: {
      overview: description || title,
      ...(FILM_ORGANISER_SLUGS.has(slug) ? { filmOrganiser: true } : {}),
    },
  };
}

/**
 * Find events matching a specific cinema
 */
// The same for every cinema asked about, so built once per retrieved file -
// see memoiseOnData.
const parseAllEvents = memoiseOnData((clubPages) =>
  collapseMultipleDateEvents(
    Object.entries(clubPages).flatMap(([slug, html]) =>
      parseEventsFromPage(html, slug),
    ),
  ),
);

// An event is listed once per date, and the listings needn't agree: the
// Mildmay Pantomime had two dates with a single time and two reading
// "Multiple times". Its date picker holds every date, the single-time ones
// included, so an event with any multi-time listing is read from the picker
// once - reading each listing would repeat the picker's performances per
// multi-time date, and its single-time dates on top.
function collapseMultipleDateEvents(events) {
  const multipleDateIds = new Set(
    events
      .filter(({ hasMultipleDates }) => hasMultipleDates)
      .map(({ eventId }) => eventId),
  );
  const seen = new Set();
  return events.flatMap((event) => {
    if (!multipleDateIds.has(event.eventId)) return [event];
    if (seen.has(event.eventId)) return [];
    seen.add(event.eventId);
    const { slug, title, fullUrl, eventId, locationText } = event;
    return [
      { slug, title, fullUrl, eventId, locationText, hasMultipleDates: true },
    ];
  });
}

async function findEvents(cinema) {
  const dataSrc = path.join(
    process.cwd(),
    "retrieved-data",
    "tickettailor.com",
  );

  let clubPages = {};
  let eventPages = {};
  let datePages = {};
  try {
    const data = await readJSON(dataSrc);
    clubPages = data.clubPages || {};
    eventPages = data.eventPages || {};
    datePages = data.datePages || {};
  } catch {
    // Source data may not always be available or required
  }

  // Parse all events from all club pages
  const allEvents = parseAllEvents(clubPages);

  // Match events to the cinema on venue name plus postcode. Ticket Tailor gives
  // no coordinates, only a location string like "Good Shepherd Studios,
  // Leytonstone, E11 3DR", so we key on the name (first part before the comma)
  // and pass the whole string as the address for postcode matching. Delegating
  // to findMatchingCinema keeps this in step with discover-venues and lets an
  // outward-code (e.g. "E8") match through when a source has the inward code
  // slightly wrong.
  const matchingEvents = allEvents.filter((event) => {
    if (!event.locationText) return false;

    // A promoter often books a room rather than the whole venue, and Ticket
    // Tailor puts that first: "Main Hall, The Mildmay Club, N169PR" names the
    // room, not the place. Try each comma-separated part and let the first
    // that matches win. Stripping known room words instead would be unsafe -
    // 39 of the venues we hold are themselves called "... Hall", "... Bar" or
    // "... Studios", so "Cadogan Hall, SW1X 9DQ" would lose its own name.
    // Testing every part can only add matches, never remove one, and each
    // still has to agree with the venue on postcode.
    return event.locationText
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .some((venueName) =>
        venueMatchesCinema(cinema, venueName, null, {
          eventAddress: event.locationText,
        }),
      );
  });

  return matchingEvents.flatMap((event) => {
    const eventPage = eventPages[event.eventId];
    if (!eventPage) {
      throw new Error(
        `No event page retrieved for ${event.fullUrl} - the retrieved data is incomplete`,
      );
    }
    // Only those holding the code can book it, so it is not a public showing.
    if (isAccessCodePage(eventPage)) return [];

    let occurrences;
    if (event.hasMultipleDates) {
      const datePage = datePages[event.eventId];
      if (!datePage) {
        throw new Error(
          `No date page retrieved for ${event.fullUrl} - the retrieved data is incomplete`,
        );
      }
      occurrences = parseDatePage(datePage, event.fullUrl);
    } else {
      const { start, end } = event.parsedDate;
      occurrences = [{ start, end, url: event.fullUrl, status: {} }];
    }
    if (occurrences.length === 0) return [];

    return [
      convertTicketTailorEvent(
        event,
        occurrences,
        parseEventDescription(eventPage),
      ),
    ];
  });
}

module.exports = findEvents;
