const { basicNormalize } = require("./utils");

const sportShowings = [
  /\s+Cup(\s+\S+)?\s+Screening$/i,
  /\s+League Screening$/i,
  /\s+Champions League\s+/i,
  /Union Jack Classic/i,
  /Super Bowl/i,
  /Six Nations/i,
  /AFCON\s+/i,
  /GRAND PRIX:/i,
  /^\w+\s+FANPARK:/i,
  /WORLD CUP FINAL/i,
  /WORLD CUP QUALIFIER/i,
  /FA CUP QUALIFIER/i,
  /FA CUP FINAL/i,
  /CONFERENCE LEAGUE QUALIFIER/i,
  /CONFERENCE LEAGUE FINAL/i,
  /EUROPA LEAGUE QUALIFIER/i,
  /EUROPA LEAGUE FINAL/i,
  /Enterprise National League/i,
  /FINALS WORLD CUP/i,
  /Fifa World Cup/i,
  /FIFA Club World/i,
  /FIFA CWC/i,
  /NON-LEAGUE FINALS?/i,
  /WORLD CUP 202\d/i,
  /World Cup Live/i,
  /WORLD CUP FAN/i,
  /World Cup: /i,
  /World Cup\s?- /i,
  /World Cup Match/i,
  /World Cup Semi[-\s]?Final/i,
  /World Cup Final/i,
  /^world cup$/i,
  /TROPHY FINAL/i,
  /Wimbledon Live/i,
  /Wimbledon Finals/i,
  // A whip-around of the day's NFL fixtures, so there is no team pairing
  // in the title for the "<Home> vs <Away> Live Screening" rule to catch.
  /NFL Redzone/i,
  /PLAYOFF FINAL/i,
  /BIG SCREEN FOOTBALL/i,
  // Chains bill league fixtures as "<Home> vs <Away> Live Screening" without
  // naming the competition, so the team pairing is the only thing marking it
  // out as sport.
  /\sv(?:\/?s)?\.?\s.+\sLive Screening$/i,
  /^England v\/?s?\.? /i,
  /^France v\/?s?\.? /i,
  /^Spain v\/?s?\.? /i,
  /Sports Day/i,
  // A rugby international, billed by its promoter and the venue showing it
  // ("Kesho Collective presents ... at Brixton Jamm").
  /Ireland versus South Africa/i,
  // A boxing match, billed with the party around it ("- SCREENING & PARTY").
  /^Tyson Fury v\/?s?\.? Anthony Joshua\b/i,
  /World Darts Championship/i,
  // A match shown at a fan park ("CRYSTAL PALACE V ARSENAL | FAN PARK &
  // SCREENING").
  /\|\s*FAN PARK & SCREENING$/i,
];

const isSportShowing = ({ title }) =>
  sportShowings.some((pattern) => basicNormalize(title).match(pattern));

const isNotSportShowing = (event) => !isSportShowing(event);

module.exports = {
  isSportShowing,
  isNotSportShowing,
};
