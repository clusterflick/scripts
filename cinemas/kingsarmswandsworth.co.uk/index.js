const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// A pub whose film is its Sunday movie night. The plain source-only transform
// would keep anything else it lists, so this venue opts in to the
// film-listings filter.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
