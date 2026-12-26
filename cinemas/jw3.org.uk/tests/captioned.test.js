const transform = require("../transform");

const instance = (id, attribute_SLCaptioned) => ({
  id,
  start: "2026-12-27T19:00:00",
  cancelled: false,
  availability: { available: 42 },
  attribute_SLCaptioned,
});

describe("JW3 captioned showings", () => {
  // As National Theatre Live: Golden Boy listed them on 26th December 2026
  it("marks only the showings flagged as captioned", async () => {
    const dataLayer = [
      { detail_items: [{ item_production: "691202ACSRQCCPKVLTSV" }] },
    ];
    const [movie] = await transform(
      {
        moviePages: {
          "/whats-on/golden-boy": {
            listing: `<script>var dataLayer = ${JSON.stringify(dataLayer)}; </script>
              <div class="desc"><h1>National Theatre Live: Golden Boy</h1></div>`,
            booking: {
              description: "1930s New York.",
              instances: [instance("1", true), instance("2", false)],
            },
          },
        },
      },
      {},
    );

    expect(movie.performances.map((p) => p.accessibility)).toEqual([
      { hardOfHearing: true },
      {},
    ]);
  });
});
