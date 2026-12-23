const { transform } = require("..");

const getPage = (heading) => `
  <div id="tribe-events-content">
    <div id="post-12345" class="tribe_events type-tribe_events">
      <h1 class="tribe-events-single-event-title">${heading}</h1>
      <span class="tribe-event-date-start">January 31, 2027 @ 19:30</span>
      <div class="tribe-events-content"><p>An evening at the museum.</p></div>
    </div>
  </div>`;

const transformHeading = async (heading) => {
  const url = "https://cinemamuseum.org.uk/scheduled/test-event/";
  const [movie] = await transform(
    { moviePages: { [url]: getPage(heading) } },
    {},
  );
  return movie;
};

describe("cinemamuseum.org.uk transform", () => {
  it.each([
    "Diane Morgan&#8217;s Desert Island Flicks (SOLD OUT)",
    "Diane Morgan&#8217;s Desert Island Flicks &#8211; Sold Out",
    "SOLD OUT: Diane Morgan&#8217;s Desert Island Flicks",
    "Diane Morgan&#8217;s Desert Island Flicks <span>Sold Out</span>",
  ])("marks %s as sold out", async (heading) => {
    const { performances } = await transformHeading(heading);
    expect(performances).toHaveLength(1);
    expect(performances[0].status).toEqual({ soldOut: true });
  });

  it.each([
    "Diane Morgan&#8217;s Desert Island Flicks",
    "Diane Morgan&#8217;s Desert Island Flicks (Almost Sold Out)",
    "Nirvana: Live! Tonight! Sold Out!!",
  ])("does not mark %s as sold out", async (heading) => {
    const { performances } = await transformHeading(heading);
    expect(performances).toHaveLength(1);
    expect(performances[0].status?.soldOut).toBeUndefined();
  });

  it("keeps the title as the museum displays it", async () => {
    const { title } = await transformHeading(
      "Diane Morgan&#8217;s Desert Island Flicks (SOLD OUT)",
    );
    expect(title).toBe("Diane Morgan’s Desert Island Flicks (SOLD OUT)");
  });
});
