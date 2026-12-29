const { schemaValidate } = require("../test-utils");
const { addTestCategory, removeMatchingHints } = require("../utils");
const retrieve = require("../boxofficeapi/retrieve");
const transform = require("../boxofficeapi/transform");
const { attributes } = require("../../cinemas/cineworld.co.uk-wandsworth");

jest.mock("../cache", () => ({ dailyCache: (key, load) => load() }));
jest.mock("../utils", () => ({
  ...jest.requireActual("../utils"),
  fetchJson: jest.fn(),
}));
const { fetchJson } = require("../utils");

const showtime = (startsAt, session) => ({
  id: `${session}-${startsAt}`,
  startsAt,
  tags: ["Format.Projection.Digital"],
  occupancy: { rate: 3 },
  screen: { name: "8" },
  data: {
    ticketing: [
      {
        urls: [`https://web.cineworld.co.uk/order/showtimes/${session}/seats`],
      },
    ],
  },
});

const listed = {
  id: "1",
  title: "Listed",
  path: "/films/1-listed",
  synopsis: null,
  theaters: [{ th: attributes.cinemaId }],
  trailer: {},
};
const details = (id, title) => ({
  id,
  title,
  runtime: 5400,
  genres: "Animation, Family",
  casting: ["Ray Romano"],
  direction: [],
  certificate: "U",
  synopsis: `${title} synopsis`,
});

// Page data for one film, and a schedule that also has one it doesn't
const schedule = {
  1: { "2027-02-04": [showtime("2027-02-04T12:00:00", "066-1")] },
  1000014959: {
    "2027-02-05": [showtime("2027-02-05T15:40:00", "066-323158")],
  },
};
const data = (overrides = {}) => ({
  movieListPage: schedule,
  moviePages: {
    movieData: [listed],
    movieDetails: [
      details("1", "Listed"),
      details("1000014959", "Ice Age: Boiling Point"),
    ],
    attributeData: [],
    ...overrides,
  },
});
const run = (input) =>
  transform(
    attributes,
    input,
    { filmsPath: "films", accessibilityTags: {} },
    {},
  );

describe("boxofficeapi transform", () => {
  it("lists a scheduled film the page data doesn't have", async () => {
    const movies = await run(data());

    expect(movies.map(({ title }) => title)).toEqual([
      "Listed",
      "Ice Age: Boiling Point",
    ]);
    expect(movies[1].url).toBe(
      "https://www.cineworld.co.uk/films/1000014959-ice-age-boiling-point",
    );
    expect(movies[1].performances).toHaveLength(1);
    expect(movies[1].performances[0].bookingUrl).toBe(
      "https://web.cineworld.co.uk/order/showtimes/066-323158/seats",
    );
    expect(
      schemaValidate(
        JSON.parse(JSON.stringify(movies))
          .map(removeMatchingHints)
          .map(addTestCategory),
      ),
    ).toBe(true);
  });

  // Real titles and addresses from both chains' page data
  it.each([
    ["1000055965", "Pocket Rockkets", "1000055965-pocket-rockkets"],
    [
      "1000056479",
      "NT Live: Who's Afraid of Virginia Woolf?",
      "1000056479-nt-live-whos-afraid-of-virginia-woolf",
    ],
    ["1000015051", "ZERO A.D.", "1000015051-zero-ad"],
    ["1000051403", "(ne)tobuli melagiai", "1000051403-netobuli-melagiai"],
    [
      "1000052158",
      "Barrel Children: The Families Windrush Left Behind + Live Q&A with Nadine White",
      "1000052158-barrel-children-the-families-windrush-left-behind-live-qanda-with-nadine-white",
    ],
  ])(
    "builds the address of film %s as the site does",
    async (id, title, slug) => {
      const [movie] = await run({
        movieListPage: { [id]: schedule[1] },
        moviePages: {
          movieData: [],
          movieDetails: [details(id, title)],
          attributeData: [],
        },
      });

      expect(movie.url).toBe(`https://www.cineworld.co.uk/films/${slug}`);
    },
  );

  it("lists a scheduled film whose page data leaves the venue out", async () => {
    const elsewhere = { ...listed, theaters: [{ th: "X0000" }] };
    const movies = await run(data({ movieData: [elsewhere] }));

    expect(movies.map(({ title }) => title)).toContain("Listed");
    expect(movies[0].url).toBe("https://www.cineworld.co.uk/films/1-listed");
  });

  it("throws when a scheduled film has no page data or details", async () => {
    await expect(
      run(data({ movieDetails: [details("1", "Listed")] })),
    ).rejects.toThrow(/Film 1000014959 is scheduled at Cineworld Wandsworth/);
  });

  it("ignores a film with no page data and no screenings", async () => {
    const movies = await run({
      ...data({ movieDetails: [details("1", "Listed")] }),
      movieListPage: { 1: schedule[1], 2: { "2027-02-05": [] } },
    });

    expect(movies).toHaveLength(1);
  });
});

describe("boxofficeapi retrieve", () => {
  const all = { 1: "Listed", 1000014959: "Ice Age: Boiling Point" };
  const requested = [];
  const transport = {
    text: async () => `<script src="https://cdn.test/webpack-runtime-1.js">`,
    json: async (url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/schedule")) {
        return { [attributes.cinemaId]: { schedule: transport.schedule } };
      }
      const ids = searchParams.getAll("ids");
      requested.push(ids);
      return ids.map((id) => details(id, all[id]));
    },
  };
  const options = { listingPath: "cinemas", cachePrefix: "test", transport };

  beforeEach(() => {
    requested.length = 0;
    fetchJson.mockImplementation(async (url) =>
      url.endsWith("page-data.json")
        ? { staticQueryHashes: ["a", "b"] }
        : url.endsWith("/a.json")
          ? { data: { allMovie: { nodes: [listed] } } }
          : { data: { allAttribute: { nodes: [] } } },
    );
  });

  it("fetches details for a scheduled film the page data doesn't have", async () => {
    transport.schedule = schedule;
    const { moviePages } = await retrieve(attributes, options);

    expect(requested).toEqual([["1"], ["1000014959"]]);
    expect(moviePages.movieDetails.map(({ title }) => title)).toEqual([
      "Listed",
      "Ice Age: Boiling Point",
    ]);
  });

  it("makes no extra request when the page data has every film", async () => {
    transport.schedule = { 1: schedule[1] };
    await retrieve(attributes, options);

    expect(requested).toEqual([["1"]]);
  });
});
