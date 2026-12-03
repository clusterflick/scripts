const { format } = require("date-fns");
const { fetchJson } = require("../../common/utils");
const { domain } = require("./attributes");

// Bow Arts' own id for the Lakeside Centre among its venues
const VENUE_ID = "1152";

// The Events Calendar's REST API, narrowed to the Lakeside Centre and to what
// Bow Arts files as a film screening - most of the centre's programme is
// workshops and markets.
const getPageUrl = (page) =>
  `${domain}/wp-json/tribe/events/v1/events?${new URLSearchParams({
    categories: "film-screening",
    venue: VENUE_ID,
    start_date: format(new Date(), "yyyy-MM-dd"),
    per_page: "50",
    page: `${page}`,
  })}`;

async function retrieve() {
  const events = [];
  let page = 1;
  let totalPages = 1;
  do {
    const response = await fetchJson(getPageUrl(page));
    if (!Array.isArray(response.events)) {
      throw new Error(`No events list in ${getPageUrl(page)}`);
    }
    events.push(...response.events);
    totalPages = response.total_pages;
    page += 1;
  } while (page <= totalPages);

  return { events };
}

module.exports = retrieve;
