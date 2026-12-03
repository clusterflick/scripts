const { fetchText } = require("../../common/utils");
const { url } = require("./attributes");
const { parseEventLinks, parseEventPage } = require("./utils");

const MAX_PAGES = 10;

// The calendar lists upcoming events ten to a page, and only an event's own
// page says where it is and when it starts - the institute's films are as
// often at a partner cinema as at Casa Italia.
async function retrieve() {
  const eventLinks = [];
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) {
      throw new Error(
        "Exceeded maximum calendar pages - paging may have changed",
      );
    }
    const links = parseEventLinks(
      await fetchText(page === 1 ? url : `${url}?pag=${page}`),
    );
    if (links.length === 0) break;
    eventLinks.push(...links);
  }
  if (eventLinks.length === 0) {
    throw new Error(
      "No events found on the calendar - the page may have changed",
    );
  }

  const eventPages = {};
  for (const eventUrl of new Set(eventLinks)) {
    const page = await fetchText(eventUrl);
    parseEventPage(page, eventUrl);
    eventPages[eventUrl] = page;
  }
  return { eventPages };
}

module.exports = retrieve;
