const { parse } = require("date-fns");
const { decode } = require("html-entities");
const {
  createAccessibility,
  createOccasions,
  createFormat,
  createOverview,
  createPerformance,
  generateShowingId,
  sanitizeRichText,
} = require("../../common/utils");
const attributes = require("./attributes");

// The Films category also holds the institution's courses about film - a term
// of Friday mornings on "Graham Greene in the Cinema" - which are lectures,
// not screenings.
const isCourse = ({ categories }) =>
  categories.some(({ slug }) => slug === "courses-workshops");

function getDate({ start_date, timezone, url }) {
  // The local time is only London time if the event says it is
  if (timezone !== "Europe/London") {
    throw new Error(`Unexpected timezone "${timezone}" for ${url}`);
  }
  const date = parse(start_date, "yyyy-MM-dd HH:mm:ss", new Date());
  if (isNaN(date)) {
    throw new Error(`Could not parse start date "${start_date}" for ${url}`);
  }
  return date;
}

async function transform({ events }, sourcedEvents) {
  const movies = events
    .filter((event) => !isCourse(event))
    .map((event) => {
      const title = decode(event.title).trim();
      if (!title) throw new Error(`No title for ${event.url}`);
      const date = getDate(event);
      const description = sanitizeRichText(event.description);

      return {
        showingId: generateShowingId(attributes, event.id),
        title,
        url: event.url,
        overview: createOverview({}),
        performances: [
          createPerformance({
            date,
            url: event.url,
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
