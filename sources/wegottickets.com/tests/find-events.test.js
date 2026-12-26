const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const cinema = {
  name: "Plaza Camden",
  address: "211-216 Camden High Street, London, NW1 7BT, UK",
  geo: { lat: 51.5403, lon: -0.1437 },
};

const getStatus = async (...availability) => {
  const offers = availability.map((value) => ({
    "@type": "Offer",
    availability: `https://schema.org/${value}`,
  }));
  readJSON.mockResolvedValue({
    moviePages: {
      "https://wegottickets.com/f/34262": `
        <script type="application/ld+json">${JSON.stringify({ "@type": "Event", offers })}</script>
        <h1>Dance Craze screening</h1>
        <table class="venue-details">
          <tr><th title="Location">0</th><td><a href="/location/32690">LONDON: Plaza Camden</a></td></tr>
          <tr><th title="Date">P</th><td>Saturday 9th January, 2027</td></tr>
          <tr><th title="Time">N</th><td>Door time: 2:00pm, start time: 3:00pm</td></tr>
        </table>
        <span class="stupid-size"></span>
        <table class="venue-details">
          <tr><th title="Location">0</th><td>211-216 Camden High Street, London, NW1 7BT</td></tr>
        </table>`,
    },
  });
  const [{ performances }] = await findEvents(cinema);
  return performances[0].status;
};

describe("findEvents", () => {
  it("is sold out once no ticket type is in stock", async () => {
    await expect(getStatus("OutOfStock", "OutOfStock")).resolves.toEqual({
      soldOut: true,
    });
  });

  // As the Ska Festival's film club listed Dance Craze on 26th December 2026
  it("is not sold out when only one ticket type has gone", async () => {
    await expect(
      getStatus("InStock", "InStock", "OutOfStock"),
    ).resolves.toEqual({ soldOut: false });
  });

  it("says nothing about an event with no offers", async () => {
    await expect(getStatus()).resolves.toEqual({});
  });
});
