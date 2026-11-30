const attributes = require("./attributes");
const odeonTransform = require("../../common/odeon.co.uk/transform");
const { getExpectedClosure } = require("../../common/expected-closures");

async function transform(data, sourcedEvents) {
  // The retrieve stands down to no showtime days while the venue is closed,
  // which the shared transform would read as a broken scrape. Stand down here
  // too, only for the declared closure, and say which one.
  if (data.length === 0) {
    const closure = getExpectedClosure(attributes.id);
    if (closure) {
      console.log(
        `      - ⚠️  No listings for ${attributes.id} - closed until ${closure.until} for ${closure.reason}`,
      );
      return [];
    }
  }
  return odeonTransform(attributes, data, sourcedEvents);
}

module.exports = transform;
