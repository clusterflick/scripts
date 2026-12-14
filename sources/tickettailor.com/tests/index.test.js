/** @jest-environment setup-polly-jest/jest-environment-node */
const {
  setupPolly,
  setupCacheMock,
  schemaValidate,
  silenceConsoleLog,
} = require("../../../common/test-utils");
const {
  readJSON,
  removeMatchingHints,
  addTestCategory,
} = require("../../../common/utils");
const { attributes, retrieve, findEvents } = require("..");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const isRecording = false;

jest.mock("../../../common/cache");
setupCacheMock(__dirname, "2026-10-25");

silenceConsoleLog();

describe(`${attributes.name}`, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-10-25"));

  describe.each([
    {
      name: "Coldharbour Blue",
      alternativeNames: ["Cold Harbour Blue", "Whirled Cinema"],
      address:
        "259-260 Hardess Street, Loughborough Junction, London, SE24 0HN, UK",
      expectedMatches: 0,
    },
    {
      name: "Good Shepherd Studios",
      alternativeNames: ["We Flock CIC"],
      address: "15A Davies Lane, Leytonstone, London, E11 3DR, UK",
      expectedMatches: 5,
    },
    {
      name: "Siobhan Davies Studios",
      alternativeNames: [],
      address: "85 St George's Road, London, SE1 6ER, UK",
      expectedMatches: 0,
    },
    {
      name: "Curzon Wimbledon",
      alternativeNames: [],
      address: "23 The Broadway, London, SW19 1RE, UK",
      expectedMatches: 4,
    },
    {
      name: "Lost Cinema",
      alternativeNames: [],
      address: "135 Shaftesbury Avenue, London, WC2H 8AH, UK",
      expectedMatches: 0,
    },
    {
      name: "The Haggerston",
      alternativeNames: [],
      address: "438 Kingsland Road, London, E8 4AA, UK",
      expectedMatches: 1,
    },
    {
      name: "Staffordshire St",
      alternativeNames: ["Staffordshire Street", "STST"],
      address: "49 Staffordshire St, London, SE15 5TJ, UK",
      expectedMatches: 7,
    },
    {
      name: "The Mall Tavern",
      alternativeNames: [],
      address: "71-73 Palace Gardens Terrace, London, W8 4RU, UK",
      expectedMatches: 0,
    },
    {
      name: "Joe Allen",
      alternativeNames: [],
      address: "2 Burleigh Street, London, WC2E 7PX, UK",
      expectedMatches: 0,
    },
    {
      name: "Hartfield Hub",
      alternativeNames: ["PS Spaces - Wimbledon Studio", "PS Spaces"],
      address: "12-14 Hartfield Road, Wimbledon, London, SW19 3TA, UK",
      expectedMatches: 1,
    },
    {
      name: "K.C. Continental Stores",
      alternativeNames: [
        "KC Continental Stores",
        "Kings Cross Continental Stores",
        "KCCS",
      ],
      address: "26 Caledonian Road, London, N1 9DT, UK",
      expectedMatches: 4,
    },
    {
      name: "Ciné-Real",
      alternativeNames: ["Ciné Real", "Ciné Real Cinémathèque", "Umit & Son"],
      address: "35 Lower Clapton Road, London E5 0NS, UK",
      expectedMatches: 1,
    },
    {
      name: "The Calder Bookshop & Theatre",
      alternativeNames: [
        "Calder Bookshop & Theatre",
        "The Calder Theatre Bookshop",
      ],
      address: "51 The Cut, London, SE1 8LF, UK",
      expectedMatches: 1,
    },
    {
      name: "Moylett's",
      alternativeNames: ["Moyletts"],
      address: "181 Clarence Road, London, E5 8EE, UK",
      expectedMatches: 1,
    },
  ])("$name", ({ name, alternativeNames, address, expectedMatches }) => {
    it(
      "retrieve and find events",
      async () => {
        const { clubPages, eventPages, datePages } = await retrieve();

        // Make sure the input looks roughly correct
        expect(clubPages).toBeTruthy();
        expect(Object.keys(clubPages)).toHaveLength(30);
        expect(eventPages).toBeTruthy();
        expect(Object.keys(eventPages)).toHaveLength(81);
        expect(datePages).toBeTruthy();
        expect(Object.keys(datePages)).toHaveLength(13);

        readJSON.mockImplementation(() => ({
          clubPages,
          eventPages,
          datePages,
        }));

        const cinema = { name, alternativeNames, address };
        const output = await findEvents(cinema);
        expect(
          output.every((movie) =>
            Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
          ),
        ).toBe(true);

        const data = JSON.parse(JSON.stringify(output))
          .map(removeMatchingHints)
          .map(addTestCategory);

        // Make sure the data looks roughly correct
        expect(schemaValidate(data)).toBe(true);
        expect(data).toHaveLength(expectedMatches);
        expect(data).toMatchSnapshot();
      },
      isRecording ? 600_000 : undefined,
    );
  });
});
