const { fetchJson } = require("../../common/utils");
const { domain } = require("./attributes");

const getPageUrl = (page) => `${domain}/api/v1/listings/whats-on?page=${page}`;

// The what's-on page is built from this API: every listing, a page at a time.
// Film is a small part of the programme, so the transform picks the
// screenings out.
async function retrieve() {
  const listings = [];
  let page = 1;
  let totalPages = 1;
  do {
    const response = await fetchJson(getPageUrl(page));
    if (!Array.isArray(response.items)) {
      throw new Error(`No listings in ${getPageUrl(page)}`);
    }
    listings.push(...response.items.map(({ node }) => node));
    totalPages = response.totalPages;
    page += 1;
  } while (page <= totalPages);

  if (listings.length === 0) {
    throw new Error("No listings found - the API may have changed");
  }
  return { listings };
}

module.exports = retrieve;
