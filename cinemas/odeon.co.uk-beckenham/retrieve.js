const attributes = require("./attributes");
const odeonRetrieve = require("../../common/odeon.co.uk/retrieve");
const { getExpectedClosure } = require("../../common/expected-closures");

async function retrieve() {
  try {
    return await odeonRetrieve(attributes);
  } catch (error) {
    // The venue closed for good on 29 November 2026 and is due to be removed.
    // Until then its site id no longer answers the API, so the retrieve fails
    // before there is anything for a transform to find empty, and it is the
    // retrieve that stands down - only for the declared closure, logging the
    // error it swallows.
    const closure = getExpectedClosure(attributes.id);
    if (!closure) throw error;

    console.log(
      `      - ⚠️  Unable to retrieve ${attributes.id} - closed until ${closure.until} for ${closure.reason}: ${error.message}`,
    );
    return [];
  }
}

module.exports = retrieve;
