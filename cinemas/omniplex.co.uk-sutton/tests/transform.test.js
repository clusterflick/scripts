const transform = require("../transform");

// Trimmed from the showtimes page for 19 December 2026. A sold-out showing
// still links to booking, with a badge where the price would be.
const showTime = (time, id, className, price) =>
  `<a href="https://www.omniplexcinemas.co.uk/booking/seats/sutton/${id}" class="${className}">
    <div class="showTimeBox">
      <div class="topSection"><h4 class="bigText">${time}</h4>${price}</div>
      <div class="midSection"></div>
      <div class="bottomSection"><p class="smallText">Screen 3</p></div>
    </div>
  </a>`;

const datePage = `<div class="card">
  <div class="info">
    <img id="favourite123" />
    <p class="font-medium"><a href="/film/avengers-doomsday">Avengers: Doomsday</a></p>
  </div>
  <div class="times">
    ${showTime("10:30", "49182", "", '<h4 class="bigText">&pound;13.95</h4>')}
    ${showTime("11:00", "48706", "isSoldOut", '<img aria-label="Sold Out" />')}
  </div>
</div>`;

describe("omniplex sutton transform", () => {
  it("marks a sold out showing", async () => {
    const [movie] = await transform(
      {
        datePages: { "2026-12-19": datePage },
        moviePages: {
          "https://www.omniplexcinemas.co.uk/film/avengers-doomsday":
            "<p class='text'><b>Director:</b> Anthony Russo, Joe Russo</p>",
        },
      },
      {},
    );

    expect(
      movie.performances.map(({ bookingUrl, status }) => [
        bookingUrl.split("/").pop(),
        status,
      ]),
    ).toEqual([
      ["49182", { soldOut: false }],
      ["48706", { soldOut: true }],
    ]);
  });
});
