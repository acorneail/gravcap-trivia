// Plain-language descriptions shown on the renter's setup screen, the "More" card, and the TV when a round starts.
// Edit freely. `how` is the one-liner, `best` says who it suits, `steps` is the short how-to-play, `example` is a sample question.
export const GUIDE = {
  classic: {
    how: "The classic bar-night quiz: four answers, one right one, and the whole room plays at once.", best: "Teams or solo · any size · easiest to start with", tag: "Easy",
    steps: ["A question and four answers show on the TV.", "Tap A, B, C or D on your phone before the timer ends.", "Every right answer scores 100 points."],
    example: { q: "Which Great Lake does Michigan NOT touch?", pick: "Lake Ontario", note: "Right answer = 100 points. In team games the team score is its players' average." },
  },
  rapid: {
    how: "Buzzer-speed showdown: the faster you lock in the right answer, the more points you bank.", best: "Solo or teams · lively groups · 6+ players", tag: "Fast",
    steps: ["Only 10 seconds a question.", "Tap your answer as soon as you know it.", "Right answers score from 500 up to 1,000, the faster the better."],
    example: { q: "Which planet is known as the Red Planet?", pick: "Mars", note: "Answer in 2 seconds and you score about 900. Wait until the buzzer and you score about 500." },
  },
  board: {
    how: "Pick a category and a point value off the big board. The bigger the number, the bigger the brain-buster.", best: "Teams (take turns picking) · 2–8 teams or up to 10 solo players", tag: "Strategic",
    steps: ["The TV shows a board of categories with values from 100 to 500.", "The team or player in control picks a square on their phone. Higher value means a tougher question.", "Everyone answers. The first one to get it right picks next."],
    example: { q: "History for 300: Which year did the Berlin Wall fall?", pick: "1989", note: "A correct answer scores the square's value, then that team picks next." },
  },
  toplist: {
    how: "Survey-style showdown: guess the most popular answers to win points.", best: "Teams (talk it over) · 4–30 players · great for families", tag: "Survey style",
    steps: ["A question like 'Name a Michigan city' comes up with hidden answer slots.", "Type your guesses on your phone (3 each). Small typos are fine.", "The first side to name an answer claims it. Top answers are worth the most."],
    example: { q: "Name a Great Lake.", pick: "Superior, Huron, Erie...", note: "Each answer on the list you claim scores points. Wrong guesses just use up a try." },
  },
  ladder: {
    how: "Climb the big-points ladder one tougher question at a time. Use lifelines, lock in safe rungs, or cash out before you fall.", best: "Teams that like to decide together · 2–6 teams or up to 8 solo", tag: "Edge of your seat",
    steps: ["Each question is one rung up the ladder, worth more each time.", "A miss drops you to your last safe rung (gold rungs are safe).", "You have 3 lifelines: 50:50, Ask the Room, Safety Net. You can also bank your points and stop."],
    example: { q: "Rung 6 for 200 points: What is the capital of Australia?", pick: "Canberra", note: "Miss it from rung 6 and you fall back to the safe rung 4. Or bank your points before answering." },
  },
  tf: {
    how: "Make the call: True or Brew? Stack up right answers in a row for streak bonuses.", best: "Everyone · any size, any age · quick and casual", tag: "Easy",
    steps: ["A statement appears on the TV.", "Tap TRUE or FALSE.", "Right answers score 100, plus 25 more for each answer in a row (up to +100)."],
    example: { q: "A group of flamingos is called a flamboyance.", pick: "True", note: "Three right in a row means 100 + 50 on the third." },
  },
  closest: {
    how: "Nearest-wins guessing: no choices, just your boldest number. Closest to the answer takes the points.", best: "Teams or solo · any size · fun for debates", tag: "Guessing game",
    steps: ["Type your best guess for a number question.", "The closest guess scores 300, next 200, then 100.", "An exact answer earns 200 bonus. Teams use the middle guess of their members."],
    example: { q: "How many feet tall is the Statue of Liberty from base to torch?", pick: "Closest to 305 wins", note: "Guess 300 beats guess 250, even if both are wrong." },
  },
  emoji: {
    how: "Crack the emoji code: movies, songs, shows and dishes squeezed into a few tiny pictures.", best: "Teams or solo · any size · good for mixed ages", tag: "Visual",
    steps: ["Emoji clues show on the TV.", "Tap the movie, song, show or dish they spell out.", "Right answers score 150 points."],
    example: { q: "🦁👑", pick: "The Lion King", note: "Four answers to choose from, same as a classic round." },
  },
  decade: {
    how: "Time-travel guess: which decade did it happen? Be quick and be right for bonus points.", best: "Teams or solo · any size · 30+ crowds love it", tag: "Easy",
    steps: ["A question asks when something happened.", "Tap the decade you think it was.", "Right answers score 100, plus up to 50 for speed."],
    example: { q: "In which decade did the first Star Wars movie come out?", pick: "1970s", note: "Quick right answer = up to 150 points." },
  },
  timeline: {
    how: "Put history in line: tap four events in order, oldest to newest, and nail a perfect run.", best: "Teams (argue it out) · 2–8 teams or solo · history buffs", tag: "Thinking",
    steps: ["Four events show on the TV in a jumble.", "Tap them on your phone from oldest to newest.", "50 points for each one in the right spot, plus 100 for a perfect order."],
    example: { q: "Order these: Moon landing · Berlin Wall falls · First iPhone · Pearl Harbor", pick: "Pearl Harbor, Moon landing, Berlin Wall, iPhone", note: "3 in the right place = 150. All 4 = 200 + 100 bonus." },
  },
  survival: {
    how: "Sudden-death showdown: one wrong answer and you're out. Last one standing takes the crown.", best: "Solo is best · 4–40 players · competitive crowds", tag: "High stakes",
    steps: ["Everyone starts in. Each right answer keeps you in and scores 100.", "A wrong answer knocks you out. Out players watch the TV.", "If everyone left misses the same question, nobody is out. The last one standing gets 300 bonus."],
    example: { q: "Which element has the chemical symbol Au?", pick: "Gold", note: "Answer wrong and you're out of the round. Still in? On to the next." },
  },
  bar: {
    how: "Non-stop local trivia: four answers, tons of Oxford and Michigan flavor, and faster right answers score more.", best: "Solo · scan and play anytime at the bar", tag: "Always on",
    steps: ["Scan the QR code on any bar TV.", "Answer on your phone. Right answers score 100, plus up to 100 for speed.", "Climb the Last hour and Today leaderboards."],
    example: { q: "Which famous August car cruise rolls up Woodward Avenue?", pick: "Woodward Dream Cruise", note: "Rolling leaderboards reset by the hour and by the day." },
  },
};
