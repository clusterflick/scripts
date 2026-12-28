const cheerio = require("cheerio");
const { format, parse, isValid } = require("date-fns");
const { getText } = require("../../common/utils");

// Rows read "05.Dec.2026 | Home Alone (Christmas Special)", the month
// abbreviated as the church writes it ("Sept", "July").
const MONTHS = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function parseRowDate(text) {
  const match = text.match(/^(\d{1,2})\.([a-z]+)\.(\d{4})$/i);
  const month = match ? MONTHS[match[2].toLowerCase()] : undefined;
  if (month === undefined) {
    throw new Error(`Community Cinema row has no readable date: "${text}"`);
  }
  return new Date(Number(match[3]), month, Number(match[1]));
}

// Every screening, past ones included, newest first. In December 2026 the church
// took the table off the page, leaving an introduction that sends readers to the
// calendar. That page lists nothing, but only while it is recognisably the
// Community Cinema page - anything else without a table is not what we asked for.
function parseShowings(html) {
  const $ = cheerio.load(html);
  // The page can also carry the site template's wrapper table, a single empty
  // cell, which is layout rather than a row of the programme
  const rows = $(".ArticleBody table:not(#tbStyleWrapperTable) tr");
  if (rows.length === 0) {
    const headings = $(".ArticleBody h1").map((_, h1) => getText($(h1)));
    if (headings.get().includes("Community Cinema")) return [];
    throw new Error("No Community Cinema table found");
  }
  return rows
    .map((_, row) => {
      const cells = $(row).find("td");
      if (cells.length !== 2) {
        throw new Error(
          `Unexpected Community Cinema row: "${getText($(row))}"`,
        );
      }
      return {
        date: parseRowDate(getText(cells.eq(0))),
        title: getText(cells.eq(1)).replace(/\s+/g, " "),
      };
    })
    .get();
}

// The calendar's iCal export: the next few weeks of everything on at the
// church. Only what the join needs is read - a lone start time, title and link.
function parseCalendar(ics) {
  if (!ics.startsWith("BEGIN:VCALENDAR")) {
    throw new Error("Church calendar is not an iCal feed");
  }
  // Long lines are folded onto continuation lines starting with a space
  const lines = ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let event = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") event = {};
    else if (line === "END:VEVENT") {
      events.push(event);
      event = null;
    } else if (event) {
      const [key, ...rest] = line.split(":");
      event[key] = rest.join(":");
    }
  }

  return events.map(({ DTSTART, SUMMARY, URL }) => {
    // Times are given in UTC; anything else would need its zone read
    const start = parse(DTSTART, "yyyyMMdd'T'HHmmssX", new Date());
    if (!/Z$/.test(DTSTART || "") || !isValid(start)) {
      throw new Error(`Unreadable start "${DTSTART}" for "${SUMMARY}"`);
    }
    return { start, title: SUMMARY, url: URL };
  });
}

// The calendar entry for a screening never names the film - it is always
// "St Johns Leytonstone Cinema" - so it can only be found by its day.
const isCinemaEntry = ({ title }) => /\bcinema\b/i.test(title || "");

// The page and the calendar read together. A page naming no films is only
// believed while the calendar has no screening either: one on the calendar means
// the film is named somewhere we don't read, which has to be looked at.
function parseProgramme({ movieListPage, calendar }) {
  const showings = parseShowings(movieListPage);
  const entries = parseCalendar(calendar);
  const cinemaEntries = entries.filter(isCinemaEntry);
  if (showings.length === 0 && cinemaEntries.length > 0) {
    const [{ start, title, url }] = cinemaEntries;
    throw new Error(
      `Community Cinema page lists no films, but the church calendar has "${title}" on ${format(start, "d MMM yyyy")} (${url})`,
    );
  }
  return { showings, entries, cinemaEntries };
}

module.exports = { parseShowings, parseCalendar, parseProgramme };
