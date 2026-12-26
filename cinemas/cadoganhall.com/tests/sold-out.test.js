const transform = require("../transform");

// Trimmed from The Vintage Explosion's page, December 2026
const getPage = (bookingLink) => `
  <section class="c-prod__masthead">
    <h1 class="c-prod__heading">The Vintage Explosion</h1>
    <div class="c-event-buttons__row">${bookingLink}</div>
  </section>
  <div id="details">
    <div class="c-share">
      <span class="atc_date_start">2027-02-12 19:30:00</span>
    </div>
  </div>`;

const getStatus = async (bookingLink) => {
  const [movie] = await transform(
    {
      moviePages: {
        "https://cadoganhall.com/whats-on/the-vintage-explosion-2027/":
          getPage(bookingLink),
      },
    },
    {},
  );
  return movie.performances[0].status;
};

describe("Cadogan Hall sold-out performances", () => {
  it("reads a waiting list link as sold out", async () => {
    expect(
      await getStatus(
        `<a data-button="book" href="https://cadoganhall.com/join-the-waiting-list/?eventName=The+Vintage+Explosion">Join Waiting List</a>`,
      ),
    ).toEqual({ soldOut: true });
  });

  it("reads a booking link as available", async () => {
    expect(
      await getStatus(
        `<a data-button="book" href="https://cadoganhall.com/whats-on/the-vintage-explosion-2027/book/1/">Book Now</a>`,
      ),
    ).toEqual({ soldOut: false });
  });
});
