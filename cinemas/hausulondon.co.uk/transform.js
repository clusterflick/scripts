const attributes = require("./attributes");
const sevenRoomsTransform = require("../../common/sevenrooms.com/transform");
const sourceOnlyTransform = require("../../common/source-only/transform");

// Hausu sells its own events through SevenRooms, and sources may list some of
// them too
async function transform(data, sourcedEvents) {
  const movies = await sevenRoomsTransform(attributes, data);
  const sourced = await sourceOnlyTransform(data, sourcedEvents);
  return movies.concat(sourced);
}

module.exports = transform;
