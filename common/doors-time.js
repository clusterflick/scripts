const { format, setHours, setMinutes, startOfMinute } = require("date-fns");

// A listing platform takes one time per event, and some organisers give it the
// time the doors open, saying when the film starts only in the description.
// Publishing the doors time has a reader arrive half an hour or more before
// anything is on, and the description is the only place the start time is
// given. So where a description states both, and the listed time is the doors
// time, the screening is moved to its start, and the doors time kept as a note,
// as The Nickel's own listings give it.
//
// Only the shapes these descriptions have been seen in are read:
//
// - doors, then what starts: "Doors: 7:30pm, Start: 8:30pm", "Doors open 6pm
//   Event begins at 6.30pm", "Doors Open: 6:30 PM Screening Begins: 7:00 PM",
//   "Doors at 8pm Film From 8:30pm", "doors 7pm / Intro & film 8pm", "Doors
//   6pm Kickoff 8pm"
// - both times, then what starts: "Doors: 7pm: 8pm Start"
// - a running order, one time to a line: "18:30 - Doors open", "6:30PM: Doors
//   open" or "Doors open 6pm", then "19:00 - Film screening", "7:30PM: Intro
//   and screening" or "7.35pm Introduction by ..."
//
// Nothing but words may come between the two times of a pair, so an unrelated
// time further on is never read as the start, and a doors time is only read on
// its own line: in "6:30PM: Doors open / 7:30PM: Intro and screening" the next
// line's 7:30PM is the screening's, not the doors'. A description without both
// times, or whose doors time isn't the listed time, says nothing reliable about
// the listed time, so the listing is left as it is.

const TIME = "(\\d{1,2})(?:[:.](\\d{2}))?[ \\t]*([ap]\\.?m\\.?)?";
// Words only, and on the doors time's own line. A "doors" that follows a time
// ("6:30PM: Doors open") is labelling that time, and is left to the running
// order below.
const DOORS =
  "(?<!\\d(?:[ \\t]*[ap]\\.?m\\.?)?[ \\t]*[:–—-]?[ \\t]*)\\bdoors(?:[ \\t]+(?:open(?:ing)?|at|from))*[ \\t]*:?[ \\t]*";
const WHAT_STARTS = [
  "start(?:s|ing)?(?:\\s+time)?",
  "kick-?off",
  "begins?",
  "(?:intro(?:duction)?\\s*(?:and|&|\\+)\\s*)?(?:film|screening|show|event|stories)(?:\\s+(?:starts?|begins?|from))?",
].join("|");
const STARTS = `(?:${WHAT_STARTS})(?:\\s+(?:at|from))?\\s*:?\\s*`;
const GAP = "[^\\d]{0,150}?";

const DOORS_THEN_START = new RegExp(
  `${DOORS}${TIME}${GAP}${STARTS}${TIME}`,
  "gi",
);
const BOTH_THEN_START = new RegExp(
  `${DOORS}${TIME}[\\s:,;–—-]*${TIME}\\s*start\\b`,
  "gi",
);
const RUNNING_ORDER_DOORS = [
  new RegExp(`^[ \\t]*${TIME}[ \\t]*[-–—:][ \\t]*doors\\b`, "im"),
  new RegExp(`^[ \\t]*${DOORS}${TIME}[ \\t]*$`, "im"),
];
const RUNNING_ORDER_START = new RegExp(
  `^[ \\t]*${TIME}[ \\t]*[-–—:]?[ \\t]*(?:film|screening|main feature|intro(?:duction)?)\\b`,
  "im",
);

// Line breaks are kept, since a running order is read a line at a time.
const toText = (description) =>
  description
    .replace(/<(?:br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|\u00a0/gi, " ")
    .replace(/&amp;/gi, "&");

const meridiemOf = (text) => text?.toLowerCase().replace(/\./g, "");

// Minutes since midnight. A doors time often leaves off the "pm" its start time
// carries ("Doors open 6:30 film starts 7:30pm"), so it takes the other's.
// Where neither gives one the time is read as a 24-hour clock. A 24-hour time
// with a stray "pm" ("20:00pm") is already past noon.
function toMinutes([hours, minutes = "0", meridiem], fallbackMeridiem) {
  let hour = parseInt(hours, 10);
  const minute = parseInt(minutes, 10);
  const half = meridiemOf(meridiem) || meridiemOf(fallbackMeridiem);
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return undefined;
  return hour * 60 + minute;
}

function toPair(doors, start) {
  return {
    doors: toMinutes(doors, start[2]),
    start: toMinutes(start, doors[2]),
    // "Doors 7.30 Film 8.00" gives no half of the day at all
    unanchored: !doors[2] && !start[2],
  };
}

function* findPairs(text) {
  for (const match of text.matchAll(DOORS_THEN_START)) {
    yield toPair(match.slice(1, 4), match.slice(4, 7));
  }
  for (const match of text.matchAll(BOTH_THEN_START)) {
    yield toPair(match.slice(1, 4), match.slice(4, 7));
  }
  const start = text.match(RUNNING_ORDER_START);
  if (start) {
    for (const doorsPattern of RUNNING_ORDER_DOORS) {
      const doors = text.match(doorsPattern);
      if (doors) yield toPair(doors.slice(1, 4), start.slice(1, 4));
    }
  }
}

const atMinutes = (date, minutes) =>
  setMinutes(
    setHours(startOfMinute(date), Math.floor(minutes / 60)),
    minutes % 60,
  );

/**
 * Move a performance listed at its doors time to the start time its
 * description gives, and note when the doors open.
 *
 * @param {Date} date - The time the event is listed at
 * @param {string} description - The event's description, as text or HTML
 * @returns {{ date: Date, notesList: string[] }} The time the screening starts,
 *   and a "Doors 6:30pm" note when the doors time was moved off
 */
function startFromDoorsTime(date, description) {
  const unchanged = { date, notesList: [] };
  if (!date || !description) return unchanged;

  const listed = date.getHours() * 60 + date.getMinutes();
  for (const pair of findPairs(toText(description))) {
    let { doors, start } = pair;
    if (doors === undefined || start === undefined) continue;
    // With no "am" or "pm" on either time ("Doors 7.30 Film 8.00"), a time
    // before noon is read as the evening. Read as the morning it would
    // agree with a listing an organiser put at 06:30 by mistake, and move
    // that to 07:00 under a "Doors 6:30am" note.
    if (pair.unanchored && doors < 720) {
      doors += 720;
      start += 720;
    }
    if (doors !== listed || start <= doors) continue;

    return {
      date: atMinutes(date, start),
      notesList: [`Doors ${format(atMinutes(date, doors), "h:mmaaa")}`],
    };
  }

  return unchanged;
}

module.exports = startFromDoorsTime;
