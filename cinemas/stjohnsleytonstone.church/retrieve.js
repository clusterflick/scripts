const { fetchText } = require("../../common/utils");
const { domain, url } = require("./attributes");
const { parseShowings, parseCalendar } = require("./utils");

const calendarUrl = `${domain}/Calendar/Calendar.ics`;

// The Community Cinema page names each film and its date but gives no time,
// which is only on the church calendar - so both are kept, and the transform
// joins them by date.
async function retrieve() {
  const movieListPage = await fetchText(url);
  const calendar = await fetchText(calendarUrl);
  // Parsed here too, so a page that has changed shape fails at retrieve rather
  // than saving something the transform can't read.
  parseShowings(movieListPage);
  parseCalendar(calendar);
  return { movieListPage, calendar };
}

module.exports = retrieve;
