const { parseISO } = require("date-fns");
const {
  createAccessibility,
  createOccasions,
  createFormat,
  createOverview,
  createPerformance,
  generateShowingId,
} = require("../../common/utils");
const attributes = require("./attributes");

// A listing's event types say what it is, and a film is a "screening" - often
// alongside a talk, as with a director's Q&A.
const isScreening = ({ eventTypes }) =>
  (eventTypes || []).some(({ slug }) => slug === "screening");

function getDate({ dateStart, url }) {
  // London time with no offset, which `parseISO` reads as local - and the
  // pipeline always runs with TZ=Europe/London.
  const date = parseISO(dateStart);
  if (isNaN(date)) {
    throw new Error(`Could not parse start date "${dateStart}" for ${url}`);
  }
  // A listing with no time of its own starts at midnight - an exhibition's
  // run, say. A screening has always had one; without it there is no time to
  // give, and a made-up one would be worse than failing.
  if (date.getHours() === 0 && date.getMinutes() === 0) {
    throw new Error(`No start time for the screening at ${url}`);
  }
  return date;
}

async function transform({ listings }, sourcedEvents) {
  const movies = listings.filter(isScreening).map((listing) => {
    const title = listing.title.trim();
    // Paths carry the title as written, accents and all
    const url = new URL(listing.url, attributes.domain).href;
    const date = getDate(listing);
    const description = listing.listingText || "";

    return {
      showingId: generateShowingId(attributes, listing.id),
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
