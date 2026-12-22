const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// A padel club whose films are its Winter Movie Nights. The plain source-only
// transform would keep any other event it lists too, so this venue opts in to
// the film-listings filter.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
