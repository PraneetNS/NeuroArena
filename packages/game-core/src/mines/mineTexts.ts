/**
 * Text for the two mines that are not Shakespeare. All of it was written for this game: it is not
 * taken from Wikipedia or from any code base, so it can be trained on, exported and shared.
 */

const NOUNS: ReadonlyArray<[one: string, many: string]> = [
  ['page', 'pages'], ['ticket', 'tickets'], ['sensor', 'sensors'], ['order', 'orders'], ['player', 'players'], ['book', 'books']
];

/** $n and $s stand for a noun and its plural, so each function appears in a few honest variations. */
const PYTHON: readonly string[] = [
`def count_$s($s):
    """Return how often each $n appears."""
    counts = {}
    for $n in $s:
        counts[$n] = counts.get($n, 0) + 1
    return counts`,
`def first_$n($s, default=None):
    for $n in $s:
        if $n is not None:
            return $n
    return default`,
`class $n_Queue:
    def __init__(self):
        self.items = []

    def push(self, $n):
        self.items.append($n)

    def pop(self):
        if not self.items:
            raise IndexError("the queue is empty")
        return self.items.pop(0)`,
`def average(values):
    if len(values) == 0:
        return 0.0
    total = 0.0
    for value in values:
        total += value
    return total / len(values)`,
`def load_$s(path):
    $s = []
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                $s.append(line)
    return $s`,
`def save_$s(path, $s):
    with open(path, "w", encoding="utf-8") as handle:
        for $n in $s:
            handle.write(str($n) + "\\n")`,
`def is_prime(number):
    if number < 2:
        return False
    for divisor in range(2, int(number ** 0.5) + 1):
        if number % divisor == 0:
            return False
    return True`,
`def group_by_length($s):
    groups = {}
    for $n in $s:
        size = len($n)
        if size not in groups:
            groups[size] = []
        groups[size].append($n)
    return groups`,
`def longest_$n($s):
    best = None
    for $n in $s:
        if best is None or len($n) > len(best):
            best = $n
    return best`,
`def fibonacci(count):
    numbers = [0, 1]
    while len(numbers) < count:
        numbers.append(numbers[-1] + numbers[-2])
    return numbers[:count]`,
`class $n_Counter:
    """Counts $s and remembers the total."""

    def __init__(self):
        self.total = 0
        self.counts = {}

    def add(self, $n, amount=1):
        self.total += amount
        self.counts[$n] = self.counts.get($n, 0) + amount

    def share(self, $n):
        if self.total == 0:
            return 0.0
        return self.counts.get($n, 0) / self.total`,
`def binary_search(values, target):
    low = 0
    high = len(values) - 1
    while low <= high:
        middle = (low + high) // 2
        if values[middle] == target:
            return middle
        if values[middle] < target:
            low = middle + 1
        else:
            high = middle - 1
    return -1`,
`def chunk($s, size):
    if size <= 0:
        raise ValueError("size must be positive")
    return [$s[i:i + size] for i in range(0, len($s), size)]`,
`def merge_sorted(left, right):
    result = []
    i = 0
    j = 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:
            result.append(left[i])
            i += 1
        else:
            result.append(right[j])
            j += 1
    return result + left[i:] + right[j:]`,
`def bubble_sort($s):
    for end in range(len($s) - 1, 0, -1):
        for i in range(end):
            if $s[i] > $s[i + 1]:
                $s[i], $s[i + 1] = $s[i + 1], $s[i]
    return $s`,
`def unique_$s($s):
    seen = set()
    result = []
    for $n in $s:
        if $n not in seen:
            seen.add($n)
            result.append($n)
    return result`,
`def retry(action, attempts=3):
    for attempt in range(attempts):
        try:
            return action()
        except ValueError as error:
            print("attempt", attempt + 1, "failed:", error)
    return None`,
`def format_$n($n, width=20):
    text = str($n)
    if len(text) > width:
        text = text[:width - 3] + "..."
    return text.ljust(width)`,
`def transpose(rows):
    columns = []
    for i in range(len(rows[0])):
        columns.append([row[i] for row in rows])
    return columns`,
`def factorial(number):
    if number < 0:
        raise ValueError("number must not be negative")
    if number <= 1:
        return 1
    return number * factorial(number - 1)`,
`class $n_Cache:
    def __init__(self, limit=100):
        self.limit = limit
        self.store = {}

    def get(self, key, default=None):
        return self.store.get(key, default)

    def put(self, key, $n):
        if len(self.store) >= self.limit:
            oldest = next(iter(self.store))
            del self.store[oldest]
        self.store[key] = $n`,
`def top_$s(counts, limit=10):
    ordered = sorted(counts.items(), key=lambda item: item[1], reverse=True)
    return ordered[:limit]`,
`def clamp(value, low, high):
    if value < low:
        return low
    if value > high:
        return high
    return value`,
`def flatten(nested):
    result = []
    for item in nested:
        if isinstance(item, list):
            result.extend(flatten(item))
        else:
            result.append(item)
    return result`,
`def main():
    $s = load_$s("$s.txt")
    counts = count_$s($s)
    for $n, count in top_$s(counts):
        print($n, count)


if __name__ == "__main__":
    main()`,
`def split_$s($s, test):
    passed = []
    failed = []
    for $n in $s:
        if test($n):
            passed.append($n)
        else:
            failed.append($n)
    return passed, failed`
];

/** Kept out of every crystal: only used to measure how well a model knows Python. */
const PYTHON_HELD_OUT: readonly string[] = [
`def remove_empty(lines):
    result = []
    for line in lines:
        if line:
            result.append(line)
    return result`,
`def largest(values):
    best = None
    for value in values:
        if best is None or value > best:
            best = value
    return best`,
`class Stack:
    def __init__(self):
        self.items = []

    def push(self, item):
        self.items.append(item)

    def size(self):
        return len(self.items)`
];

type Element = [name: string, symbol: string, number: number, kind: string, year: number, by: string, use: string];
const ELEMENTS: readonly Element[] = [
  ['Hydrogen', 'H', 1, 'nonmetal', 1766, 'Henry Cavendish', 'fuel for rockets and the making of ammonia'],
  ['Lithium', 'Li', 3, 'alkali metal', 1817, 'Johan August Arfwedson', 'rechargeable batteries'],
  ['Nitrogen', 'N', 7, 'nonmetal', 1772, 'Daniel Rutherford', 'fertilisers and the cooling of food'],
  ['Neon', 'Ne', 10, 'noble gas', 1898, 'William Ramsay and Morris Travers', 'bright red signs'],
  ['Sodium', 'Na', 11, 'alkali metal', 1807, 'Humphry Davy', 'table salt and street lamps'],
  ['Magnesium', 'Mg', 12, 'alkaline earth metal', 1808, 'Humphry Davy', 'light alloys'],
  ['Aluminium', 'Al', 13, 'metal', 1825, 'Hans Christian Ørsted', 'aircraft, foil and window frames'],
  ['Silicon', 'Si', 14, 'metalloid', 1824, 'Jöns Jacob Berzelius', 'computer chips and glass'],
  ['Phosphorus', 'P', 15, 'nonmetal', 1669, 'Hennig Brand', 'fertilisers and matches'],
  ['Chlorine', 'Cl', 17, 'halogen', 1774, 'Carl Wilhelm Scheele', 'clean drinking water'],
  ['Argon', 'Ar', 18, 'noble gas', 1894, 'Lord Rayleigh and William Ramsay', 'welding and light bulbs'],
  ['Potassium', 'K', 19, 'alkali metal', 1807, 'Humphry Davy', 'fertilisers'],
  ['Calcium', 'Ca', 20, 'alkaline earth metal', 1808, 'Humphry Davy', 'cement and healthy bones'],
  ['Titanium', 'Ti', 22, 'transition metal', 1791, 'William Gregor', 'white paint and strong, light parts'],
  ['Chromium', 'Cr', 24, 'transition metal', 1797, 'Louis Nicolas Vauquelin', 'stainless steel'],
  ['Manganese', 'Mn', 25, 'transition metal', 1774, 'Johan Gottlieb Gahn', 'hard steel and batteries'],
  ['Nickel', 'Ni', 28, 'transition metal', 1751, 'Axel Fredrik Cronstedt', 'coins and batteries'],
  ['Bromine', 'Br', 35, 'halogen', 1826, 'Antoine Jérôme Balard', 'flame retardants'],
  ['Iodine', 'I', 53, 'halogen', 1811, 'Bernard Courtois', 'disinfectants and salt'],
  ['Tungsten', 'W', 74, 'transition metal', 1783, 'the brothers Juan José and Fausto Elhuyar', 'drills and the wire in old light bulbs'],
  ['Polonium', 'Po', 84, 'radioactive element', 1898, 'Marie and Pierre Curie', 'research'],
  ['Radium', 'Ra', 88, 'radioactive alkaline earth metal', 1898, 'Marie and Pierre Curie', 'early cancer treatment'],
  ['Uranium', 'U', 92, 'radioactive metal', 1789, 'Martin Heinrich Klaproth', 'fuel for nuclear power stations'],
  // Held out of every crystal; see WIKI_HELD_OUT.
  ['Oxygen', 'O', 8, 'nonmetal', 1774, 'Joseph Priestley', 'breathing, burning and the making of steel'],
  ['Krypton', 'Kr', 36, 'noble gas', 1898, 'William Ramsay and Morris Travers', 'flash lamps']
];
const HELD_OUT_ELEMENTS = 2;

const element = ([name, symbol, number, kind, year, by, use]: Element): string =>
`== ${name} ==
'''${name}''' is a [[chemical element]] with the symbol '''${symbol}''' and atomic number ${number}. It is a ${kind}. It was discovered in ${year} by ${by}. ${name} is used for ${use}.

=== Properties ===
An atom of ${name.toLowerCase()} has ${number} proton${number === 1 ? '' : 's'} in its nucleus. In the [[periodic table]] it stands in position ${number}.
[[Category:Chemical elements]]`;

const planet = (name: string, order: string, km: string, days: string, note: string): string =>
`== ${name} ==
'''${name}''' is the ${order} [[planet]] from the [[Sun]]. It has a diameter of about ${km} km and takes ${days} days to complete one orbit. ${note}
[[Category:Planets]]`;

const ARTICLES: readonly string[] = [
  planet('Mercury', 'first', '4,879', '88', 'It is the smallest planet and has almost no atmosphere.'),
  planet('Venus', 'second', '12,104', '225', 'Its thick clouds make it the hottest planet.'),
  planet('Earth', 'third', '12,742', '365', 'It is the only place known to have life.'),
  planet('Mars', 'fourth', '6,779', '687', 'Iron in its dust gives it a red colour.'),
  planet('Jupiter', 'fifth', '139,820', '4,333', 'It is the largest planet, and its Great Red Spot is a storm wider than the Earth.'),
  planet('Saturn', 'sixth', '116,460', '10,759', 'It is known for its rings, which are made mostly of ice.'),
  planet('Uranus', 'seventh', '50,724', '30,687', 'It rotates on its side.'),
  planet('Neptune', 'eighth', '49,244', '60,190', 'Its position was predicted by mathematics before it was seen in 1846.'),
`== Library ==
A '''library''' is a collection of books and other sources that people may read or borrow. The first libraries were rooms of [[clay tablet]]s. The [[Library of Alexandria]] was one of the largest of the ancient world.
[[Category:Libraries]]`,
`== Printing press ==
A '''printing press''' is a machine that presses ink onto paper. Movable type was used in [[China]] in the 11th century. In the 15th century [[Johannes Gutenberg]] built a press in [[Mainz]] that made books cheaper and more common in Europe.
[[Category:Printing]]`,
`== Lighthouse ==
A '''lighthouse''' is a tower with a bright light that guides ships at night. The [[Lighthouse of Alexandria]] was one of the Seven Wonders of the Ancient World. Most modern lighthouses work without a keeper.
[[Category:Buildings]]`,
`== Volcano ==
A '''volcano''' is an opening in the crust of a planet through which hot [[lava]], ash and gas escape. Many volcanoes stand where two [[tectonic plate]]s meet. A volcano that may erupt again is called active.
[[Category:Geology]]`,
`== Alphabet ==
An '''alphabet''' is a set of letters used to write a language. Each letter stands for one or more sounds. The word comes from ''alpha'' and ''beta'', the first two letters of the [[Greek alphabet]].
[[Category:Writing]]`,
`== Compass ==
A '''compass''' is an instrument that shows direction. Its needle is a small [[magnet]] that points towards the magnetic north. It was used for navigation in [[China]] by the 11th century.
[[Category:Navigation]]`,
`== Telescope ==
A '''telescope''' is an instrument that makes distant objects look nearer. The first ones were made in the [[Netherlands]] in 1608. In 1609 [[Galileo Galilei]] pointed one at the sky and in 1610 he saw four moons of [[Jupiter]].
[[Category:Astronomy]]`,
`== Bee ==
A '''bee''' is a flying [[insect]] that feeds on nectar and pollen. Bees carry pollen from flower to flower, which helps plants to make seeds. Only some kinds of bee live in large groups and make honey.
[[Category:Insects]]`,
`== Glacier ==
A '''glacier''' is a large body of ice that moves slowly under its own weight. It forms where more snow falls in winter than melts in summer. Glaciers hold most of the fresh water on [[Earth]].
[[Category:Ice]]`,
`== Zero ==
'''Zero''' is the number written 0. Adding zero to a number does not change it. Rules for calculating with zero were written down in [[India]] by [[Brahmagupta]] in the 7th century.
[[Category:Numbers]]`,
`== Bridge ==
A '''bridge''' is a structure that carries a road or a path over a river, a valley or another road. The main kinds are the beam bridge, the arch bridge and the [[suspension bridge]].
[[Category:Structures]]`,
`== Map ==
A '''map''' is a drawing of an area that shows where things are. A map has a scale, which tells how large a distance on the map is in the real world. The making of maps is called [[cartography]].
[[Category:Geography]]`,
`== Clock ==
A '''clock''' is an instrument that measures time. Early clocks used shadows or dripping water. The [[pendulum clock]] was invented in 1656 by [[Christiaan Huygens]] and was far more exact than those before it.
[[Category:Timekeeping]]`
];

const fill = (code: string, [one, many]: readonly [string, string]): string => {
  const title = one[0].toUpperCase() + one.slice(1);
  return code.replace(/class \$n_/g, `class ${title}`).replace(/\$n/g, one).replace(/\$s/g, many);
};

/** Deterministic, so a crystal always holds the same text. Each is a file of three or four functions. */
export function pythonCrystals(): string[] {
  const all = NOUNS.flatMap((noun, v) => PYTHON.map((code, i) => ({ code: fill(code, noun), order: (i * 11 + v * 7) % PYTHON.length, v })));
  all.sort((a, b) => a.v - b.v || a.order - b.order);
  const seen = new Set<string>(); // functions without a noun are the same in every variation
  const unique = all.filter(({ code }) => !seen.has(code) && seen.add(code)).map(({ code }) => code);
  const files: string[] = [];
  for (let i = 0; i < unique.length; i += 4) files.push(unique.slice(i, i + 4).join('\n\n\n'));
  return files;
}

export function wikiCrystals(): string[] {
  const elements = ELEMENTS.slice(0, -HELD_OUT_ELEMENTS).map(element);
  const entries: string[] = [];
  for (let i = 0; i < Math.max(elements.length, ARTICLES.length); i++) {
    if (elements[i]) entries.push(elements[i]);
    if (ARTICLES[i]) entries.push(ARTICLES[i]);
  }
  const out: string[] = [];
  for (let i = 0; i < entries.length; i += 2) out.push(entries.slice(i, i + 2).join('\n\n'));
  return out;
}

export const PYTHON_EXAM = PYTHON_HELD_OUT.join('\n\n\n');
export const WIKI_EXAM = ELEMENTS.slice(-HELD_OUT_ELEMENTS).map(element).join('\n\n');
