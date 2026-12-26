const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const cinema = {
  name: "The Horse Hospital",
  address: "Colonnade, London, WC1N 1JD, UK",
  geo: { lat: 51.5229, lon: -0.1241 },
};

const tier = (available, sold) => ({
  quantity_available: available,
  quantity_sold: sold,
});

const getStatus = async (tiers) => {
  readJSON.mockResolvedValue({
    events: [
      {
        id: 1,
        name: "London Orbital",
        description: "A film screening",
        start_time: "2027-01-20T19:00:00Z",
        ticket_tiers: tiers,
        venues: [{ id: 2 }],
      },
    ],
    venues: [
      {
        id: 2,
        name: cinema.name,
        address: "Colonnade",
        city: "London",
        postcode: "WC1N 1JD",
      },
    ],
  });
  const [{ performances }] = await findEvents(cinema);
  return performances[0].status;
};

describe("findEvents", () => {
  it("is sold out once every tier has gone", async () => {
    await expect(getStatus([tier(20, 20), tier(60, 60)])).resolves.toEqual({
      soldOut: true,
    });
  });

  it("is not sold out while one tier has tickets left", async () => {
    await expect(getStatus([tier(20, 20), tier(60, 3)])).resolves.toEqual({
      soldOut: false,
    });
  });

  it("says nothing about an event with no tiers", async () => {
    await expect(getStatus([])).resolves.toEqual({});
  });
});
