const {
  basicNormalize,
  sanitizeRichText,
  generateShowingId,
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
} = require("../../common/utils");
const {
  parseDate,
  getEventDescription,
  getEventStatus,
  getFestivalCollectionNotes,
} = require("./utils");
const { buildTicketsUrl } = require("./organizer-events");
const attributes = require("./attributes");

// Some organisers run a short season as an Eventbrite series: one event per
// night, all sharing a title, with which film plays on which night written only
// in the description. Unlike expand-line-up-events.js, Eventbrite does give us
// the dates here, as the series' own sessions, each with its own id, start time
// and checkout. What it doesn't give is the film, so the description's line-up
// is read for that and nothing else, and each entry is paired with the session
// on its date.
//
// Unexpanded, the search reaches one session and the organiser sweep drops the
// rest on their title, so the season lands as a single "multiple movies"
// showing on its first night.
//
// An allow-list of series ids for the same reason expand-line-up-events.js is
// one: guessing at prose across every series in the pull would invent
// screenings.
const LINE_UP_SERIES_IDS = [
  // The Griffin, Whetstone - Halloween on the Screen, five films across five
  // nights, 26th to 30th October 2026.
  // https://www.eventbrite.co.uk/e/halloween-on-the-screen-at-the-griffin-tickets-2002715002484
  "2002714960358",
  // UAL London College of Communication - Diasporic Films, a film each
  // Wednesday from 7th October to 25th November 2026, listed as "07/10, Title
  // (Year) - synopsis".
  // https://www.eventbrite.co.uk/e/diasporic-films-tickets-2002518246983
  "2002518087506",
  // Westbourne Grove Church - Westbourne Grove Film Club, every other Saturday,
  // listed as "Saturday, 19 December - The King of Kings". Its sessions run
  // months past the films it has announced.
  // https://www.eventbrite.co.uk/e/westbourne-grove-film-club-tickets-2003353189318
  "2003352795139",
  // Pushkin House - the London School of Continental Philosophy's Philosophy
  // and Cinema Encounters, a film each month from 18th February 2027, listed
  // as a paragraph per night: "18 February 2027", then "Five Easy Pieces
  // (1970) and Hannah Arendt's The Human Condition".
  // https://www.eventbrite.com/e/philosophy-and-cinema-encounters-tickets-2006727089745
  "1998534888651",
];

const DAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

// "🧙 Monday 26th: The Craft" - with whatever emoji the organiser leads with,
// and no month, since the sessions supply it.
const LINE_UP_LINE =
  /^[^\p{L}\p{N}]*(\p{L}+day)\s+(\d{1,2})(?:st|nd|rd|th)?\s*:\s*(.+)$/iu;

// "Hocus Pocus (with Halloween Party to follow £10 a ticket)" - the bracket is
// billing for that night rather than part of the film's name.
const TITLE_WITH_NOTE = /^(.+?)\s*\(([^()]+)\)\s*$/;

// "07/10, <a href="...">MISSISSIPPI MASALA</a> (1991) - The vibrant cultures
// of India...", one list item per night, with no day name or year, since the
// sessions supply them. The items run together once the description is
// flattened to text, so they are read from the list markup itself.
const LIST_ITEM = /<li>(.*?)<\/li>/gis;
const LIST_LINE_UP_ITEM = /^(\d{1,2})\/(\d{1,2}),\s*(.+)$/s;

// "Saturday, 19 December - The King of Kings", the same list with the date
// written out. Anything before the day name is billing for that night - "Film
// Club Christmas Special! Saturday, 19 December - ..." - and is kept as its
// note rather than taken for part of the date.
const LIST_DAY_MONTH_ITEM =
  /^(?:(.*?)\s+)?(\p{L}+day),?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(\p{L}+)\s+[-–—]\s+(.+)$/su;

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

// "<p>18 February 2027<br><em>Five Easy Pieces</em> (1970) and Hannah
// Arendt's <em>The Human Condition</em></p>", a paragraph per night with its
// date on a line of its own. The year is optional, since the sessions supply
// it.
const PARAGRAPH = /<p>(.*?)<\/p>/gis;
const LINE_BREAK = /<br\s*\/?>/i;
const PARAGRAPH_DATE = /^(\d{1,2})(?:st|nd|rd|th)?\s+(\p{L}+)(?:\s+\d{4})?$/u;

// "Five Easy Pieces (1970) and Hannah Arendt's The Human Condition" - the
// film, then what the night pairs it with, which is billing for that night
// rather than part of the film's name.
const TITLE_WITH_YEAR_AND_PAIRING = /^(.+?)\s*\((\d{4})\)\s+and\s+(.+)$/s;

// "MISSISSIPPI MASALA (1991) - The vibrant cultures..." - the year and the
// synopsis are optional, as a night whose film is still to be announced reads
// "*SURPRISE STUDENT SCREENING PICK + INTRO.* - Announced week of event."
const TITLE_WITH_YEAR = /^(.+?)\s*\((\d{4})\)\s*(?:[-–—]\s*(.*))?$/s;
const TITLE_WITH_SYNOPSIS = /^(.+?)\s+[-–—]\s+(.*)$/s;

/**
 * The series id of an event page, if it is one whose line-up we read.
 */
function getLineUpSeriesId(details) {
  const basicInfo = details?.props?.pageProps?.context?.basicInfo;
  if (!basicInfo?.isSeries) return null;
  const seriesId = `${basicInfo.seriesId}`;
  return LINE_UP_SERIES_IDS.includes(seriesId) ? seriesId : null;
}

function parseDayNameLineUp(description) {
  return description.split("\n").reduce((lineUp, line) => {
    const match = line.trim().match(LINE_UP_LINE);
    if (!match) return lineUp;

    const [, dayName, day, remainder] = match;
    if (!DAY_NAMES.includes(basicNormalize(dayName))) return lineUp;

    const titleWithNote = remainder.trim().match(TITLE_WITH_NOTE);
    const [title, note] = titleWithNote
      ? [titleWithNote[1], titleWithNote[2]]
      : [remainder.trim(), undefined];

    return lineUp.concat({
      line: line.trim(),
      dayName: basicNormalize(dayName),
      day: parseInt(day, 10),
      title: title.trim(),
      note: note?.trim(),
    });
  }, []);
}

function getDescriptionMarkup(details) {
  return (
    details.props.pageProps.context.structuredContent?.modules
      .filter(({ type }) => basicNormalize(type) === "text")
      .map(({ text }) => text)
      .join("\n") || ""
  );
}

/**
 * The date and the rest of a list item, in either of the forms a list is
 * written in, or null for an item that isn't a night of the line-up.
 */
function readListItem(line) {
  const numeric = line.match(LIST_LINE_UP_ITEM);
  if (numeric) {
    const [, day, month, remainder] = numeric;
    return {
      day: parseInt(day, 10),
      month: parseInt(month, 10) - 1,
      remainder,
    };
  }

  const written = line.match(LIST_DAY_MONTH_ITEM);
  if (!written) return null;
  const [, note, dayName, day, monthName, remainder] = written;
  const month = MONTH_NAMES.indexOf(basicNormalize(monthName));
  if (month === -1 || !DAY_NAMES.includes(basicNormalize(dayName))) {
    return null;
  }
  return {
    day: parseInt(day, 10),
    month,
    dayName: basicNormalize(dayName),
    note: note?.trim() || undefined,
    remainder,
  };
}

function parseListLineUp(markup) {
  return [...markup.matchAll(LIST_ITEM)].reduce((lineUp, [, item]) => {
    const line = sanitizeRichText(item.replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    const entry = readListItem(line);
    if (!entry) return lineUp;

    const { day, month, dayName, note, remainder } = entry;
    return lineUp.concat({
      line,
      day,
      month,
      dayName,
      note,
      ...readEntryTitle(remainder),
    });
  }, []);
}

/**
 * The film a night of a dated line-up names, with its year and synopsis where
 * the entry gives them.
 */
function readEntryTitle(remainder) {
  const withYear = remainder.match(TITLE_WITH_YEAR);
  const withSynopsis = remainder.match(TITLE_WITH_SYNOPSIS);
  const [title, year, synopsis] = withYear
    ? [withYear[1], withYear[2], withYear[3]]
    : withSynopsis
      ? [withSynopsis[1], undefined, withSynopsis[2]]
      : [remainder, undefined, undefined];

  return {
    // Asterisks are the organiser's emphasis, not part of what the night is
    // called.
    title: title.replace(/^\*+|\*+$/g, "").trim(),
    year,
    synopsis: synopsis?.trim() || undefined,
  };
}

/**
 * A line-up written as a paragraph per night, its date on the first line and
 * its film on the second. Paragraphs of any other shape are the rest of the
 * description and are passed over.
 */
function parseParagraphLineUp(markup) {
  return [...markup.matchAll(PARAGRAPH)].reduce((lineUp, [, paragraph]) => {
    const lines = paragraph.split(LINE_BREAK).map((line) =>
      sanitizeRichText(line.replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim(),
    );
    if (lines.length !== 2) return lineUp;

    const [dateLine, remainder] = lines;
    const date = dateLine.match(PARAGRAPH_DATE);
    if (!date || !remainder) return lineUp;
    const month = MONTH_NAMES.indexOf(basicNormalize(date[2]));
    if (month === -1) return lineUp;

    const withPairing = remainder.match(TITLE_WITH_YEAR_AND_PAIRING);
    return lineUp.concat({
      line: `${dateLine} ${remainder}`,
      day: parseInt(date[1], 10),
      month,
      ...(withPairing
        ? {
            title: withPairing[1].trim(),
            year: withPairing[2],
            note: withPairing[3].trim(),
          }
        : readEntryTitle(remainder)),
    });
  }, []);
}

/**
 * The line-up the description gives, in whichever of the three forms it is
 * written: a line per night naming its day ("Monday 26th: The Craft"), a list
 * item per night naming its date ("07/10, Mississippi Masala (1991)"), or a
 * paragraph per night with its date on a line of its own.
 */
function parseLineUp(details) {
  const dayNameLineUp = parseDayNameLineUp(getEventDescription(details));
  if (dayNameLineUp.length > 0) return dayNameLineUp;
  const markup = getDescriptionMarkup(details);
  const listLineUp = parseListLineUp(markup);
  if (listLineUp.length > 0) return listLineUp;
  return parseParagraphLineUp(markup);
}

/**
 * Pair each session of the series with the line-up entry naming its date.
 *
 * Every session must be claimed by exactly one entry. An entry may go
 * unclaimed only if it comes before every claimed one: the series lists its
 * current and future sessions, so a night that has been and gone drops out of
 * it while the description still names it.
 *
 * The one session that may go unclaimed is one later than every night the
 * line-up dates: an organiser can put a run of dates on sale before choosing
 * their films, and a night whose film isn't named yet has nothing to publish.
 * That needs the line-up's months to place its nights, so it applies only to
 * a dated list; a session among the dated nights with no entry still throws,
 * since that is the line-up and the sessions disagreeing.
 */
function pairSessions(seriesId, lineUp, sessions) {
  const sessionDates = sessions.map((session) =>
    parseDate(session.start.local.slice(0, 16)),
  );
  const lastAnnounced = getLastAnnouncedNight(lineUp, sessionDates);

  const pairs = sessions.map((session, index) => {
    const date = sessionDates[index];
    const entries = lineUp.filter(
      ({ day, month }) =>
        day === date.getDate() &&
        (month === undefined || month === date.getMonth()),
    );
    if (entries.length === 0 && lastAnnounced && date > lastAnnounced) {
      return null;
    }
    if (entries.length !== 1) {
      throw new Error(
        `Expected one line-up entry for the ${date.toDateString()} session ` +
          `(${session.id}) of series ${seriesId}, found ${entries.length}`,
      );
    }

    const [entry] = entries;
    const expectedDayName = DAY_NAMES[date.getDay()];
    if (entry.dayName && entry.dayName !== expectedDayName) {
      throw new Error(
        `Line-up entry "${entry.line}" in series ${seriesId} says ${entry.dayName} ` +
          `but ${date.toDateString()} is a ${expectedDayName}`,
      );
    }

    return { session, date, entry };
  });

  const announced = pairs.filter(Boolean);
  const claimed = announced.map(({ entry }) => lineUp.indexOf(entry));
  if (new Set(claimed).size !== claimed.length) {
    throw new Error(
      `More than one session of series ${seriesId} claims the same line-up entry`,
    );
  }
  const firstClaimed = Math.min(...claimed);
  const strandedEntry = lineUp.find(
    (entry, index) => index > firstClaimed && !claimed.includes(index),
  );
  if (strandedEntry) {
    throw new Error(
      `Line-up entry "${strandedEntry.line}" in series ${seriesId} has no session`,
    );
  }

  return announced;
}

/**
 * The latest night the line-up dates, or null if it doesn't date them all. A
 * line-up gives a day and month but no year, so each night is placed in the
 * year that puts it nearest the series' first session: a December line-up read
 * against sessions running into the new year stays in December of the year
 * before them.
 */
function getLastAnnouncedNight(lineUp, sessionDates) {
  if (sessionDates.length === 0) return null;
  if (lineUp.some(({ month }) => month === undefined)) return null;

  const firstSession = new Date(
    Math.min(...sessionDates.map((date) => date.getTime())),
  );
  const year = firstSession.getFullYear();
  const nights = lineUp.map(({ day, month }) =>
    [year - 1, year, year + 1]
      .map((candidate) => new Date(candidate, month, day))
      .reduce((nearest, candidate) =>
        Math.abs(candidate - firstSession) < Math.abs(nearest - firstSession)
          ? candidate
          : nearest,
      ),
  );
  // A session at any time that day is still that night
  const last = new Date(Math.max(...nights.map((night) => night.getTime())));
  last.setHours(23, 59, 59, 999);
  return last;
}

/**
 * Turn the sessions of a series into one showing per night, each titled with
 * the film the description gives that night.
 *
 * `details` is the event page retrieve fetched, which is one of the sessions,
 * so it is the only one whose ticket availability we know.
 */
function expandSeriesLineUp(event, details, sessions) {
  const {
    id: fetchedSessionId,
    seriesId,
    venue,
  } = details.props.pageProps.context.basicInfo;

  if (!sessions || sessions.length === 0) {
    throw new Error(
      `Expected the sessions of series ${seriesId} to have been retrieved for event ${event.id}`,
    );
  }

  const lineUp = parseLineUp(details);
  if (lineUp.length === 0) {
    throw new Error(
      `Expected a line-up in the description of series ${seriesId} but found none`,
    );
  }

  // A cancelled night still claims its line-up entry, so that the entry isn't
  // reported as missing a session, but publishes nothing.
  const isCancelled = ({ status }) => status === "canceled";
  for (const session of sessions.filter((session) => !isCancelled(session))) {
    if (`${session.venue_id}` !== `${venue.id}`) {
      throw new Error(
        `Session ${session.id} of series ${seriesId} is at venue ${session.venue_id}, ` +
          `not ${venue.id} where the rest of the series is`,
      );
    }
  }

  return pairSessions(seriesId, lineUp, sessions)
    .filter(({ session }) => !isCancelled(session))
    .map(({ session, date, entry }) => {
      const endDate = parseDate(session.end.local.slice(0, 16));
      const duration = (endDate.getTime() - date.getTime()) / 1000 / 60;
      // Only this night's film, never the description as a whole: that names
      // all of them, and is what had the season categorised as one showing of
      // several films.
      const overview = [entry.title, event.summary, entry.synopsis, entry.note]
        .filter(Boolean)
        .join("\n\n");
      const isFetchedSession = `${session.id}` === `${fetchedSessionId}`;

      return {
        showingId: generateShowingId(attributes, session.id),
        title: entry.title,
        url: session.url,
        overview: createOverview({ duration, year: entry.year }),
        performances: [
          createPerformance({
            date,
            notesList: [
              entry.note,
              ...getFestivalCollectionNotes(details, entry.title),
            ],
            url: buildTicketsUrl(session.id),
            // The series endpoint carries no availability, so only the
            // session whose page was fetched can say whether it has sold out.
            status: isFetchedSession ? getEventStatus(details) : {},
            accessibility: createAccessibility(entry.title, {}, overview),
            format: createFormat(entry.title, {}, overview),
            occasions: createOccasions(entry.title, {}, overview, { date }),
          }),
        ],
        matchingHints: { overview },
      };
    });
}

module.exports = {
  getLineUpSeriesId,
  expandSeriesLineUp,
};
