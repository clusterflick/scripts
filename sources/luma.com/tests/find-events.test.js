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

const getStatus = async (availability) => {
  readJSON.mockResolvedValue({
    events: {
      "evt-1": {
        event: {
          api_id: "evt-1",
          name: "Movie Meet up - KING",
          url: "gocbiuym",
          start_at: "2027-01-28T14:00:00.000Z",
          end_at: "2027-01-28T17:00:00.000Z",
          location_type: "offline",
          geo_address_info: {
            address: cinema.name,
            full_address: `${cinema.name}, ${cinema.address}`,
          },
          coordinate: { latitude: cinema.geo.lat, longitude: cinema.geo.lon },
        },
        ...availability,
      },
    },
  });
  const [event] = await findEvents(cinema);
  return event.performances[0].status;
};

describe("luma.com find-events", () => {
  it("reads a sold-out event whose ticket info doesn't say so", async () => {
    expect(
      await getStatus({ sold_out: true, ticket_info: { spots_remaining: 0 } }),
    ).toEqual({ soldOut: true });
  });

  it("reads an event with places left as available", async () => {
    expect(
      await getStatus({ sold_out: false, ticket_info: { spots_remaining: 4 } }),
    ).toEqual({ soldOut: false });
  });
});
