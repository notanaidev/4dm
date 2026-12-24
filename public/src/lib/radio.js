// Radio stations for calls: a list of songs that plays round the clock, in step for everyone, without a server.
// Each song: its YouTube id, how long it gets (its length and a moment for the next one to load, in seconds), its name and who it's by.
// All of these were tried on 4leaf.pages.dev in December 2026; YouTube lets them play there.
export const STATIONS = {
  "Christmas radio": [
    ["yXQViqx6GMY", 237, "All I Want for Christmas Is You", "Mariah Carey"],
    ["E8gmARGvPlI", 280, "Last Christmas", "Wham!"],
    ["TFsZy9t-qDc", 130, "Rockin' Around the Christmas Tree", "Brenda Lee"],
    ["ZnDmmiiFSUU", 147, "Jingle Bell Rock", "Bobby Helms"],
    ["AN_R4pR1hck", 155, "It's the Most Wonderful Time of the Year", "Andy Williams"],
    ["QJ5DOWPGxwg", 209, "It's Beginning to Look a Lot Like Christmas", "Michael Bublé"],
    ["Rnil5LyK_B0", 118, "Let It Snow! Let It Snow! Let It Snow!", "Dean Martin"],
    ["wKhRnZZ0cJI", 212, "The Christmas Song", "Nat King Cole"],
    ["jnXxxKZ57Tw", 206, "Santa Tell Me", "Ariana Grande"],
    ["YfF10ow4YEo", 232, "Underneath the Tree", "Kelly Clarkson"],
    ["N8NcQzMQN_U", 185, "Feliz Navidad", "José Feliciano"],
    ["7Ux2h2H313U", 134, "A Holly Jolly Christmas", "Burl Ives"],
    ["XZTzai1H9DM", 184, "Sleigh Ride", "The Ronettes"],
    ["2TfWo3GsIII", 229, "Wonderful Christmastime", "Paul McCartney"],
    ["LUjn3RpkcKY", 185, "Mistletoe", "Justin Bieber"],
    ["gset79KMmt0", 174, "Snowman", "Sia"],
    ["d_Bb8wRx_T4", 203, "Like It's Christmas", "Jonas Brothers"],
    ["hLf0-lro8X8", 127, "Jingle Bells", "Frank Sinatra"],
    ["xjLTDaCUYuQ", 188, "Rudolph the Red-Nosed Reindeer", "Gene Autry"],
    ["SqVtqbzTdVs", 166, "Run Rudolph Run", "Chuck Berry"],
    ["B6WnnZRSKYs", 132, "Blue Christmas", "Elvis Presley"],
    ["v5ryZdpEHqM", 205, "White Christmas", "Bing Crosby"],
    ["4EvZOXEoJ84", 166, "Christmas (Baby Please Come Home)", "Darlene Love"],
    ["bmj7KlIut1w", 259, "Do They Know It's Christmas?", "Band Aid"],
    ["8JhBG5UyYP8", 214, "Happy Xmas (War Is Over)", "John Lennon"],
    ["c2quXHinymQ", 242, "Driving Home for Christmas", "Chris Rea"],
    ["nYmPZrvThW8", 146, "Santa Claus Is Coming to Town", "The Jackson 5"],
    ["Dkq3LD-4pmM", 123, "Holly Jolly Christmas", "Michael Bublé"],
    ["KmddeUJJEuU", 158, "It's Beginning to Look a Lot Like Christmas", "Perry Como"],
    ["Mk_GmhD053E", 209, "Santa Baby", "Eartha Kitt"],
    ["lpZDvJE3Hp0", 169, "Sleigh Ride", "Leroy Anderson"],
    ["WSUFzC6_fp8", 252, "Carol of the Bells", "Pentatonix"],
    ["mQZ2F9kM-ZE", 149, "What Christmas Means to Me", "Stevie Wonder"],
    ["xp9rK8FmYog", 137, "Little Saint Nick", "The Beach Boys"],
    ["N-PyWfVkjZc", 222, "Merry Christmas Everyone", "Shakin' Stevens"],
    ["2LbmhneqBnE", 205, "Christmas Eve / Sarajevo 12/24", "Trans-Siberian Orchestra"],
    ["G7461Gf60ug", 244, "Santa, Can't You Hear Me", "Kelly Clarkson and Ariana Grande"],
    ["mN3rDTAdM2o", 226, "Christmas Tree Farm", "Taylor Swift"],
  ],
};

// mulberry32, so every device shuffles a round the same way
const random = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** What a station is playing at `now` (server time in ms): { id, title, by, t, left }. t: seconds into it; left: seconds until the next
 *  song. It only depends on the clock, so nothing has to run anywhere. Songs in `blocked` are stood in for by the next one. */
export function radioNow(name, now, blocked = new Set()) {
  const all = STATIONS[name], round = all.reduce((n, s) => n + s[1], 0), nth = Math.floor(now / 1000 / round), next = random(nth);
  const order = [...all];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  let t = now / 1000 - nth * round, i = 0;
  while (t >= order[i][1] && i < order.length - 1) t -= order[i++][1];
  const left = order[i][1] - t, [id, secs, title, by] = [...order.slice(i), ...order].find((s) => !blocked.has(s[0])) || order[i];
  return { id, title, by, t: t % secs, left };
}
