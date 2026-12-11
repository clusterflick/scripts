const ticktekRetrieve = require("../../common/ticketek.co.uk/retrieve");
const { withCamoufoxSession } = require("../../common/get-page-with-camoufox");
const { retryThroughCamoufox } = require("../../common/camoufox-escalation");
const { getExpectedClosure } = require("../../common/expected-closures");
const attributes = require("./attributes");

// Ticketek's Akamai edge refused the show page with "Access Denied" on and off
// through December 2026, from every self-hosted runner and after a new IP, while
// on other days it served the page. Its bot scoring includes the browser's
// fingerprint, so a refusal is retried through Camoufox. Only a refusal: any
// other failure would fail the same way in a browser.
const retrieveShow = () =>
  retryThroughCamoufox(
    () => ticktekRetrieve(attributes),
    () => ticktekRetrieve(attributes, { withSession: withCamoufoxSession }),
    { isRefusal: (error) => Boolean(error.botRefusal) },
  );

async function retrieve() {
  try {
    return await retrieveShow();
  } catch (error) {
    // Out of season the show is last season's, and a refusal Camoufox can't
    // get past either leaves no page to read. Stand down only for a declared
    // closure, and not narrowed to the refusal, for the reason Fulham Pier's
    // retrieve gives: whatever shape the failure takes, today's answer is the
    // same, the window is a day or two and the swallowed error is logged in
    // full.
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
