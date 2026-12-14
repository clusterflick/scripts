const cheerio = require("cheerio");
const { parseISO } = require("date-fns");
const {
  getText,
  generateShowingId,
  createPerformance,
  createOverview,
  createAccessibility,
  createOccasions,
  createFormat,
  removeAlreadyListedPerformances,
} = require("../../common/utils");
const attributes = require("./attributes");

// Each event page lists its performances under "Dates and Times", one entry
// per performance, with its own booking link and a schema.org Event carrying
// its start time. The Event's JSON isn't valid - its description holds raw
// line breaks and tabs - so `startDate` is read from it on its own. Its offset
// is London's on the day ("+00:00" in November, "+01:00" in June).
const START_DATE = /"startDate"\s*:\s*"([^"]+)"/;

// The booking link is only in the Vue binding the page hydrates
// (`:href="buttonDisabled ? false : 'https://...'"`), so it is read out of
// that expression.
const BOOKING_URL = /'(https?:\/\/[^']+)'/;

// Age guidance is free text ("Film Certificate 15", "This film is rated
// Certificate 15").
const CLASSIFICATION = /Certificate\s+(U|PG|12A|12|15|18)\b/i;

const getEventSlug = (url) => {
  const match = new URL(url).pathname.match(/^\/events\/([^/]+)/);
  if (!match) throw new Error(`Not a Woolwich Works event URL: ${url}`);
  return match[1];
};

const getMetaValue = ($, key) =>
  getText(
    $(".c-meta--event-primary .c-meta__item")
      .filter((_, item) => getText($(item).find(".c-meta__key")) === key)
      .first()
      .find(".c-meta__value"),
  );

// The venue can mark a performance sold out or cancelled by hand, in either of
// two places its own script reads: the availability response's
// `availabilityOverride`, or the performance's `:manual-override` on the page
// (a JS string, "'syncValue'"). "syncValue" in both means no override.
const getOverrides = ($instance, { availabilityOverride }) => {
  const manualOverride = $instance
    .find("v-instance")
    .attr(":manual-override")
    ?.match(/^'(.*)'$/)?.[1];
  return [availabilityOverride, manualOverride];
};

// The script also means to show "Sold Out" when no seat of any kind is left,
// but it adds up fields the response doesn't have (`totalAvailable` and so on,
// against `available`), so on the site only an override does it. Both are
// read here: the counts as the script intends them, and the overrides.
const isSoldOut = (
  { available, wheelchairAvailable, specialAvailable },
  overrides,
) =>
  overrides.includes("soldOut") ||
  available + wheelchairAvailable + specialAvailable < 1;

// Every performance the page lists, with `null` for one the venue has
// cancelled.
function getPerformances($, url, title, description, availability) {
  return $("#dates-and-times li")
    .toArray()
    .map((instance) => {
      const $instance = $(instance);

      const instanceId = $instance.find("v-instance").attr(":instance-id");
      const instanceAvailability = availability[instanceId];
      if (!instanceAvailability) {
        throw new Error(`No availability for instance ${instanceId} on ${url}`);
      }

      const overrides = getOverrides($instance, instanceAvailability);
      if (overrides.includes("cancelled")) return null;

      const startDate = $instance
        .find('script[type="application/ld+json"]')
        .html()
        ?.match(START_DATE)?.[1];
      if (!startDate) {
        throw new Error(`No start date for a performance on ${url}`);
      }
      const date = parseISO(startDate);

      const bookingUrl = $instance
        .find(".c-instance")
        .attr(":href")
        ?.match(BOOKING_URL)?.[1];
      if (!bookingUrl) {
        throw new Error(`No booking link for ${startDate} on ${url}`);
      }

      return createPerformance({
        date,
        url: bookingUrl,
        notesList: [getText($instance.find(".c-instance__meta"))],
        status: { soldOut: isSoldOut(instanceAvailability, overrides) },
        accessibility: createAccessibility(title, {}, description),
        format: createFormat(title, {}, description),
        occasions: createOccasions(title, {}, description, { date }),
      });
    });
}

async function transform({ moviePages }, sourcedEvents) {
  const movies = Object.entries(moviePages)
    .map(([url, { moviePage, availability }]) => {
      const $ = cheerio.load(moviePage);

      const title = getText($("h1.c-page-header__title"));
      if (!title) throw new Error(`No title found on ${url}`);

      // A paragraph at a time, so one paragraph's last sentence doesn't run
      // into the next one's first.
      const description = $('[slot="content-blocks"] .o-text-block p')
        .toArray()
        .map((paragraph) => getText($(paragraph)))
        .filter(Boolean)
        .join("\n");

      // Every event the search returns is still to come, so its page lists the
      // performances it has on sale. A page without them has changed shape.
      const listed = getPerformances($, url, title, description, availability);
      if (listed.length === 0) {
        throw new Error(`No performances listed on ${url}`);
      }

      // A screening the venue has cancelled outright is left out.
      const performances = listed.filter(Boolean);
      if (performances.length === 0) return null;

      return {
        showingId: generateShowingId(attributes, getEventSlug(url)),
        title,
        url,
        overview: createOverview({
          classification: getMetaValue($, "Age Guidance:").match(
            CLASSIFICATION,
          )?.[1],
        }),
        performances,
        matchingHints: { overview: description },
      };
    })
    .filter(Boolean);

  // Nothing at all is a believable answer here - the venue has gone months
  // without a screening - and the retrieve has already checked the index
  // answers, so an empty listing isn't thrown on.

  // Eventbrite and Luma both list events here. A copy of a screening the
  // venue books through one of them is dropped; anything else they find stays.
  const listOfSourcedEvents = removeAlreadyListedPerformances(
    movies,
    Object.values(sourcedEvents).flatMap((events) => events),
    { venueDomain: attributes.domain },
  ).filter(({ performances }) => performances.length > 0);
  return movies.concat(listOfSourcedEvents);
}

module.exports = transform;
