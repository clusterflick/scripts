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
});
