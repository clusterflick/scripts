const cheerio = require("cheerio");
const { fetchText, assertSelector } = require("../../common/utils");
const {
  getEventBookingUrl,
  retrieveEventBooking,
} = require("../../common/spektrix");
const { domain } = require("./attributes");

// The venue's Spektrix-hosted ticketing site (tickets.dugdaleartscentre.co.uk)
// sits behind a Cloudflare rule which blocks non-browser clients outright, so
// event details and performance dates come from the Spektrix booking API
// instead — it takes the same numeric EventId used by the ticketing site.
const spektrixClient = "millfieldartscentre";

// The venue's film filter (`/whats-on?filter=film`) has been seen answering
// with its "no scheduled events" empty state while the full listing held four
// events typed as film, so the venue read as having nothing on. The full
// listing is read instead and its events kept by their own type label.
const listingUrl = `${domain}/whats-on`;

const isFilmEvent = ($, event) =>
  $(event).find(".event-type").text().trim().toLowerCase() === "film";

async function retrieve() {
  const movieListPage = await fetchText(listingUrl);
  // The full listing always carries the venue's standing activities and
  // displays, so an event without a type label means the markup has changed.
  assertSelector(movieListPage, ".whats-on-grid .event .event-type");
  const $ = cheerio.load(movieListPage);

  const moviePageUrls = new Set();
  $(".whats-on-grid .event")
    .filter((_, event) => isFilmEvent($, event))
    .find(".event-name a")
    .each(function () {
      const href = $(this).attr("href");
      moviePageUrls.add(href);
    });

  const moviePages = {};
  for (const moviePageUrl of [...moviePageUrls]) {
    const moviePage = await fetchText(moviePageUrl);
    const $movie = cheerio.load(moviePage);

    // Extract Spektrix EventId from the iframe src
    const iframeSrc = $movie("#SpektrixIFrame").attr("src");
    // Skip pages without a Spektrix iframe (e.g. series pages like "Black Film Club")
    if (!iframeSrc) continue;

    const eventIdMatch = iframeSrc.match(/EventId=(\d+)/);
    if (!eventIdMatch) continue;

    const eventId = eventIdMatch[1];
    const booking = await retrieveEventBooking(spektrixClient, eventId);

    if (!booking.instances) {
      throw new Error(
        `Performance dates not included in ${getEventBookingUrl(spektrixClient, eventId)}`,
      );
    }

    moviePages[moviePageUrl] = {
      moviePage,
      booking,
      eventId,
    };
  }

  return {
    movieListPage,
    moviePages,
  };
}

module.exports = retrieve;
