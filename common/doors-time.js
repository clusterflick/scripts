const { format, setHours, setMinutes, startOfMinute } = require("date-fns");

// A listing platform takes one time per event, and some organisers give it the
// time the doors open, saying when the film starts only in the description.
// Publishing the doors time has a reader arrive half an hour or more before
// anything is on, and the description is the only place the start time is
// given. So where a description states both, and the listed time is the doors
// time, the screening is moved to its start, and the doors time kept as a note,
// as The Nickel's own listings give it.
//
// Only the two shapes these descriptions have been seen in are read:
//
// - a running order, one time to a line: "18:30 - Doors open" then
//   "19:00 - Film screening"
// - a line naming both: "Doors: 7:30pm, Start: 8:30pm", "Doors: 7:00pm,
//   Screening: 8:00pm", "Doors open 6:30 film starts 7:30pm"
//
// A description without both times, or one whose doors time isn't the listed
// time, says nothing reliable about the listed time, so it is left as it is.

const TIME = "(\\d{1,2})(?:[:.](\\d{2}))?\\s*([ap]\\.?m\\.?)?";
const START_WORD =
  "(?:start(?:s|ing)?|screening|(?:film|show)(?:\\s+starts?)?)";

const RUNNING_ORDER_DOORS = new RegExp(
  `^\\s*${TIME}\\s*[-–—]\\s*doors\\b`,
  "im",
);
const RUNNING_ORDER_START = new RegExp(
  `^\\s*${TIME}\\s*[-–—]\\s*(?:film|screening)\\b`,
  "im",
);
const INLINE = new RegExp(
  `\\bdoors(?:\\s+open)?(?:\\s+at)?\\s*:?\\s*${TIME}[\\s,;.]*${START_WORD}(?:\\s+at)?\\s*:?\\s*${TIME}`,
  "i",
);

const getMeridiem = (text) => text?.toLowerCase().replace(/\./g, "");

// Minutes since midnight. A doors time often leaves off the "pm" its start time
// carries ("Doors open 6:30 film starts 7:30pm"), so it takes the other's.
// Where neither gives one the time is read as a 24-hour clock. A 24-hour time
// with a stray "pm" ("20:00pm") is already past noon.
function toMinutes([hours, minutes = "0", meridiem], fallbackMeridiem) {
  let hour = parseInt(hours, 10);
  const minute = parseInt(minutes, 10);
  const half = getMeridiem(meridiem) || getMeridiem(fallbackMeridiem);
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return undefined;
  return hour * 60 + minute;
}

function findDoorsAndStart(text) {
  const doors = text.match(RUNNING_ORDER_DOORS);
  const start = text.match(RUNNING_ORDER_START);
  if (doors && start) {
    return {
      doors: toMinutes(doors.slice(1, 4), start[3]),
      start: toMinutes(start.slice(1, 4), doors[3]),
    };
  }

  const inline = text.match(INLINE);
  if (inline) {
    return {
      doors: toMinutes(inline.slice(1, 4), inline[6]),
      start: toMinutes(inline.slice(4, 7), inline[3]),
    };
  }

  return undefined;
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
 * @param {string} description - The event's description
 * @returns {{ date: Date, notesList: string[] }} The time the screening starts,
 *   and a "Doors 6:30pm" note when the doors time was moved off
 */
function startFromDoorsTime(date, description) {
  const unchanged = { date, notesList: [] };
  if (!date || !description) return unchanged;

  const times = findDoorsAndStart(description);
  if (!times || times.doors === undefined || times.start === undefined) {
    return unchanged;
  }

  const { doors, start } = times;
  const listed = date.getHours() * 60 + date.getMinutes();
  if (listed !== doors || start <= doors) return unchanged;

  return {
    date: atMinutes(date, start),
    notesList: [`Doors ${format(atMinutes(date, doors), "h:mmaaa")}`],
  };
}

module.exports = startFromDoorsTime;
