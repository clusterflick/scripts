const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

// Operation Recomply's screening at Genesis Cinema, as retrieved on 17th
// December 2026, its page cut down to the event's modules and the host section.
// Its only text module is headed "Whitechapel screening of Operation Recomply"
// rather than "Description", which failed the retrieve's check.
const data = require("./fixtures/operation-recomply.json");

// As held in cinemas/genesiscinema.co.uk/attributes.js
const genesisCinema = {
  name: "Genesis Cinema",
  address: "93-95 Mile End Road, Whitechapel, London, E1 4UJ, UK",
  geo: { lat: 51.52128726645794, lon: -0.051143457671891594 },
};

const [page] = Object.values(data.eventPages);

describe("Humanitix description under its own heading", () => {
  it("reads a description module under the organiser's own heading", async () => {
    readJSON.mockImplementation(() => data);

    const [movie, ...rest] = await findEvents(genesisCinema);

    expect(rest).toHaveLength(0);
    expect(movie.title).toBe("Operation Recomply: London film screening");
    expect(movie.matchingHints.overview).toMatch(
      /^Doors: 12:30\nFilm: 12:45 \(Runtime: 87 minutes\)/,
    );
    expect(movie.matchingHints.overview).toContain("(Screen 2)");
  });

  it("leaves out the organiser's bio", async () => {
    readJSON.mockImplementation(() => data);

    const [movie] = await findEvents(genesisCinema);

    expect(page).toContain("growing attacks on democracy");
    expect(movie.matchingHints.overview).not.toContain(
      "growing attacks on democracy",
    );
  });

  it("reads how the screening is shown from the accessibility section", async () => {
    // Worded as on "British Lives" at Rich Mix, December 2026
    const [url] = Object.keys(data.eventPages);
    readJSON.mockImplementation(() => ({
      ...data,
      eventPages: {
        [url]: `
          <div class="EventModuleRichText"><h2>Description</h2>
            <div class="RichContent"><p>6 short films.</p></div></div>
          <div class="EventModuleRichText"><h2>Accessibility</h2>
            <div class="RichContent">
              <p>Rich Mix is wheelchair-accessible.</p>
              <p>This screening will be a relaxed screening with open audio description and descriptive subtitles</p>
            </div></div>`,
      },
    }));

    const [movie] = await findEvents(genesisCinema);

    expect(movie.performances[0].accessibility).toEqual({
      audioDescription: true,
      hardOfHearing: true,
      relaxed: true,
    });
    expect(movie.matchingHints.overview).toBe("6 short films.");
  });
});
