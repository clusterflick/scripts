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
setupCacheMock(__dirname, "2026-11-29");

silenceConsoleLog();

const parlour = {
  name: "Parlour",
  alternativeNames: ["Parlour Kensal"],
  address: "5 Regent Street, London, NW10 5LG, UK",
  geo: { lat: 51.52876791379925, lon: -0.2166160120141102 },
};

// Replace one retrieved event's details, leaving the shared data untouched
const withEvent = (events, key, changes) => ({
  ...events,
  [key]: changes(structuredClone(events[key])),
});

describe(`${attributes.name}`, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-11-29"));

  describe.each([
    { ...parlour, expectedMatches: 4 },
    {
      name: "The Moniker",
      alternativeNames: [],
      address: "25 Fenchurch Avenue, London, EC3M 5AD, UK",
      geo: { lat: 51.51277895188951, lon: -0.08078508800736149 },
      expectedMatches: 4,
    },
    {
      name: "The Refinery Citypoint",
      alternativeNames: ["The Refinery City Point"],
      address: "1 Ropemaker Street, London, EC2Y 9HT, UK",
      geo: { lat: 51.519140879706114, lon: -0.09002136809499772 },
      expectedMatches: 4,
    },
    {
      name: "The Refinery New Street Square",
      alternativeNames: ["The Refinery at New Street Square"],
      address: "12 New Street Square, London, EC4A 3BF, UK",
      geo: { lat: 51.5157472, lon: -0.1081123 },
      expectedMatches: 3,
    },
    {
      name: "Rio Cinema",
      alternativeNames: ["The Rio", "Rio Cinema Dalston"],
      address: "107 Kingsland High Street, London, E8 2PB, UK",
      geo: { lat: 51.54970097438604, lon: -0.07550473771574956 },
      expectedMatches: 0,
    },
  ])("$name", ({ name, alternativeNames, address, geo, expectedMatches }) => {
    it(
      "retrieve and find events",
      async () => {
        const { events } = await retrieve();

        // Make sure the input looks roughly correct
        expect(events).toBeTruthy();
        expect(Object.keys(events)).toHaveLength(32);
        expect(
          Object.values(events).flatMap(({ performances }) => performances),
        ).toHaveLength(407);

        readJSON.mockImplementation(() => ({ events }));

        const cinema = { name, alternativeNames, address, geo };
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

  it("is not matched to a venue of the same name in another city", async () => {
    const { events } = await retrieve();
    readJSON.mockImplementation(() => ({ events }));

    // Taste Film's Edinburgh nights are at Patina, EH12 9GR
    const output = await findEvents({
      name: "Patina",
      alternativeNames: [],
      address: "1 Some Street, London, W1A 1AA, UK",
      geo: { lat: 51.5, lon: -0.1 },
    });

    expect(output).toHaveLength(0);
  });

  it("marks a performance with no seats left as sold out", async () => {
    const { events } = await retrieve();
    readJSON.mockImplementation(() => ({ events }));

    const [loveActually] = (await findEvents(parlour)).filter(({ title }) =>
      title.includes("Love Actually"),
    );

    expect(loveActually.performances).toHaveLength(20);
    expect(
      loveActually.performances.filter(({ status }) => status.soldOut),
    ).toHaveLength(17);
  });

  it("throws for a performance dated in another time zone", async () => {
    const { events } = await retrieve();
    const key = "tickets.tastefilm.co.uk:97712";
    readJSON.mockImplementation(() => ({
      events: withEvent(events, key, (entry) => {
        entry.performances[0].timeZone = "Europe/Copenhagen";
        return entry;
      }),
    }));

    await expect(findEvents(parlour)).rejects.toThrow(
      "is dated in Europe/Copenhagen",
    );
  });
});
