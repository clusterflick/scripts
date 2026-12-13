/** @jest-environment setup-polly-jest/jest-environment-node */
const { setupPolly, schemaValidate } = require("../../../common/test-utils");
const {
  sortAndFilterMovies,
  removeMatchingHints,
  addTestCategory,
} = require("../../../common/utils");
const { retrieve, transform, attributes } = require("..");
const { parseShowings, parseCalendar } = require("../utils");

const isRecording = false;

const calendarWith = (...events) =>
  [
    "BEGIN:VCALENDAR",
    ...events.flatMap(([start, summary]) => [
      "BEGIN:VEVENT",
      `DTSTART:${start}`,
      `SUMMARY:${summary}`,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");

const pageWith = (...rows) =>
  `<div class="ArticleBody"><table><tbody>${rows
    .map(([date, title]) => `<tr><td>${date}</td><td>${title}</td></tr>`)
    .join("")}</tbody></table></div>`;

describe(attributes.name, () => {
  setupPolly(isRecording, __dirname);
  jest.useFakeTimers().setSystemTime(new Date("2026-12-03"));

  it(
    "retrieve and transform",
    async () => {
      const { movieListPage, calendar } = await retrieve();

      // Make sure the input looks roughly correct: the year's screenings, and
      // the next few weeks of the church calendar
      expect(parseShowings(movieListPage)).toHaveLength(11);
      expect(parseCalendar(calendar)).toHaveLength(28);

      const output = sortAndFilterMovies(
        await transform({ movieListPage, calendar }, {}),
      );
      expect(
        output.every((movie) =>
          Object.prototype.hasOwnProperty.call(movie, "matchingHints"),
        ),
      ).toBe(true);

      const data = JSON.parse(JSON.stringify(output))
        .map(removeMatchingHints)
        .map(addTestCategory);

      // Make sure the data looks roughly correct
      expect(data.map(({ title }) => title)).toEqual([
        "Home Alone (Christmas Special)",
      ]);

      expect(schemaValidate(data)).toBe(true);
      expect(data).toMatchSnapshot();
    },
    isRecording ? 240_000 : undefined,
  );

  it("leaves out a film listed beyond the calendar's few weeks", async () => {
    const output = await transform(
      {
        movieListPage: pageWith(["16.Jan.2027", "Paddington 2"]),
        calendar: calendarWith(["20261205T150000Z", "Morning Prayer"]),
      },
      {},
    );
    expect(output).toEqual([]);
  });

  it("fails on a film the calendar has no cinema entry for", async () => {
    await expect(
      transform(
        {
          movieListPage: pageWith(["05.Dec.2026", "Home Alone"]),
          calendar: calendarWith(
            ["20261205T120000Z", "Daylight"],
            ["20261230T120000Z", "Morning Prayer"],
          ),
        },
        {},
      ),
    ).rejects.toThrow("found 0");
  });

  it("ignores the site template's wrapper table", () => {
    const page = pageWith(["05.Dec.2026", "Home Alone"]).replace(
      "</div>",
      '<table id="tbStyleWrapperTable" class="pagebox"><tbody><tr>' +
        '<td class="body" id="tdStyleWrapperCell">&nbsp;</td>' +
        "</tr></tbody></table></div>",
    );
    expect(parseShowings(page)).toEqual([
      { date: new Date(2026, 11, 5), title: "Home Alone" },
    ]);
  });

  it("fails on a row with no readable date", () => {
    expect(() => parseShowings(pageWith(["TBC", "Elf"]))).toThrow(
      "no readable date",
    );
  });
});
