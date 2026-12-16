const startFromDoorsTime = require("../doors-time");

const at = (time) => new Date(`2026-09-04T${time}:00`);
const clock = (date) => date.toTimeString().slice(0, 5);

describe("startFromDoorsTime", () => {
  it.each([
    // freefilmfestivals.org, Blue Velvet at Peckhamplex
    [
      "20:00",
      "No booking needed. Doors: 20:00pm Start: 20:30pm",
      "20:30",
      "Doors 8:00pm",
    ],
    // gel.now, Everybody to Kenmure Street
    [
      "18:30",
      "All are welcome!\n\n18:30 - Doors open\n\n19:00 - Film screening\n\n20:45 - Chat",
      "19:00",
      "Doors 6:30pm",
    ],
    ["19:30", "Doors: 7:30pm, Start: 8:30pm", "20:30", "Doors 7:30pm"],
    ["19:00", "Doors: 7:00pm, Screening: 8:00pm", "20:00", "Doors 7:00pm"],
    ["18:30", "Doors open 6:30 film starts 7:30pm", "19:30", "Doors 6:30pm"],
    ["18:00", "Doors open 6pm. Show starts at 6.30pm", "18:30", "Doors 6:00pm"],
  ])(
    "moves a listing at %s to its start",
    (listed, description, expected, note) => {
      const { date, notesList } = startFromDoorsTime(at(listed), description);
      expect(clock(date)).toBe(expected);
      expect(date.toDateString()).toBe(at(listed).toDateString());
      expect(notesList).toEqual([note]);
    },
  );

  it.each([
    // The organiser already listed the start (freefilmfestivals.org)
    ["20:30", "Doors: 7:30pm, Start: 8:30pm"],
    ["19:30", "Doors open 6:30 film starts 7:30pm"],
    // Listed at neither time, so the description can't say what it is
    ["17:00", "Doors: 7:30pm, Start: 8:30pm"],
    // No doors time to compare against (gel.now)
    ["19:30", "Screening starts at 8:30pm."],
    ["13:00", "Doors open 30 mins before the film start time"],
    ["18:30", "18:30 - Doors open\n\n21:30 - Event ends"],
    ["19:00", "A film about doors. It starts in 1970."],
  ])("leaves a listing at %s alone given %j", (listed, description) => {
    expect(startFromDoorsTime(at(listed), description)).toEqual({
      date: at(listed),
      notesList: [],
    });
  });

  it("leaves a listing alone with no description or date", () => {
    expect(startFromDoorsTime(at("19:00"), undefined)).toEqual({
      date: at("19:00"),
      notesList: [],
    });
    expect(startFromDoorsTime(undefined, "Doors 7pm, start 8pm")).toEqual({
      date: undefined,
      notesList: [],
    });
  });
});
