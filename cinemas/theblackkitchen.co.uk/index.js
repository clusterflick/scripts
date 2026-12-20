const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// Most of what The Black Kitchen sells on Eventbrite is workshops, quizzes and
// roasts; the film is its Thursday movie night. The plain source-only
// transform keeps the rest as well, so this venue opts in to the film-listings
// filter.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
