const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// Most of what the bar puts on is DJs and parties; the film is a film club's
// occasional night. The plain source-only transform keeps the parties as well
// as the films, so this venue opts in to the film-listings filter.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
