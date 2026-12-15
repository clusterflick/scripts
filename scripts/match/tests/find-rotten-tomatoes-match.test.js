const fs = require("node:fs");
const path = require("node:path");
const {
  parseMoviePage,
  parseDirectors,
} = require("../find-rotten-tomatoes-match");

const harakiri = fs.readFileSync(
  path.join(__dirname, "fixtures", "rotten-tomatoes-harakiri.html"),
  "utf8",
);
const URL = "https://www.rottentomatoes.com/m/harakiri";

const readFixture = (name) =>
  fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("parseMoviePage", () => {
  it("reads the Tomatometer and Popcornmeter from the scorecard", () => {
    expect(parseMoviePage(harakiri, URL)).toEqual({
      id: "b140bf70-abc3-3c32-8c7b-23495a8030f9",
      url: URL,
      audience: {
        all: {
          likes: undefined,
          dislikes: undefined,
          reviews: undefined,
          rating: 4.6,
          score: 96,
        },
        // No verified ratings: the group is there, with nothing in it
        verified: {
          likes: undefined,
          dislikes: undefined,
          reviews: undefined,
          rating: NaN,
          score: undefined,
        },
      },
      critics: {
        all: { likes: 10, dislikes: 0, reviews: 10, rating: 8.6, score: 100 },
        top: {
          likes: 3,
          dislikes: 0,
          reviews: 3,
          rating: NaN,
          score: undefined,
        },
      },
    });
  });

  it("throws on a score that isn't a percentage", () => {
    const page = harakiri.replace(
      '"scorePercent": "100%"',
      '"scorePercent": "100"',
    );
    expect(() => parseMoviePage(page, URL)).toThrow(
      'Unrecognised Rotten Tomatoes score "100"',
    );
  });
});

describe("parseDirectors", () => {
  it("reads the director from Movie Info when the cast strip has none", () => {
    // The December 2026 redesign: the Cast & Crew strip lists only the cast
    const page = readFixture("rotten-tomatoes-star-wars.html");
    expect(parseDirectors(page)).toEqual(["George Lucas"]);
  });

  it("names a director credited in both sections once", () => {
    const page = readFixture("rotten-tomatoes-persona.html");
    expect(parseDirectors(page)).toEqual(["Ingmar Bergman"]);
  });

  it("still reads a director credited only in the cast strip", () => {
    const page = readFixture("rotten-tomatoes-persona.html").replace(
      'data-qa="item-label">Director<',
      'data-qa="item-label">Not the director<',
    );
    expect(parseDirectors(page)).toEqual(["Ingmar Bergman"]);
  });

  it("finds no director on a page with neither section", () => {
    expect(
      parseDirectors(readFixture("rotten-tomatoes-harakiri.html")),
    ).toEqual([]);
  });
});
