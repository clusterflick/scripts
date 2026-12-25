// Each venue page is a Next.js app router page, which ships its React tree as
// `self.__next_f.push([1, "<refId>:<tree JSON>"])` calls - one per script tag.
// The schedule, the address and the booking details all sit in the one row
// holding the page body, so find that row and parse it. React numbers the ref
// ids in hex, hence `[0-9a-f]+`.
function readPageTree($) {
  const chunks = $("script")
    .map((i, el) => $(el).html() || "")
    .get()
    .map((script) => script.match(/^self\.__next_f\.push\((\[.*\])\)$/s))
    .filter(Boolean)
    .map((match) => JSON.parse(match[1])[1])
    .filter((chunk) => typeof chunk === "string");

  const chunk = chunks.find((value) => value.includes('"days":'));
  const refId = chunk?.match(/^[0-9a-f]+:/);
  if (!refId) {
    throw new Error(
      "Could not find the schedule in the page data. Has the page changed?",
    );
  }
  return JSON.parse(chunk.slice(refId[0].length));
}

module.exports = { readPageTree };
