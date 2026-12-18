const { isValid, parse } = require("date-fns");
const {
  sanitizeRichText,
  createAccessibility,
  createOccasions,
  createFormat,
  createOverview,
  createPerformance,
  generateShowingId,
} = require("../utils");
const { isFilmEvent } = require("../is-film-event");

const getEventUrl = (sevenRoomsVenue, eventId) =>
  `https://www.sevenrooms.com/events/${sevenRoomsVenue}?event_id=${eventId}`;

// Sold out when every ticket type on the date has none left. A venue can hide
// the counts, and then they say nothing either way.
const getStatus = (inventories = []) => {
  const shown = inventories.filter(
    ({ hide_availability }) => !hide_availability,
  );
  if (shown.length === 0 || shown.length !== inventories.length) return {};
  return {
    soldOut: shown.every(({ remaining_quantity }) => remaining_quantity <= 0),
  };
};

async function transform(attributes, { events, eventDates, availabilities }) {
  const { sevenRoomsVenue } = attributes;

  return (
    Object.values(events)
      // Flags the venue sets to keep an event off its public listing
      .filter(({ private_event, hide_event }) => !private_event && !hide_event)
      .map((event) => {
        const title = event.name.trim();
        const overview = sanitizeRichText(event.description || "").trim();
        return { event, title, overview };
      })
      // A SevenRooms venue is a restaurant or bar, and most of what it lists is
      // dinners and tastings - the listing has to say a film is being shown.
      .filter(({ title, overview }) => isFilmEvent(`${title} ${overview}`))
      .map(({ event, title, overview }) => {
        const url = getEventUrl(sevenRoomsVenue, event.id);
        const dates = eventDates[event.id] || [];

        const performances = dates.map((day) => {
          // The start time is the venue's local time
          const date = parse(
            `${day} ${event.event_start_time}`,
            "yyyy-MM-dd HH:mm:ss",
            new Date(),
          );
          if (!isValid(date)) {
            throw new Error(
              `"${title}" has a start we can't read: ${day} ${event.event_start_time}`,
            );
          }
          return createPerformance({
            date,
            url,
            status: getStatus(availabilities[event.id]?.[day]),
            accessibility: createAccessibility(title, {}, overview),
            format: createFormat(title, {}, overview),
            occasions: createOccasions(title, {}, overview, { date }),
          });
        });

        return {
          showingId: generateShowingId(attributes, event.id),
          title,
          url,
          overview: createOverview({}),
          performances,
          matchingHints: { overview },
        };
      })
      .filter(({ performances }) => performances.length > 0)
  );
}

module.exports = transform;
