const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const cinema = {
  name: "The Haggerston",
  address: "438 Kingsland Road, London, E8 4AA, UK",
  geo: { lat: 51.5402, lon: -0.0767 },
};

const event = (status) => ({
  perm_name: "ab12cd-the-history-of-concrete-9th-jan-london-tickets",
  name: "The History of Concrete",
  status,
  about: { description: "A film screening" },
  dates: {
    event_start_date: "2027-01-09T14:00:00+00:00",
    event_end_date: "2027-01-09T16:00:00+00:00",
  },
  venues: [
    {
      name: cinema.name,
      address: cinema.address,
      location: { lat: cinema.geo.lat, lng: cinema.geo.lon },
    },
  ],
});

describe("findEvents", () => {
  // The three statuses DICE listed events under on 26th December 2026
  it.each([
    ["on-sale", false],
    ["announced", false],
    ["sold-out", true],
  ])("reads an event that is %s", async (status, soldOut) => {
    readJSON.mockResolvedValue({ events: [event(status)] });

    const [{ performances }] = await findEvents(cinema);

    expect(performances[0].status).toEqual({ soldOut });
  });
});
