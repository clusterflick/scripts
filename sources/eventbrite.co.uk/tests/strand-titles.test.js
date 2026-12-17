const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");
const timeAndSpace = require("../../../cinemas/timeand-space.co/attributes");
const filmClub = require("./fixtures/time-and-space-film-club.json");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const withEvent = (event) =>
  readJSON.mockImplementation(async () => ({
    movieListPages: [{ search_data: { events: { results: [event] } } }],
    moviePages: { [event.url]: filmClub.details },
    organizerEvents: [],
    seriesEvents: {},
    removedEvents: [],
  }));

// The film club at Time & Space titles each night "FILM CLUB #03" and names
// the film only in the summary, as it was listed on 17 December 2026
describe("eventbrite strand titles", () => {
  it("joins the strand's title to the film its summary names", async () => {
    withEvent(filmClub.event);

    const output = await findEvents(timeAndSpace);

    expect(output.map(({ title }) => title)).toEqual([
      "FILM CLUB #03: The Wood (1999)",
    ]);
  });

  it("keeps the title of the organiser's other events", async () => {
    withEvent({
      ...filmClub.event,
      name: "DAMILOLA THE UNTOLD STORY",
      summary: "",
    });

    const output = await findEvents(timeAndSpace);

    expect(output.map(({ title }) => title)).toEqual([
      "DAMILOLA THE UNTOLD STORY",
    ]);
  });

  it("throws on a strand night whose summary names no film", async () => {
    withEvent({ ...filmClub.event, summary: "" });

    await expect(findEvents(timeAndSpace)).rejects.toThrow(
      'is titled "FILM CLUB #03" and names no film in its summary',
    );
  });

  it("leaves another organiser's numbered night alone", async () => {
    withEvent({ ...filmClub.event, primary_organizer_id: "1" });

    const output = await findEvents(timeAndSpace);

    expect(output.map(({ title }) => title)).toEqual(["FILM CLUB #03"]);
  });
});
