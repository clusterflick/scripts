const cheerio = require("cheerio");
const { fetchText } = require("../../common/utils");
const { getExpectedClosure } = require("../../common/expected-closures");
const attributes = require("./attributes");
const { readPageTree } = require("./utils");

// A pop-up that rents a different building each season, so which venues it is
// at this year is read from its own home page rather than held here - each
// location has a page of its own under /venue/.
async function retrieveVenuePages() {
  const homePage = await fetchText(attributes.url);
  const $ = cheerio.load(homePage);

  const venuePaths = [
    ...new Set(
      $('a[href^="/venue/"]')
        .map((i, el) => $(el).attr("href"))
        .get(),
    ),
  ];
  if (venuePaths.length === 0) {
    throw new Error(
      "No venue pages linked from the home page. Has the page changed?",
    );
  }

  const venuePages = {};
  for (const venuePath of venuePaths) {
    const venuePage = await fetchText(`${attributes.domain}${venuePath}`);
    // Parsed here too, so a page with no schedule fails while the closure below
    // can still answer for it.
    readPageTree(cheerio.load(venuePage));
    venuePages[venuePath] = venuePage;
  }

  return venuePages;
}

async function retrieve() {
  try {
    return { venuePages: await retrieveVenuePages() };
  } catch (error) {
    // Between seasons the venue pages stay up as sign-up forms with no schedule
    // in them. Stand down only for a declared closure: at any other time a
    // missing schedule means the page has changed. A season that can be read
    // before the closure ends is saved as usual.
    const closure = getExpectedClosure(attributes.id);
    if (!closure) throw error;

    console.log(
      `      - ⚠️  Unable to retrieve ${attributes.id} - closed until ${closure.until} for ${closure.reason}: ${error.message}`,
    );
    return { venuePages: {} };
  }
}

module.exports = retrieve;
