const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// The church's films are its annual silent movie night with live organ; the
// rest of what it sells on Eventbrite is concerts, talks and heritage days.
// The plain source-only transform keeps those as well, so this venue opts in
// to the film-listings filter.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
