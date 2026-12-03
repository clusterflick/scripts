const ticktekRetrieve = require("../../common/ticketek.co.uk/retrieve");
const { getExpectedClosure } = require("../../common/expected-closures");
const attributes = require("./attributes");

async function retrieve() {
  try {
    return await ticktekRetrieve(attributes);
  } catch (error) {
    // Out of season Ticketek refuses last season's show outright (Akamai's
    // "Access Denied") rather than serving its "doesn't exist" page, so the
    // retrieve times out waiting for a page that will never render. Stand down
    // only for a declared closure, and not narrowed to that page, for the
    // reason Fulham Pier's retrieve gives: whatever shape the refusal takes,
    // today's answer is the same, the window is a single day and the swallowed
    // error is logged in full.
    const closure = getExpectedClosure(attributes.id);
    if (!closure) throw error;

    console.log(
      `      - ⚠️  Unable to retrieve ${attributes.id} - closed until ${closure.until} for ${closure.reason}: ${error.message}`,
    );
    // No events, the same as the "doesn't exist" page the transform already
    // reads as an empty season.
    return { movieListPage: null, moviePages: {} };
  }
}

module.exports = retrieve;
