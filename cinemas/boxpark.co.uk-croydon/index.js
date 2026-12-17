const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// Most of what Boxpark Croydon sells on Eventbrite is live sport, DJ nights
// and parties; the film is its Family Film Club. The plain source-only
// transform keeps the parties as well as the films, so this venue opts in to
// the film-listings filter.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
