const { fetchJson } = require("../utils");

// SevenRooms is a restaurant booking platform, and its events page
// (sevenrooms.com/events/<venue>) is a widget that loads the venue's events
// from this endpoint. It answers a plain request, with no key or session.
//
// The widget asks for the months ahead a few at a time; one request covering
// the year returns the same events.
const API = "https://www.sevenrooms.com/api-yoa/events/widget";
const DAYS_AHEAD = 365;

async function retrieve({ sevenRoomsVenue }) {
  if (!sevenRoomsVenue) {
    throw new Error("No SevenRooms venue key in the venue's attributes");
  }

  const url = `${API}?venue=${encodeURIComponent(sevenRoomsVenue)}&from_days=0&to_days=${DAYS_AHEAD}`;
  const { data } = await fetchJson(url);

  // A venue with nothing on comes back with these empty, so only their
  // absence says the response has changed.
  const { events_lookup, event_dates, events_availabilities } = data || {};
  if (!events_lookup || !event_dates || !events_availabilities) {
    throw new Error(
      `SevenRooms returned no events data for ${sevenRoomsVenue} - has the API changed?`,
    );
  }

  return {
    events: events_lookup,
    eventDates: event_dates,
    availabilities: events_availabilities,
  };
}

module.exports = retrieve;
