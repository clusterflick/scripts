const { format, isSameDay, startOfDay, endOfDay } = require("date-fns");
const {
  createAccessibility,
  createOccasions,
  createFormat,
  createOverview,
  createPerformance,
  generateShowingId,
} = require("../../common/utils");
const attributes = require("./attributes");
const { parseShowings, parseCalendar } = require("./utils");

// The calendar entry for a screening never names the film - it is always
// "St Johns Leytonstone Cinema" - so it is found by day.
const isCinemaEntry = ({ title }) => /\bcinema\b/i.test(title || "");

const CALENDAR_TIME_NOTE =
  "Time from the church calendar, which books the screening from then";

async function transform({ movieListPage, calendar }, sourcedEvents) {
  const today = startOfDay(new Date());
  const entries = parseCalendar(calendar);
  const cinemaEntries = entries.filter(isCinemaEntry);
  // The feed only runs a few weeks ahead, so a film listed further out has no
  // entry yet. Within the feed a film without one is a mismatch, and fails.
  const calendarEnd = endOfDay(
    new Date(Math.max(...entries.map(({ start }) => start))),
  );

  const movies = parseShowings(movieListPage)
    .filter(({ date }) => date >= today && date <= calendarEnd)
    .map(({ date: day, title }) => {
      const matches = cinemaEntries.filter(({ start }) =>
        isSameDay(start, day),
      );
      if (matches.length !== 1) {
        throw new Error(
          `Expected one cinema entry on the church calendar for ${title} on ${format(day, "d MMM yyyy")}, found ${matches.length}`,
        );
      }
      // The entry is the booking of the church for the screening, so its start
      // is the time the church gives rather than one the film is known to
      // begin at - the page says nothing more precise.
      const [{ start: date }] = matches;

      return {
        showingId: generateShowingId(
          attributes,
          `${format(date, "yyyy-MM-dd-HHmm")}-${title}`,
        ),
        title,
        url: attributes.url,
        overview: createOverview({}),
        performances: [
          createPerformance({
            date,
            url: attributes.url,
            notesList: [CALENDAR_TIME_NOTE],
            accessibility: createAccessibility(title, {}, ""),
            format: createFormat(title, {}, ""),
            occasions: createOccasions(title, {}, "", { date }),
          }),
        ],
        matchingHints: {},
      };
    });

  return movies.concat(Object.values(sourcedEvents).flat());
}

module.exports = transform;
