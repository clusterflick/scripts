const cheerio = require("cheerio");
const { getText } = require("../../common/utils");

const EVENT_LINK = /\/en\/gli_eventi\/calendario\/[^/?#]+\/$/;

// The upcoming events on one page of the calendar
function parseEventLinks(html) {
  const $ = cheerio.load(html);
  const links = new Set();
  $("a[href]").each((_, link) => {
    const href = $(link).attr("href");
    if (EVENT_LINK.test(href)) links.add(href);
  });
  return [...links];
}

// An event page's heading, its "Event date" and "Place" lines, and its text
function parseEventPage(html, url) {
  const $ = cheerio.load(html);
  const title = getText($("h1.entry-title"));
  if (!title) throw new Error(`No title on ${url}`);

  const meta = {};
  $(".entry-meta li small").each((_, item) => {
    const label = getText($(item).find("b")).replace(/:$/, "");
    const value = $(item).clone();
    value.find("b").remove();
    meta[label] = getText(value).replace(/\s+/g, " ");
  });
  const date = (meta["Event date"] || "").trim();
  if (!date) throw new Error(`No event date on ${url}`);

  return {
    title,
    date,
    place: (meta["Place"] || "").trim(),
    description: getText($(".entry-content")).replace(/\s+/g, " "),
  };
}

module.exports = { parseEventLinks, parseEventPage };
