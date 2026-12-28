const transform = require("../transform");

const attributes = {
  id: "forestcinema.co.uk",
  domain: "https://forestcinema.co.uk",
};

// Based on Forest Cinema's listing for Dune: Part Three, December 2026
const movieListPage = `
  <div class="whatson_panel" id="panel_20270107"><div><div>
    <div>
      <div>
        <h2><a href="event/105951">Dune: Part Three</a></h2>
        <img alt="12A">
      </div>
      <p>Running time: 151 mins</p>
      <div>
        <a class="perfButton" href="https://forestwalthamstow.admit-one.co.uk/performance/29554/">
          <span><i class="a1-event-wheelchair-solid"></i></span>
          <span>15:50</span>
        </a>
      </div>
      <p>Parent &amp; Baby</p>
      <div>
        <a class="perfButton" href="https://forestwalthamstow.admit-one.co.uk/performance/29373/">
          <span><i class="a1-event-wheelchair-solid"></i></span>
          <span>10:20</span>
        </a>
      </div>
      <p>FOREST SENIORS</p>
      <div>
        <a class="perfButton" href="https://forestwalthamstow.admit-one.co.uk/performance/29400/">
          <span><i class="a1-event-wheelchair-solid"></i></span>
          <span>10:15</span>
        </a>
      </div>
    </div>
  </div></div></div>`;

describe("admit-one.co.uk transform", () => {
  it("reads the heading a performance is grouped under", async () => {
    const [movie] = await transform(
      attributes,
      {
        movieListPage,
        moviePages: { "https://forestcinema.co.uk/event/105951": "" },
      },
      {},
    );

    expect(
      movie.performances.map(({ bookingUrl, accessibility, notes }) => [
        bookingUrl.match(/(\d+)\/$/)[1],
        accessibility,
        notes,
      ]),
    ).toEqual([
      ["29554", {}, ""],
      ["29373", { babyFriendly: true }, ""],
      ["29400", {}, "Forest Seniors"],
    ]);
  });

  it("reads the 2D or 3D suffix Forest gives a film's title", async () => {
    // Forest's listings for Avengers: Doomsday, 23 December 2026
    const showing = (id, title, performanceId) => `
      <div>
        <div>
          <h2><a href="event/${id}">${title}</a></h2>
          <img alt="12A">
        </div>
        <p>Running time: 165 mins</p>
        <div>
          <a class="perfButton" href="https://forestwalthamstow.admit-one.co.uk/performance/${performanceId}/">
            <span>18:30</span>
          </a>
        </div>
      </div>`;
    const page = `
      <div class="whatson_panel" id="panel_20261223"><div>
        ${showing(115490, "Avengers: Doomsday - 2D", 30001)}
        ${showing(115491, "Avengers: Doomsday 3D", 30002)}
        ${showing(105951, "Dune: Part Three", 30003)}
      </div></div>`;

    const movies = await transform(
      attributes,
      {
        movieListPage: page,
        moviePages: {
          "https://forestcinema.co.uk/event/115490": "",
          "https://forestcinema.co.uk/event/115491": "",
          "https://forestcinema.co.uk/event/105951": "",
        },
      },
      {},
    );

    expect(
      movies.map(({ title, performances: [{ format }] }) => [title, format]),
    ).toEqual(
      expect.arrayContaining([
        ["Avengers: Doomsday - 2D", { dimension: "2d" }],
        ["Avengers: Doomsday 3D", { dimension: "3d" }],
        ["Dune: Part Three", {}],
      ]),
    );
    expect(movies).toHaveLength(3);
  });
});
