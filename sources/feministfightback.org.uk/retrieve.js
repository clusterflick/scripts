const {
  retrievePaginatedListView,
} = require("../../common/tribe-events/retrieve");
const { getExpectedClosure } = require("../../common/expected-closures");
const { id, domain, url } = require("./attributes");

// The site runs The Events Calendar, and the film club is one category among
// the collective's meetings, workshops and protests, so the list view is
// walked for that category alone. It lists upcoming events only.
const LIST_PATH = "/events/category/feminist-fightback-film-club/list/";

const buildParams = (page, { tvn1, tvn2 }) =>
  new URLSearchParams({
    pu: LIST_PATH,
    u: page === 1 ? LIST_PATH : `${LIST_PATH}page/${page}/`,
    smu: "true",
    tvn1,
    tvn2,
  });

async function retrieve() {
  try {
    return await retrievePaginatedListView({
      domain,
      initialPageUrl: url,
      buildParams,
    });
  } catch (error) {
    // Stand down only for a declared closure, and not narrowed to the error
    // seen, for the reason Fulham Pier's retrieve gives: whatever shape the
    // outage takes, today's answer is the same, the window is a single day and
    // the swallowed error is logged in full. No pages is what the list view
    // saves when the club has nothing on, so findEvents reads it as that.
    const closure = getExpectedClosure(id);
    if (!closure) throw error;

    console.log(
      `      - ⚠️  Unable to retrieve ${id} - closed until ${closure.until} for ${closure.reason}: ${error.message}`,
    );
    return { movieListPages: [] };
  }
}

module.exports = retrieve;
