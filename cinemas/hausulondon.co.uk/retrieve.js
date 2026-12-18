const attributes = require("./attributes");
const sevenRoomsRetrieve = require("../../common/sevenrooms.com/retrieve");

async function retrieve() {
  return sevenRoomsRetrieve(attributes);
}

module.exports = retrieve;
