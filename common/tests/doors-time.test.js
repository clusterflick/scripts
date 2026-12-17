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
    // cinemas/actonecinema.co.uk, Fun in the Lounge
    [
      "19:00",
      "Doors open at 19:00, Show starts at 19:30",
      "19:30",
      "Doors 7:00pm",
    ],
    // cinemas/fulhampier.com
    ["19:00", "Doors: 7pm Start Time: 7.30pm", "19:30", "Doors 7:00pm"],
    // cinemas/not-nowhere.org
    [
      "18:00",
      "Info Doors open 6pm Event begins at 6.30pm",
      "18:30",
      "Doors 6:00pm",
    ],
    // sources/clyx.com
    [
      "18:30",
      "Doors Open: 6:30 PM Screening Begins: 7:00 PM",
      "19:00",
      "Doors 6:30pm",
    ],
    // sources/eventbrite.co.uk
    ["18:00", "Doors from 6:00pm Screening 7:15pm", "19:15", "Doors 6:00pm"],
    [
      "17:30",
      "<p>Doors: 5:30 pm ( grab a pre-film drink at the bar and meet the director &amp; the talent )</p><h3>Film Screening: 6:30 pm</h3>",
      "18:30",
      "Doors 5:30pm",
    ],
    [
      "17:30",
      "<ul><li>Doors: 5:30 pm ( grab a pre-film drink at the bar and meet the director &amp; the talent )</li></ul><h3>Film Screening:<strong><strong> 6:30 pm sharp</strong></strong></h3>",
      "18:30",
      "Doors 5:30pm",
    ],
    [
      "18:00",
      "<p>Doors from <strong><strong>6:00pm</strong></strong><br>Screening<strong><strong> </strong></strong><strong><strong>7:15pm</strong></strong><br>Q&amp;A to follow</p>",
      "19:15",
      "Doors 6:00pm",
    ],
    // sources/outsavvy.com
    ["20:00", "Doors at 8pm Film From 8:30pm", "20:30", "Doors 8:00pm"],
    ["18:00", "Doors: 6:00 PMFilm begins: 7:00PM", "19:00", "Doors 6:00pm"],
    ["19:30", "Doors 7.30 Film 8.00 Duration 90 mins", "20:00", "Doors 7:30pm"],
    // sources/tickettailor.com
    [
      "17:30",
      "EVENT ORDER:\n5:30 PM - Doors open\n6:15 PM - Pre-screening lecture/presentation\n6:30 PM - Film begins\n8:30 PM - Party",
      "18:30",
      "Doors 5:30pm",
    ],
    // The weflock schedule shape, had it been listed at its doors time
    [
      "18:30",
      '<p dir="ltr">6:30PM: Doors open</p>\n<p dir="ltr">7:30PM: Intro and screening</p>',
      "19:30",
      "Doors 6:30pm",
    ],
    // sources/ticketsource.co.uk
    [
      "18:00",
      "Doors open 6pm. Screening starts 6.10pm",
      "18:10",
      "Doors 6:00pm",
    ],
    // sources/rebelreelcineclub.com
    [
      "19:00",
      "Wednesday 29th October,\nMain Hall, doors 7pm\nIntro & film 8pm\nPlus DJ'S!",
      "20:00",
      "Doors 7:00pm",
    ],
    [
      "18:00",
      "Doors open 6pm\n6pm to 7.30pm - DJ playing a set inspired by the film\n7.35pm Introduction by Rebel Reel Chris McGill\n7.45pm Main Feature Buffalo 66",
      "19:35",
      "Doors 6:00pm",
    ],
    // cinemas/picturehouses.com-* World Cup screenings
    [
      "21:00",
      "World Cup 2026 – Norway VS England Date: Saturday 11th July\nDoors: 9pm: 10pm Start",
      "22:00",
      "Doors 9:00pm",
    ],
    // cinemas/picturehouses.com-the-ritzy
    ["19:30", "Doors 7:30pm, stories from 8pm.", "20:00", "Doors 7:30pm"],
    // cinemas/coldharbourblue.com
    ["18:00", "<p>Doors 6pm &nbsp; Kickoff 8pm</p>", "20:00", "Doors 6:00pm"],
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
    // Doors only (thehorsehospital.com, rebelreelcineclub.com, stowfilmlounge.com)
    ["19:00", "Doors 7pmTickets: £10-14 Sliding Scale"],
    ["19:00", "Doors 7pm Music from Martin Green on decks from 7pm"],
    ["19:00", "Doors: Open 19:00, Close 22:00"],
    // A schedule already listed at its screening (tickettailor.com, weflock):
    // the doors time belongs to the line before, never the next line's time
    [
      "19:30",
      '<p dir="ltr"><u>Schedule</u></p>\n<p dir="ltr">6:30PM: Doors open</p>\n<p dir="ltr">7:30PM: Intro and screening</p>\n<p dir="ltr">9:30PM: Q&amp;A</p>',
    ],
    // The same schedule with its line breaks lost
    [
      "19:30",
      "Schedule 6:30PM: Doors open 7:30PM: Intro and screening 9:30PM: Q&A",
    ],
    // With no "am" or "pm", a morning listing is an organiser's slip, not a
    // doors time (outsavvy.com, CAMP x CAMP CLASSICS presents Vegas in Space)
    ["06:30", "Doors 6:30 (basement) Film 7"],
    // An unrelated time further on is never read as the start
    [
      "19:00",
      "Doors 7pm. Tickets £5 on the door, film night starts at 9 on Fridays",
    ],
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
