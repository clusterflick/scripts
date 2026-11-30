// Line-Up has no platform-wide listing: each organiser runs its own box office
// on a domain of its own, so each is added here by hand, as Wix sites and
// Ticket Tailor's slugs are.
//
// - `boxOffice`: the organiser's Line-Up box office, as its own links write it.
// - `listingPage`: the page linking to every event the box office sells. The
//   box office has no index of its own - its root redirects to the organiser's
//   site - so the event ids are read off the organiser's links.
const SITES = [
  {
    // Taste Film sells its own nights here, at venues across the UK; Fever
    // carried some of them, but from 2027 the box office is the only place
    // they are listed. Its "Get tickets" page is server-rendered by Wix with a
    // link to every event, in every city.
    boxOffice: "https://tickets.tastefilm.co.uk",
    listingPage: "https://www.tastefilm.co.uk/get-tickets",
  },
];

module.exports = SITES;
