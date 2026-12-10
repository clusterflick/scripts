const cheerio = require("cheerio");
const {
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
  basicNormalize,
  getText,
  generateShowingId,
} = require("../../common/utils");
const attributes = require("./attributes");

function formatTable($, $el) {
  return $el
    .find("tr")
    .map((_, row) => {
      const cells = $(row).find("td");
      if (cells.length < 2) return null;
      const key = getText(cells.eq(0)).replace(/:$/, "");
      const value = getText(cells.eq(1));
      return key && value ? `${key}: ${value}` : null;
    })
    .get()
    .filter(Boolean)
    .join("\n");
}

const detailFields = {
  "year of release:": "year",
  "director:": "directors",
  "cast:": "actors",
  "age rating:": "classification",
  "language:": "language",
};

function getOverviewData(pageData) {
  const $ = cheerio.load(pageData);
  const data = {};

  // First, try to get data from .event-details .event-detail-section
  $(".event-details .event-detail-section").each(function () {
    const key = basicNormalize(getText($(this).find("div").eq(0)));
    const value = getText($(this).find("div").eq(1));
    switch (key) {
      case "year of release:": {
        data.year = value;
        break;
      }
      case "director:": {
        data.directors = value;
        break;
      }
      case "cast:": {
        data.actors = value;
        break;
      }
    }
  });

  // Newer pages list the details in .te, either as a figure table or as
  // paragraphs with part of the line in bold. Which part varies between pages:
  // "Language: <strong>German with subtitles</strong>" bolds the value, while
  // "<strong>Year of Release:</strong> 2026" bolds the label - reading the bold
  // text as the value once published "Year of Release:" as a film's year. So
  // the value is whatever follows the label's colon, wherever the bold sits.
  const assignDetail = (label, value) => {
    const field = detailFields[basicNormalize(label)];
    if (field && value) data[field] = value;
  };
  $(".te p").each(function () {
    if (!$(this).find("strong").length) return;
    const text = getText($(this));
    const colon = text.indexOf(":");
    if (colon === -1) return;
    assignDetail(text.slice(0, colon + 1), text.slice(colon + 1).trim());
  });
  $(".te figure table tr").each(function () {
    const cells = $(this).find("td");
    if (cells.length < 2) return;
    assignDetail(getText(cells.eq(0)), getText(cells.eq(1)));
  });

  return data;
}

/**
 * Formats the .te content for use as overview text in matchingHints.
 * Ensures good spacing between paragraphs and formats tables nicely.
 */
function formatOverviewText(pageData) {
  const $ = cheerio.load(pageData);
  const $te = $(".te");
  if (!$te.length) return "";
  return $te
    .children()
    .map((_, el) => {
      const $el = $(el);
      const $table = $el.find("table");
      return $table.length ? formatTable($, $table) : getText($el);
    })
    .get()
    .filter(Boolean)
    .join("\n\n");
}

async function transform({ movieListPage, moviePages }, sourcedEvents) {
  const movies = movieListPage.map((movieData) => {
    const { title, url: urlRaw } = movieData;
    const { year, directors, actors, classification, language } =
      getOverviewData(moviePages[urlRaw]);
    const url = encodeURI(urlRaw);
    const showingId = generateShowingId(attributes, movieData.id);
    const synopsis = formatOverviewText(moviePages[urlRaw]);

    const overview = createOverview({
      duration: movieData.duration.split("minutes")[0].trim(),
      year,
      directors,
      actors,
      classification: movieData.age_rating_class || classification,
    });

    const performances = Object.keys(movieData.performances).flatMap(
      (dayKey) => {
        const dayPerformances = movieData.performances[dayKey];
        // A season announced before its dates go on sale is listed with a
        // single stub performance under day key "0" - no timestamp and no
        // booking link. There is nothing to publish, and the movie is dropped
        // later for having no performances, so skip the stub rather than fail
        // the run on its missing date. A timestamp that is present but
        // unparseable still throws in `createPerformance`.
        return dayPerformances
          .filter(({ timestamp }) => !!timestamp)
          .map(({ timestamp, tag_ids: tags }) => {
            const accessibility = createAccessibility(
              title,
              {
                audioDescription: tags.includes("80879"),
                // 80996 is "Parent & Baby", 81005 is "Kids' Club" - named by
                // the filters on the What's On page
                babyFriendly: tags.includes("80996") || tags.includes("81005"),
                hardOfHearing: tags.includes("80832"),
                relaxed: tags.includes("80881"),
                // The language line has been published misspelt as "German
                // with subtiles", so the "t" is optional.
                subtitled:
                  tags.includes("80883") ||
                  /\bwith (?:english )?subtit?les\b/.test(
                    basicNormalize(language),
                  ),
              },
              synopsis,
            );
            const format = createFormat(title, {}, synopsis);
            const date = new Date(parseInt(timestamp, 10) * 1000);
            const occasions = createOccasions(
              title,
              { qAndA: tags.includes("80811") },
              synopsis,
              { date },
            );

            const notesList = [];
            if (tags.includes("224")) {
              notesList.push("Double bill");
            }
            if (tags.includes("80787")) {
              notesList.push("Silver Screen");
            }
            if (tags.includes("259")) {
              notesList.push("British Sign Language");
            }
            return createPerformance({
              date,
              notesList,
              url,
              accessibility,
              format,
              occasions,
            });
          });
      },
    );

    // There have been instances where the same performance is entered multiple
    // times in the data coming back from Riverside Studios. This is a
    // workaround to deduplicate these (and so pass schema validation).
    const uniquePerformances = performances.filter(
      (performance, index, self) => {
        const serialized = JSON.stringify(performance);
        return (
          index === self.findIndex((p) => JSON.stringify(p) === serialized)
        );
      },
    );

    return {
      showingId,
      title,
      url,
      overview,
      performances: uniquePerformances,
      matchingHints: { overview: synopsis },
    };
  });

  if (movies.length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  const listOfSourcedEvents = Object.values(sourcedEvents).flatMap(
    (events) => events,
  );
  return movies.concat(listOfSourcedEvents);
}

module.exports = transform;
