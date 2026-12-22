const { format } = require("date-fns");
const { enGB } = require("date-fns/locale/en-GB");
const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

// art'otel Battersea's Halloween pop up, as retrieved on 17th September 2026.
// It postdates the HAR recordings, and its 29th October screening is sold under
// two ticket types that spell the film differently - the chair separating the
// film from the dinner with a hyphen, the sofa with a double space - which is
// what made the venue's transform fail on a duplicate showing id.
const data = require("./fixtures/artotel-battersea.json");

// art'otel Hoxton's Kids Halloween Movie Screening, as retrieved on 12th
// October 2026. Each screening is a ticket type named only for its date, with
// the film in the ticket's description, and every occurrence carries all of
// them - so the dates were being listed as films, each at every occurrence.
const hoxtonData = require("./fixtures/artotel-hoxton.json");

// The same season as retrieved on 14th October 2026, after the venue relisted
// it: each occurrence now carries only its own date's tickets, named for the
// film. Every film on a date was being listed at the first ticket's time.
const hoxtonFilmNamedData = require("./fixtures/artotel-hoxton-film-named-tickets.json");

// The King's Arms Wandsworth's Sunday movie night, as retrieved on 22nd December
// 2026. It is listed with no ticket types on any date, so there is no ticket to
// take a time from and all 49 dates were being dropped.
const kingsArmsData = require("./fixtures/kings-arms-wandsworth.json");

// As held in cinemas/artotel.com-hoxton/attributes.js
const hoxtonCinema = {
  name: "Art'otel London Hoxton",
  address: "1-3 Rivington Street, London, EC2A 3DT, UK",
  geo: { lat: 51.526156790963746, lon: -0.08333842748307863 },
};

// The season's screenings, which both listings of it describe
const hoxtonScreenings = {
  "The Nightmare Before Christmas": [
    "2026-10-24 16:00",
    "2026-10-27 18:30",
    "2026-10-31 16:00",
    "2026-11-01 18:30",
  ],
  Maleficent: ["2026-10-24 18:30", "2026-11-01 11:00"],
  "The Book of Life": [
    "2026-10-25 11:00",
    "2026-10-30 11:00",
    "2026-11-01 13:30",
  ],
  Frankenweenie: ["2026-10-25 13:30", "2026-10-27 11:00", "2026-10-28 18:30"],
  Coco: [
    "2026-10-27 13:30",
    "2026-10-28 11:00",
    "2026-10-31 11:00",
    "2026-11-01 16:00",
  ],
  "Hocus Pocus 2": ["2026-10-27 16:00", "2026-10-31 18:30"],
  "Hocus Pocus": ["2026-10-31 13:30"],
};

const getScreenings = (events) =>
  Object.fromEntries(
    events.map(({ title, performances }) => [
      title,
      performances.map(({ time }) =>
        format(time, "yyyy-MM-dd HH:mm", { locale: enGB }),
      ),
    ]),
  );

// As held in cinemas/artotel.com-battersea-power-station/attributes.js -
// DesignMyNight lists the venue under the restaurant's name
const cinema = {
  name: "JOIA",
  address: "1 Electric Boulevard, Nine Elms, London, SW11 8BJ, UK",
  geo: { lat: 51.480696871163154, lon: -0.14555423787954186 },
};

// As held in cinemas/kingsarmswandsworth.co.uk/attributes.js
const kingsArmsCinema = {
  name: "The King's Arms Wandsworth",
  address: "94-96 Wandsworth High Street, London, SW18 4LB, UK",
  geo: { lat: 51.4572637, lon: -0.1941769 },
};

describe("findEvents", () => {
  it("gives one event to a screening whose ticket types spell the film differently", async () => {
    readJSON.mockImplementation(() => data);

    const events = await findEvents(cinema);

    expect(events.map(({ title }) => title)).toEqual([
      "Edward Scissorhands (29th October) - Dinner in TOZI Pizzeria & Cicchetti Bar",
      "Ghostbusters",
      "The Rocky Horror Picture Show",
    ]);

    const showingIds = events.map(({ showingId }) => showingId);
    expect(new Set(showingIds).size).toBe(showingIds.length);

    // The two ticket types are one screening, not one each
    const [edwardScissorhands] = events;
    expect(edwardScissorhands.performances).toHaveLength(1);
  });

  it("takes a ticket named only for its date as one screening of the film it describes", async () => {
    readJSON.mockImplementation(() => hoxtonData);

    const events = await findEvents(hoxtonCinema);

    expect(getScreenings(events)).toEqual(hoxtonScreenings);

    const showingIds = events.map(({ showingId }) => showingId);
    expect(new Set(showingIds).size).toBe(showingIds.length);
  });

  it("times each film sharing an occurrence from its own ticket", async () => {
    readJSON.mockImplementation(() => hoxtonFilmNamedData);

    const events = await findEvents(hoxtonCinema);

    expect(getScreenings(events)).toEqual(hoxtonScreenings);

    const showingIds = events.map(({ showingId }) => showingId);
    expect(new Set(showingIds).size).toBe(showingIds.length);
  });

  it("times an occurrence with no ticket types from the occurrence itself", async () => {
    readJSON.mockImplementation(() => kingsArmsData);

    const events = await findEvents(kingsArmsCinema);

    expect(events).toHaveLength(1);
    const [{ title }] = events;
    expect(title).toBe("Movie Night @ The King's Arms Wandsworth");

    const times = getScreenings(events)[title];
    expect(times).toHaveLength(49);
    expect(times[0]).toBe("2026-12-27 18:00");
    expect(times.at(-1)).toBe("2027-11-28 18:00");
  });

  it("leaves out an occurrence whose tickets are no longer on sale", async () => {
    // Sold out or past its sell-by time, an occurrence also comes back with no
    // ticket types, but with the tickets it once had still counted
    const closedData = structuredClone(kingsArmsData);
    const [{ designmynight_id: eventId }] = closedData.movieListPages;
    closedData.moviePages[eventId].occurrences[0].total_tickets_ever_available =
      90;
    readJSON.mockImplementation(() => closedData);

    const [{ title, performances }] = await findEvents(kingsArmsCinema);

    expect(performances).toHaveLength(48);
    expect(getScreenings([{ title, performances }])[title][0]).toBe(
      "2027-01-03 18:00",
    );
  });
});
