const { parse, isValid } = require("date-fns");
const {
  createAccessibility,
  createOccasions,
  createFormat,
  createOverview,
  createPerformance,
  generateShowingId,
} = require("../../common/utils");
const { isFilmEvent } = require("../../common/is-film-event");
const attributes = require("./attributes");
const { parseEventPage } = require("./utils");

// Its films are as often at a partner cinema - Future Classics runs at the
// Garden and Regent Street Cinema, which list it themselves - so only those at
// the institute's own building are its listings.
const isAtInstitute = ({ place }) => /Buckingham Gate/i.test(place);

// "The December 02 2026, 18:00 (Local time)". An event over several days -
// "From November 27 2026 To January 29 2027" - gives no time for any one day.
function parseStart(dateText, url) {
  const match = dateText.match(/^The (\w+ \d{1,2} \d{4}), (\d{1,2}:\d{2})/);
  if (!match) {
    throw new Error(`No single start time in "${dateText}" for ${url}`);
  }
  const date = parse(
    `${match[1]} ${match[2]}`,
    "MMMM d yyyy HH:mm",
    new Date(),
  );
  if (!isValid(date)) {
    throw new Error(`Could not parse "${dateText}" for ${url}`);
  }
  return date;
}

async function transform({ eventPages }, sourcedEvents) {
  const movies = Object.entries(eventPages)
    .map(([url, html]) => ({ url, ...parseEventPage(html, url) }))
    .filter(isAtInstitute)
    // Most of the programme is talks, book clubs and exhibitions
    .filter(({ title, description }) => isFilmEvent(`${title} ${description}`))
    .map(({ url, title, date: dateText, description }) => {
      const date = parseStart(dateText, url);
      return {
        showingId: generateShowingId(attributes, url),
        title,
        url,
        overview: createOverview({}),
        performances: [
          createPerformance({
            date,
            url,
            accessibility: createAccessibility(title, {}, description),
            format: createFormat(title, {}, description),
            occasions: createOccasions(title, {}, description, { date }),
          }),
        ],
        matchingHints: { overview: description },
      };
    });

  return movies.concat(Object.values(sourcedEvents).flat());
}

module.exports = transform;
