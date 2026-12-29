// A film with TheMovieDB details is matched, whether or not anyone has rated
// it there. With no votes, TheMovieDB's own `vote_average` is 0, which is no
// score rather than a score of zero, so the match carries `rating: null` - as
// other sources do for a film they list but haven't rated - and is counted as
// a match without a score rather than as no match at all.
async function findMovieDbMatch(movieInfo) {
  if (!movieInfo) return undefined;

  return {
    id: `${movieInfo.id}`,
    url: `https://www.themoviedb.org/movie/${movieInfo.id}`,
    reviews: movieInfo.vote_count ?? 0,
    rating: movieInfo.vote_count ? movieInfo.vote_average : null,
  };
}

module.exports = findMovieDbMatch;
