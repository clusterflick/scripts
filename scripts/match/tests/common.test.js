const {
  getMatchFromSearchResults,
  narrowYearRangeMatcher,
} = require("../common");

// Search results as the Rotten Tomatoes parser returns them, which swaps
// " - " for " – "
const starWarsSearchResults = [
  {
    title: "Star Wars: The Mandalorian and Grogu",
    url: "https://www.rottentomatoes.com/m/star_wars_the_mandalorian_and_grogu",
    year: "2026",
  },
  {
    title: "Star Wars: Episode IV – A New Hope",
    url: "https://www.rottentomatoes.com/m/star_wars_episode_iv_a_new_hope",
    year: "1977",
  },
];

const starWars = {
  title: "Star Wars",
  originalTitle: "Star Wars",
  americanTitle: "Star Wars: A New Hope",
  alternativeTitles: [
    "Star Wars: Episode IV - A New Hope",
    "Star Wars: A New Hope",
  ],
  year: "1977",
  credits: { crew: [{ job: "Director", name: "George Lucas" }] },
};

const directorsByUrl = (directors) => async (match) =>
  directors[match.url] ?? [];

describe("getMatchFromSearchResults", () => {
  it("matches a result titled with one of the film's alternative titles", async () => {
    const match = await getMatchFromSearchResults(
      starWars,
      starWarsSearchResults,
      narrowYearRangeMatcher,
      directorsByUrl({
        "https://www.rottentomatoes.com/m/star_wars_episode_iv_a_new_hope": [
          "George Lucas",
        ],
      }),
    );
    expect(match?.url).toBe(
      "https://www.rottentomatoes.com/m/star_wars_episode_iv_a_new_hope",
    );
  });

  it("doesn't match on an alternative title without the film's director", async () => {
    const match = await getMatchFromSearchResults(
      starWars,
      starWarsSearchResults,
      narrowYearRangeMatcher,
      directorsByUrl({
        "https://www.rottentomatoes.com/m/star_wars_episode_iv_a_new_hope": [
          "Irvin Kershner",
        ],
      }),
    );
    expect(match).toBeUndefined();
  });

  it("doesn't match on an alternative title outside the year range", async () => {
    const match = await getMatchFromSearchResults(
      { ...starWars, year: "1997" },
      starWarsSearchResults,
      narrowYearRangeMatcher,
      directorsByUrl({
        "https://www.rottentomatoes.com/m/star_wars_episode_iv_a_new_hope": [
          "George Lucas",
        ],
      }),
    );
    expect(match).toBeUndefined();
  });

  it("checks every candidate, not only the first", async () => {
    // Two films of the same name from the same year: the first listed is by
    // someone else
    const searchResults = [
      { title: "Possession", url: "/m/possession_other", year: "1981" },
      { title: "Possession", url: "/m/possession_1983", year: "1981" },
    ];
    const match = await getMatchFromSearchResults(
      {
        title: "Possession",
        originalTitle: "Possession",
        americanTitle: "Possession",
        year: "1981",
        credits: { crew: [{ job: "Director", name: "Andrzej Żuławski" }] },
      },
      searchResults,
      narrowYearRangeMatcher,
      directorsByUrl({
        "/m/possession_other": ["Someone Else"],
        "/m/possession_1983": ["Andrzej Żuławski"],
      }),
    );
    expect(match?.url).toBe("/m/possession_1983");
  });

  it("matches as before for a film with no alternative titles", async () => {
    const match = await getMatchFromSearchResults(
      {
        title: "Zulu",
        originalTitle: "Zulu",
        americanTitle: "Zulu",
        year: "1964",
        credits: { crew: [{ job: "Director", name: "Cy Endfield" }] },
      },
      [{ title: "Zulu", url: "/m/zulu", year: "1964" }],
      narrowYearRangeMatcher,
      directorsByUrl({ "/m/zulu": ["Cy Endfield"] }),
    );
    expect(match?.url).toBe("/m/zulu");
  });
});
