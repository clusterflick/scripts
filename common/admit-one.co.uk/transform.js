const cheerio = require("cheerio");
const {
  getText,
  createOverview,
  createPerformance,
  createAccessibility,
  createOccasions,
  createFormat,
  getValidFormat,
  generateShowingId,
  basicNormalize,
} = require("../../common/utils");
const { extractPeopleNames } = require("../../common/extract-people");
const { parseDate } = require("./utils");

function getAdditionalDataFor(data) {
  const $ = cheerio.load(data);

  const addiitionalData = {};

  $(".container .grid h1")
    .parent()
    .find("p")
    .each(function () {
      const contents = getText($(this));

      const categories = contents.match(/Genre:\s+(.*)$/i);
      if (categories) addiitionalData.categories = categories[1];

      const directors = contents.match(/Directed by:\s+(.*)$/i);
      if (directors) addiitionalData.directors = directors[1];

      const actors = contents.match(/Starring:\s+(.*)$/i);
      if (actors) addiitionalData.actors = actors[1];
    });

  return addiitionalData;
}

function getOverviewFrom(data) {
  const $ = cheerio.load(data);
  const $details = $(".container .grid h1").parent();
  const $overview = $details.next().find("p");
  $overview.find("*").each(function () {
    $(this).prepend(" ").append(" ");
  });

  const details = getText($details);
  const overview = getText($overview).split("About the festival")[0].trim();
  if (!overview) return null;
  return `${details}\n\n${overview}`
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

function getCast(synopsis) {
  const names = extractPeopleNames(synopsis, { stripAttributions: true });
  if (!names) return;

  // Admit One lists theatre events where "Shakespeare" and "Tony Award..."
  // are meaningful crew hints even though the possessive filter would
  // normally discard them.
  return names.filter(
    (name) =>
      basicNormalize(name) === "shakespeare" ||
      basicNormalize(name).startsWith("tony award") ||
      (!name.includes("'s") && !name.includes("’s")),
  );
}

// Venue-wide facilities rather than properties of an individual screening
const facilityIconTypes = ["wheelchair"];

// Performance icons appear in two markup variants - <i class="a1-event-*"> and
// <img alt="... icon"> - sharing the same vocabulary between them.
function getIconTypes($, $performance) {
  return [
    ...$performance
      .find("i")
      .map((i, icon) => {
        const indicator = ($(icon).attr("class") || "")
          .trim()
          .match(/\ba1-event-(\w+)\b/);
        return indicator ? indicator[1] : undefined;
      })
      .get(),
    ...$performance
      .find("img")
      .map((i, icon) => $(icon).attr("alt")?.replace(" icon", "")?.trim())
      .get(),
  ].filter(Boolean);
}

// Forest groups some of a film's performances under a heading of their own
// ("Parent & Baby", "FOREST SENIORS") instead of giving each one an icon.
function getGroupHeading($performance) {
  return basicNormalize(getText($performance.parent().prev("p")));
}

// Forest lists a film's 2D and 3D showings as separate events, telling them
// apart only by a suffix on the title ("Avengers: Doomsday - 2D", "Avengers:
// Doomsday 3D") - the performances carry no icon for it. The shared title rule
// in common/utils.js deliberately ignores a bare "3D", which is usually part of
// a film's name, so it is read here, where the suffix is this venue's own
// marker. A film whose name ends in "3D" ("Piranha 3D") would be tagged 3D too;
// that is accepted, as such a film is rarely shown here at all.
function getTitleDimension(title) {
  const match = title.match(/\s(?:-\s*)?([23]D)$/i);
  return match ? getValidFormat(match[1]) : {};
}

function getCharacters(synopsis) {
  const names = extractPeopleNames(synopsis);
  if (!names) return;

  // Make sure it's at least first + last name. Won't work for all movies
  // but solves the immediate problem based on the synopsis from this cinema.
  return names.filter((name) => name.includes(" "));
}

async function transform(
  attributes,
  { movieListPage, moviePages },
  sourcedEvents,
) {
  const $ = cheerio.load(movieListPage);
  const $days = $(".whatson_panel");

  const movies = {};
  $days.each(function () {
    const dayId = $(this).attr("id").replace("panel_", "");
    const [, year, month, day] = dayId.match(/^(\d{4})(\d{2})(\d{2})$/);

    const $movieShowings = $(this).find("> div > div");
    $movieShowings.each(function () {
      const $titleInfo = $(this).find("h2");
      // Fix for special characters not encoding correctly in calendar
      const title = getText($titleInfo.find("a"))
        .replace(/’/g, "'")
        .replace(/–/g, "-");
      const urlPath = $titleInfo.find("a").attr("href");
      const movieUrl = `${attributes.domain}/${urlPath}`;
      const id = movieUrl.match(/\/event\/([^/]+)$/i)[1];

      if (!movies[id]) {
        const $duration = $titleInfo.parent().next();
        const durationMatch = getText($duration).match(
          /^Running time:\W+(\d+)\W*mins$/,
        );
        const ageRestriction = $titleInfo.next().attr("alt");
        const $trailerLink = $(this).find(".text-right a.text-black");
        const youtubeCall = ($trailerLink.attr("onclick") ?? "").trim();
        const youtubeMatch = youtubeCall.match(/^showTrailer\('(\w+)'\)$/);

        const overview = createOverview({
          duration: durationMatch[1],
          classification: ageRestriction,
          trailer: youtubeMatch
            ? `https://www.youtube.com/watch?v=${youtubeMatch[1]}`
            : undefined,
          ...getAdditionalDataFor(moviePages[movieUrl]),
        });

        let matchingHintsOverview = getOverviewFrom(moviePages[movieUrl]);
        movies[id] = {
          showingId: generateShowingId(attributes, id),
          title,
          url: movieUrl,
          overview,
          performances: [],
          matchingHints: {
            overview: matchingHintsOverview,
            characters: getCharacters(matchingHintsOverview),
            crew: getCast(matchingHintsOverview),
          },
        };
      }

      const $performances = $titleInfo
        .parent()
        .parent()
        .find("a.perfButton,span.perfButton");

      $performances.each(function () {
        const $performance = $(this);
        const $bookingButton =
          $performance.children().length > 0
            ? $performance.children().last()
            : $performance;

        const [hours, minutes] = getText($bookingButton).split(":");

        const status = {
          soldOut: !$performance.attr("href"),
        };
        const notesList = [];
        const accessibility = {};
        const format = { ...getTitleDimension(title) };
        let screen = undefined;

        const groupHeading = getGroupHeading($performance);
        if (groupHeading === "parent & baby") {
          accessibility.babyFriendly = true;
        } else if (groupHeading === "forest seniors") {
          notesList.push("Forest Seniors");
        }

        getIconTypes($, $performance).forEach((iconType) => {
          const normalizedIconType = basicNormalize(iconType);
          const validFormat = getValidFormat(iconType);
          if (facilityIconTypes.includes(normalizedIconType)) {
            return;
          } else if (
            normalizedIconType === "subtitled" ||
            normalizedIconType === "subtitles"
          ) {
            accessibility.subtitled = true;
          } else if (normalizedIconType === "parent & baby") {
            accessibility.babyFriendly = true;
          } else if (normalizedIconType === "bar") {
            screen = "Bar";
          } else if (Object.keys(validFormat).length > 0) {
            Object.assign(format, validFormat);
          } else {
            notesList.push(iconType);
          }
        });

        const date = parseDate(`${year}-${month}-${day} ${hours}:${minutes}`);
        movies[id].performances = movies[id].performances.concat(
          createPerformance({
            date,
            notesList,
            url: $performance.attr("href") || movies[id].url,
            screen,
            status,
            accessibility: createAccessibility(
              title,
              accessibility,
              movies[id].matchingHints.overview,
            ),
            format: createFormat(
              title,
              format,
              movies[id].matchingHints.overview,
            ),
            occasions: createOccasions(
              title,
              {},
              movies[id].matchingHints.overview,
              { date },
            ),
          }),
        );
      });
    });
  });

  if (Object.keys(movies).length === 0) {
    throw new Error("No movies found - the page structure may have changed");
  }

  const listOfSourcedEvents = Object.values(sourcedEvents).flatMap(
    (events) => events,
  );
  return Object.values(movies).concat(listOfSourcedEvents);
}

module.exports = transform;
