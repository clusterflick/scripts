const attributes = require("./attributes");
const retrieve = require("../../common/source-only/retrieve");
// Westbourne Grove Film Club sells its nights on Eventbrite as one series,
// whose sessions name no film; expand-series-line-ups reads which film plays
// each night from the series' description. The church sells its Alpha Course
// and English Language Café through the same organiser, so this venue takes
// the film-listings filter. The church's own site lists the club's nights up
// to May 2026 and none since it moved to Saturdays.
const transform = require("../../common/source-only/film-listings-transform");

module.exports = {
  attributes,
  retrieve,
  transform,
};
