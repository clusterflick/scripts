const cheerio = require("cheerio");
const { parseISO } = require("date-fns");
const {
  getText,
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
  basicNormalize,
  generateShowingId,
  getTitleAccessibility,
} = require("../../common/utils");
const {
  convertDurationStringToMinutes,
  getYear,
  getDirectorDuration,
  sanitizeDatetime,
  getPerformanceInstances,
  isOneOffEventByline,
  getTicketProductNames,
} = require("./utils");
const attributes = require("./attributes");

const convertSummaryToMapping = ($) => {
  const summary = {};
  $(".label-value-list__list li").each(function () {
    const $key = $(this).find(".label-value-list__label");
    const key = getText($key).toLowerCase().replace(":", "").trim();
    const $value = $(this).find(".label-value-list__value");
    summary[key] = getText($($value));
  });
  $(".at-a-glance-row").each(function () {
    const $key = $(this).find("strong");
    const key = getText($key).toLowerCase().replace(":", "").trim();
    // Remove the key element so we can extract the value
    $key.remove();
    summary[key] = getText($(this));
  });
  return summary;
};

const convertFootnotesToMapping = ($) => {
  let footnotes = {};
  $(".further-credits p, .footnote p").each(function () {
    const footnoteContents = getText($(this));
    const year = getYear(footnoteContents);
    if (year) {
      const directorDuration = getDirectorDuration(footnoteContents);
      footnotes = { ...footnotes, ...directorDuration, year };
    }
  });
  return footnotes;
};

const convertMovieBlurbToDirectors = ($) => {
  // If we can't find a director in formatted spots, try and scan the blurb
  const movieBlurb = getText($(".js-show-more-content"));
  return movieBlurb.match(/Directed\s+by\s+(?:.+?\s+)?(\w+\s+\w+)\s+\(/i)?.[1];
};

function getDescription(data) {
  const $ = cheerio.load(data);
  const $aboutTheFilm = $("#about-the-film").parents(".container").next();
  const aboutMovie = getText($aboutTheFilm);
  const aboutListing = getText($("#about").next());
  return aboutMovie || aboutListing;
}

function processListingPage(data) {
  const $ = cheerio.load(data);

  const summary = convertSummaryToMapping($);
  const footnotes = convertFootnotesToMapping($);
  const movieBlurbDirectors = convertMovieBlurbToDirectors($);

  const eventId = `${$("button.saved-event-button").data("saved-event-id")}`;
  const showingId = generateShowingId(attributes, eventId);
  const $title = $(".heading-group__primary");
  let title = getText($title);
  const $titleSpecific = $title.find("> span");
  if ($titleSpecific.length > 0) title = getText($titleSpecific.eq(0));

  const $aboutTheFilm = $("#about-the-film").parents(".container").next();
  const aboutDirectorDuration = getDirectorDuration(
    getText($aboutTheFilm.find("p").last()),
  );
  const releaseYear = summary["release year"]?.match(/^\d{4}$/)
    ? summary["release year"]
    : null;

  return {
    showingId,
    title,
    url: $('link[rel="canonical"]').attr("href"),
    venue: getText($("#venue").parent()),
    overview: createOverview({
      duration:
        convertDurationStringToMinutes(summary.runtime) ||
        footnotes.duration ||
        aboutDirectorDuration.duration,
      year: releaseYear || footnotes.year,
      directors:
        summary.director ||
        footnotes.director ||
        aboutDirectorDuration.director ||
        movieBlurbDirectors,
      classification: getText($("._classification"))
        .replace(/[()]/g, "")
        .trim(),
    }),
    matchingHints: { overview: getDescription(data) },
  };
}

function getListingTags(data) {
  const $ = cheerio.load(data);
  return $(".tag-buttons .tag-button")
    .map((i, el) => getText($(el)))
    .get()
    .filter(
      (tag) =>
        basicNormalize(tag) !== "cinema" &&
        basicNormalize(tag) !== "new releases" &&
        basicNormalize(tag) !== "more..." &&
        basicNormalize(tag) !== "barbican presents" &&
        // Tags applied to the movie, but only apply to specific performances
        basicNormalize(tag) !== "magic mondays" &&
        basicNormalize(tag) !== "pay what you can screening",
    );
}

// Provisions advertised for the event as a whole, usable only where they cannot
// belong to any date but this one: a single performance, a single ticketing
// product, and a byline marking a genuine one-off. Multi-date runs stay on their
// per-performance markers, as the event-level roll-up keeps advertising
// provisions belonging to dates that have already been and gone.
function getOneOffEventAccessibility(listingPage, performanceCount) {
  if (performanceCount !== 1) return {};

  const $ = cheerio.load(listingPage);
  if (!isOneOffEventByline($)) return {};

  const productNames = getTicketProductNames($);
  if (productNames.length !== 1) return {};

  return getTitleAccessibility(productNames[0]);
}

function processPerformancePage(
  data,
  listingPage,
  fallbackUrl,
  fallbackScreen,
  title,
) {
  const $ = cheerio.load(data);
  const listingTags = getListingTags(listingPage);
  const $instances = getPerformanceInstances($);
  const eventAccessibility = getOneOffEventAccessibility(
    listingPage,
    $instances.length,
  );

  const performances = [];
  $instances.each(function () {
    // A link while there are tickets to book, and a plain button, with nowhere
    // to go, once there aren't ("Sold out", "Buy at venue", "Past event")
    const $bookingButton = $(this).find(
      ".instance-listing__button a, .instance-listing__button button",
    );

    const status = {
      soldOut: getText($bookingButton).toLowerCase() === "sold out",
    };

    const tags = getText($(this).find(".instance-accessibility-tags"))
      .split(/\s+/)
      .map((tag) => tag.trim().toLowerCase());
    const performanceAccessibility = {
      audioDescription: tags.includes("ad"),
      relaxed:
        tags.includes("rel") ||
        !!listingTags.find((tag) =>
          basicNormalize(tag).includes("relaxed screening"),
        ),
      hardOfHearing: tags.includes("cap"),
      babyFriendly: !!listingTags.find((tag) =>
        basicNormalize(tag).includes("parent and baby"),
      ),
    };
    const accessibility = createAccessibility(
      title,
      // getTitleAccessibility only sets provisions it matched, so the event-level
      // values can add to the per-performance markers but never take away.
      { ...performanceAccessibility, ...eventAccessibility },
      getDescription(listingPage),
    );
    const format = createFormat(title, {}, getDescription(listingPage));

    const $timeEl = $(this).find(".instance-time__time time");
    const dateTime = sanitizeDatetime($timeEl);
    if (!dateTime) {
      throw new Error(
        `No performance time for "${title}" (${$bookingButton.attr("href")})`,
      );
    }
    const date = parseISO(dateTime);
    const occasions = createOccasions(title, {}, getDescription(listingPage), {
      date,
    });
    const screen = getText($(this).find(".instance-listing__venue"));
    const notesList = listingTags.filter(
      (tag) =>
        !basicNormalize(tag).includes("parent and baby") &&
        !basicNormalize(tag).includes("relaxed screening"),
    );
    performances.push(
      createPerformance({
        date,
        notesList,
        url: $bookingButton.attr("href") || fallbackUrl,
        screen: screen || fallbackScreen,
        status,
        accessibility,
        format,
        occasions,
      }),
    );
  });
  return performances;
}

async function transform({ moviePages }, sourcedEvents) {
  const movies = moviePages.map(
    ({ title: searchTitle, listingPage, performancePage }) => {
      const {
        showingId,
        title: listingPageTitle,
        url,
        venue,
        overview,
        matchingHints,
      } = processListingPage(listingPage);
      const useFallbackTitle = searchTitle.endsWith("..") && listingPageTitle;
      const title = useFallbackTitle ? listingPageTitle : searchTitle;
      const performances = processPerformancePage(
        performancePage,
        listingPage,
        url,
        venue,
        title,
      );
      return {
        showingId,
        title,
        url,
        overview,
        performances,
        matchingHints,
      };
    },
  );

  if (movies.length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  const listOfSourcedEvents = Object.values(sourcedEvents).flatMap(
    (events) => events,
  );
  return Object.values(movies).concat(listOfSourcedEvents);
}

module.exports = transform;
