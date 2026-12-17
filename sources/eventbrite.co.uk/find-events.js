const path = require("node:path");
const {
  readJSON,
  basicNormalize,
  generateShowingId,
  createAccessibility,
  createOccasions,
  createFormat,
  convertNamesTextToList,
} = require("../../common/utils");
const { createOverview, createPerformance } = require("../../common/utils");
const {
  parseDate,
  getEventVenue,
  getEventDescription,
  getEventStatus,
  getFestivalCollectionNotes,
  isCancelledOnPage,
} = require("./utils");
const attributes = require("./attributes");
const { venueMatchesCinema } = require("../../common/source-utils");
const { isNotNonFilmEvent } = require("../../common/is-non-film-event");
const { isLineUpEvent, expandLineUpEvent } = require("./expand-line-up-events");
const {
  getLineUpSeriesId,
  expandSeriesLineUp,
} = require("./expand-series-line-ups");
const { getSeriesId } = require("./series-sessions");
const { buildTicketsUrl, splitLocalDateTime } = require("./organizer-events");
const startFromDoorsTime = require("../../common/doors-time");

// Eventbrite's own classification, as against the free-text tags an organiser
// adds (prefixed OrganizerTag), which say whatever the organiser likes
const hasEventbriteTag = (tags, prefix, names) =>
  tags.some(
    (tag) =>
      tag.prefix === prefix && names.includes(basicNormalize(tag.display_name)),
  );

const isReligiousEvent = (tags) =>
  hasEventbriteTag(tags, "EventbriteCategory", [
    basicNormalize("Religion & Spirituality"),
  ]) ||
  hasEventbriteTag(tags, "EventbriteSubCategory", [
    basicNormalize("Religious/Spiritual"),
  ]);

const isScreeningEvent = (tags) =>
  hasEventbriteTag(tags, "EventbriteFormat", [basicNormalize("Screening")]) ||
  hasEventbriteTag(tags, "EventbriteSubCategory", [basicNormalize("Film")]);

// Events recovered from an organiser's own calendar carry no `tags`:
// Eventbrite attaches them to search results only, and they are absent from the
// event page too. The tag rules below therefore can't speak to those events -
// the name rules still do, as does isNotNonFilmEvent further down.
function isExcludedEvent({ name, tags = [] }) {
  // Exclude events which are medical screenings
  if (
    tags.some(
      (tag) =>
        basicNormalize(tag.display_name).includes("medical") ||
        basicNormalize(tag.display_name).includes("healthcare"),
    )
  ) {
    return true;
  }

  // Exclude religious events - a carol service, a mosque talk, a church's New
  // Year's Eve celebration held in a hired screen ("New Year's Eve" at
  // Greenwich Picturehouse, whose title is also a film's) - unless Eventbrite
  // files them as a screening, as it does a church's film night
  if (isReligiousEvent(tags) && !isScreeningEvent(tags)) {
    return true;
  }

  return (
    // Exclude film clubs which only discuss the movie but don't have a showing
    basicNormalize(name).startsWith(
      basicNormalize("All Out of Bubblegum Film Club"),
    ) ||
    // Exclude Gaming events
    basicNormalize(name).includes(basicNormalize("Global Game Jam")) ||
    // Exclude online workshops
    basicNormalize(name).includes("online workshop")
  );
}

// Some Eventbrite organisers aren't the venue but film clubs who hire a screen
// for the night. For those, note the provenance on each performance so
// consumers can see who is putting the screening on. Keyed on the organiser id,
// which search results and organiser calendars both carry as
// `primary_organizer_id`, and worded as the organiser names itself on its own
// Eventbrite page.
const ORGANIZER_NOTES = {
  // https://www.eventbrite.co.uk/o/window-seat-cinema-club-121667174975
  121667174975: "Presented by Window Seat Cinema Club",
};

// A few organisers title each night by its place in their strand and name the
// film only in the summary. The venue shows the two together, so the title is
// put back together from them: "FILM CLUB #03" with "The Wood (1999)" is
// "FILM CLUB #03: The Wood (1999)", and normalisation strips the strand for
// matching. Keyed on the organiser id with the shape of the strand's titles,
// so the organiser's other events keep their own titles.
const STRAND_TITLED_ORGANIZERS = {
  // https://www.eventbrite.co.uk/o/yearnersnotfriends-64667051703 - the film
  // club at Time & Space, Deptford
  64667051703: /^FILM CLUB #\d+$/i,
};

function getEventTitle(event) {
  const strandTitle = STRAND_TITLED_ORGANIZERS[event.primary_organizer_id];
  if (!strandTitle || !strandTitle.test(event.name.trim())) return event.name;

  const film = (event.summary || "").trim();
  if (!film) {
    throw new Error(
      `${event.url} is titled "${event.name}" and names no film in its summary`,
    );
  }
  return `${event.name.trim()}: ${film}`;
}

function convertEventbriteEvent(
  event,
  details,
  status = getEventStatus(details),
) {
  const startDate = parseDate(`${event.start_date}T${event.start_time}`);
  const endDate = parseDate(`${event.end_date}T${event.end_time}`);
  const duration = (endDate.getTime() - startDate.getTime()) / 1000 / 60;
  const eventDescription = getEventDescription(details);

  const crewMatch = eventDescription.match(/Dir:(.*)\n/i);
  const castMatch = eventDescription.match(/Cast:(.*)\n/i);
  const overview =
    `Duration: ${duration}\n\n${event.summary}\n\n${eventDescription}`.trim();
  const note = ORGANIZER_NOTES[event.primary_organizer_id];
  const title = getEventTitle(event);
  // Some organisers list the doors time - see common/doors-time.js
  const { date, notesList: doorsNotes } = startFromDoorsTime(
    startDate,
    overview,
  );

  return {
    showingId: generateShowingId(attributes, event.id),
    title,
    url: event.url,
    overview: createOverview({ duration }),
    performances: [
      createPerformance({
        date,
        notesList: [
          note,
          ...getFestivalCollectionNotes(details, title),
          ...doorsNotes,
        ],
        url: event.tickets_url,
        status,
        accessibility: createAccessibility(title, {}, overview),
        format: createFormat(title, {}, overview),
        occasions: createOccasions(title, {}, overview, { date }),
      }),
    ],
    matchingHints: {
      overview,
      crew: crewMatch ? convertNamesTextToList(crewMatch[1]) : undefined,
      cast: castMatch ? convertNamesTextToList(castMatch[1]) : undefined,
    },
  };
}

// `live` and `canceled` are the statuses sessions have been seen with. `started`
// is Eventbrite's documented status for an event under way, not yet seen here:
// a "current" session is one, and a run that lands mid-screening would
// otherwise fail on it. Anything else is a state nobody has decided how to
// publish, so it stops the run rather than guessing.
const PUBLISHED_SESSION_STATUSES = ["live", "started"];
const DROPPED_SESSION_STATUSES = ["canceled"];

/**
 * A session from the series endpoint, in the shape the search results use.
 *
 * The endpoint's `organizer_id` is the id the listings carry as
 * `primary_organizer_id`, which is what an organiser's note is keyed on.
 */
function sessionAsListing(session) {
  const name = session.name?.text;
  if (!name) {
    throw new Error(
      `Session ${session.id} of series ${session.series_id} has no name`,
    );
  }
  const [startDate, startTime] = splitLocalDateTime(
    session.start?.local,
    "start date",
    session.url,
  );
  const [endDate, endTime] = splitLocalDateTime(
    session.end?.local,
    "end date",
    session.url,
  );

  return {
    id: session.id,
    name,
    url: session.url,
    start_date: startDate,
    start_time: startTime,
    end_date: endDate,
    end_time: endTime,
    summary: session.summary || "",
    tickets_url: buildTicketsUrl(session.id),
    primary_organizer_id: session.organizer_id,
  };
}

/**
 * One showing per session of a series, each as it would be had the search
 * reached it.
 *
 * Every session shares the series' name, summary and description, and nothing
 * in the series says which film a session shows - most are a strand under one
 * title, a different film each month. So each stays its own showing, as the
 * sessions already reached have always been, and none is claimed to be another
 * screening of the same film.
 *
 * A session the search or an organiser calendar reached is published from that
 * listing and its own page, exactly as before. The rest are built from the
 * series, with the description of the page that was fetched - shared by every
 * session - and no availability, which only a session's own page reports.
 */
function convertSeriesSessions(
  event,
  details,
  sessions,
  listingsById,
  { isRemoved, getPage },
) {
  const { seriesId, venue } = details.props.pageProps.context.basicInfo;

  if (!sessions) {
    throw new Error(
      `Expected the sessions of series ${seriesId} to have been retrieved for event ${event.id}`,
    );
  }
  if (!venue?.id) {
    throw new Error(`Event ${event.id} of series ${seriesId} names no venue`);
  }

  return sessions.flatMap((session) => {
    if (DROPPED_SESSION_STATUSES.includes(session.status)) return [];
    if (!PUBLISHED_SESSION_STATUSES.includes(session.status)) {
      throw new Error(
        `Session ${session.id} of series ${seriesId} has status "${session.status}", ` +
          `which is neither published nor dropped`,
      );
    }
    if (`${session.venue_id}` !== `${venue.id}`) {
      throw new Error(
        `Session ${session.id} of series ${seriesId} is at venue ${session.venue_id}, ` +
          `not ${venue.id} where the rest of the series is`,
      );
    }

    // A session whose own listing was removed is built from the series, as one
    // the search never reached is
    const listing = listingsById.get(`${session.id}`);
    if (!listing || isRemoved(listing)) {
      return convertEventbriteEvent(sessionAsListing(session), details, {});
    }
    if (listing.is_cancelled || listing.is_online_event) return [];
    const page = getPage(listing);
    if (isCancelledOnPage(page)) return [];
    return convertEventbriteEvent(listing, page);
  });
}

function uniqueEvents(events) {
  const ids = {};
  return events.filter((event) => {
    const isNewEvent = !ids[event.id];
    ids[event.id] = true;
    return isNewEvent;
  });
}

async function findEvents(cinema) {
  const dataSrc = path.join(
    process.cwd(),
    "retrieved-data",
    "eventbrite.co.uk",
  );
  let movieListPages = [];
  let moviePages = {};
  let organizerEvents = [];
  let seriesEvents = {};
  let removedEvents;
  try {
    const data = await readJSON(dataSrc);
    movieListPages = data.movieListPages;
    moviePages = data.moviePages;
    // Releases from before the organiser sweep have no such key.
    organizerEvents = data.organizerEvents || [];
    // Nor does any release from before series line-ups were expanded.
    seriesEvents = data.seriesEvents || {};
    // Nor any from before removed events were named - see hasNoPage below.
    removedEvents = data.removedEvents && new Set(data.removedEvents);
  } catch {
    // Source data may not always be available or required
  }

  // Search results first: where the two overlap, the search carries the richer
  // event, and uniqueEvents keeps whichever it sees first.
  const events = uniqueEvents(
    movieListPages
      .flatMap(({ search_data: { events } }) => events.results)
      .concat(organizerEvents),
  );

  // Every event at a venue we hold has its page retrieved, except one whose
  // page 404s: the organiser removed it, though the search index still lists
  // it. That one is dropped. Any other event without a page is a gap in the
  // retrieve, and throws - published without its page, it went out with no
  // description, no sale status and no series. A release from before removed
  // events were named can't tell the two apart, so there every event without a
  // page is taken to be removed.
  const isRemoved = (event) =>
    removedEvents ? removedEvents.has(event.url) : !moviePages[event.url];
  const getPage = (event) => {
    const page = moviePages[event.url];
    if (!page) {
      throw new Error(
        `No event page retrieved for ${event.url} - the retrieved data is incomplete`,
      );
    }
    return page;
  };

  const filteredEvents = events.filter((event) => {
    if (event.is_cancelled || event.is_online_event) return false;
    if (isRemoved(event)) return false;
    if (isExcludedEvent(event)) return false;

    const venue = getEventVenue(event);
    if (!venue) return false;

    return venueMatchesCinema(cinema, venue.venueName, venue.coordinates, {
      eventAddress: venue.eventAddress,
    });
  });

  // Every session of a series reads back the whole series, so whichever one
  // arrives first expands it and the rest are skipped. Any listing can stand
  // in for its session there, including one this venue's filter turned away,
  // so the lookup is over everything retrieved.
  const expandedSeriesIds = new Set();
  const listingsById = new Map(events.map((event) => [`${event.id}`, event]));

  return filteredEvents
    .flatMap((event) => {
      const details = getPage(event);

      // A listing can still say it is on when its page says it was cancelled -
      // see isCancelledOnPage. A series' sessions each carry their own status,
      // read as they are expanded, so this is the listing's own page only.
      const isCancelled = isCancelledOnPage(details);

      // A handful of listings pack a whole season of screenings into one event,
      // with the individual dates written out only in the body text.
      if (isLineUpEvent(event)) {
        return isCancelled ? [] : expandLineUpEvent(event, details);
      }

      // Others are a series, whose sessions are read from the series rather
      // than from however many of them the search happened to reach. That
      // includes an organiser's collapsed row, whose id is the series' own and
      // whose page carries the series' first ever date.
      const seriesId = getSeriesId(details);
      if (seriesId) {
        if (expandedSeriesIds.has(seriesId)) return [];
        expandedSeriesIds.add(seriesId);

        // A few say only in the body text which film plays on which night.
        if (getLineUpSeriesId(details)) {
          return expandSeriesLineUp(event, details, seriesEvents[seriesId]);
        }
        return convertSeriesSessions(
          event,
          details,
          seriesEvents[seriesId],
          listingsById,
          { isRemoved, getPage },
        );
      }

      if (isCancelled) return [];
      return convertEventbriteEvent(event, details);
    })
    .filter(isNotNonFilmEvent);
}

module.exports = findEvents;
