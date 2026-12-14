const cheerio = require("cheerio");
const {
  generateShowingId,
  convertToList,
  getText,
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
  basicNormalize,
} = require("../../common/utils");
const attributes = require("./attributes");
const withoutScreeningsListedByVenue = require("../../sources/bfi.org.uk-bfi-festivals/without-screenings-listed-by-venue");
const { parseDate } = require("./utils");

// The colophon names one film. Where the listing is a double bill or a
// programme of shorts it names only the first, so its duration describes part
// of the show rather than the show - 16 minutes against a 96-minute double
// bill, 31 against 64. The page states the real figure itself further down, so
// prefer that and keep the colophon for the single-film listings that have no
// total. Affects 12 of 87 pages in the current release.
const totalRuntimeMatch = /total\s+runtime[:\s]+(\d+)\s*min/i;

const getOverview = (colophon, body, trailer) => {
  const correctedColophon = colophon
    // Fix missing comma before film country
    .replace(/([^,])\s+Japan\s+/i, "$1, Japan ");
  const details = convertToList(correctedColophon);
  const directorMatch = /^dirs?\.\s+/i;
  const director = details.find((value) =>
    value.toLowerCase().match(directorMatch),
  );
  const durationMatch = /\s+mins?\.?$/i;
  const duration = details.find((value) =>
    value.toLowerCase().match(durationMatch),
  );
  const yearMatch = /\s+\d{4}$/i;
  const countryYear = details.find((value) =>
    value.toLowerCase().match(yearMatch),
  );

  const totalRuntime = body?.match(totalRuntimeMatch)?.[1];

  return createOverview({
    year: countryYear ? countryYear.split(" ").at(-1) : undefined,
    duration: totalRuntime ?? duration?.replace(durationMatch, ""),
    directors: director?.replace(directorMatch, ""),
    trailer,
  });
};

async function transform({ moviePages }, sourcedEvents) {
  const movies = [];

  for (const moviePageUrl in moviePages) {
    const moviePage = moviePages[moviePageUrl];
    const $ = cheerio.load(moviePage);

    const title = Array.from($("a span.title").contents())
      .map((el) => getText($(el)))
      .join(" ")
      .trim()
      .replace(/\s+/g, " ");
    const details = getText($("#colophon"));
    const isExhibitionPage = moviePageUrl.startsWith(
      `${attributes.domain}/exhibitions/`,
    );
    // Film ids stay as they were; an exhibition's keeps its section so a slug
    // shared with a film can't collide with it
    const id = isExhibitionPage
      ? moviePageUrl.replace(`${attributes.domain}/`, "")
      : moviePageUrl.replace(`${attributes.domain}/films/`, "");
    const trailer = $("#films-trailer iframe").attr("src");
    const bookingRow = $("#detail-body .row.select").attr("onclick");
    // An exhibition page lists the exhibition's own events too - a
    // performance in the gallery is not a screening - so only its cinema
    // dates count, and an exhibition with none is not a film listing
    const $performances = $(".performance-list .performance").filter(
      function () {
        if (!isExhibitionPage) return true;
        return /^cinema\b/i.test(getText($(this).find(".venue")));
      },
    );
    if (isExhibitionPage && $performances.length === 0) continue;
    const hasPerformances = $performances.length > 0;
    // Season landing pages (e.g. a festival's introduction) are listed under
    // /films/ too, but carry neither performances nor a booking row
    if (!bookingRow && !hasPerformances) continue;
    if (!bookingRow) {
      throw new Error(`No booking row found for ${moviePageUrl}`);
    }
    const bookingUrl = bookingRow
      .replace('location.href="', "")
      .replace('";', "");
    const seasons = Array.from($(".season-item"))
      .map((el) => getText($(el)))
      .map((value) => value.trim())
      .filter((value) => value.length > 0);
    const overview = Array.from(
      $("#detail-body")
        .children()
        .not(".subhead")
        .not("#films-image")
        .not("#films-trailer")
        .not("#trailer-control")
        .not("#colophon")
        .not("#credit")
        .not(".season-item")
        .not(".row.select"),
    )
      .map((el) => {
        $(el).find("br").replaceWith("\n");
        return getText($(el));
      })
      .filter((value) => value.trim().length > 0)
      .join("\n")
      .replace(/[\n]+/g, "\n")
      .trim();

    movies.push({
      showingId: generateShowingId(attributes, id),
      title,
      url: moviePageUrl,
      overview: getOverview(details, overview, trailer),
      performances: Array.from($performances)
        .map((el) => {
          const screen = getText($(el).find(".venue"));
          const date = getText($(el).find(".date"));
          const time = getText($(el).find(".time"));
          const url = bookingUrl.match(/^https?:\/\//i)
            ? bookingUrl
            : `${attributes.domain}${bookingUrl}`;
          return { screen, dateTime: `${date} ${time}`, url };
        })
        .reduce((uniquePerformances, p) => {
          const existingPerformance = uniquePerformances.find(
            ({ screen, dateTime, url }) =>
              screen === p.screen && dateTime === p.dateTime && url === p.url,
          );
          if (!existingPerformance) uniquePerformances.push(p);
          return uniquePerformances;
        }, [])
        .map(({ screen, dateTime, url }) => {
          const performanceDate = parseDate(dateTime);
          return createPerformance({
            date: performanceDate,
            notesList: seasons.map((season) => `Part of ${season}`),
            url,
            screen,
            accessibility: createAccessibility(
              title,
              {
                subtitled: basicNormalize(details).includes(
                  "with english subtitles",
                ),
              },
              overview,
            ),
            format: createFormat(title, {}, overview),
            occasions: createOccasions(title, {}, overview, {
              date: performanceDate,
            }),
          });
        }),
      matchingHints: { overview },
    });
  }

  if (movies.length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  // The venue lists its own London Film Festival screenings, which the
  // festival source finds here as well
  const listOfSourcedEvents = Object.values(
    withoutScreeningsListedByVenue(movies, sourcedEvents),
  ).flatMap((events) => events);
  return movies.concat(listOfSourcedEvents);
}

module.exports = transform;
