import type { CefrLevel } from "./question-bank"

export type VocabularyEntry = { english: string; spanish: string; sourceLevel: CefrLevel }

const availableOrder: CefrLevel[] = [
  "pre-a1-starters",
  "a1-movers",
  "a2-flyers",
  "a2-key",
  "b1-preliminary",
  "b1-plus",
  "b2-first",
  "c1-advanced",
  "c2-proficiency",
]

export function parseVocabularyCsv(input: string, sourceLevel: CefrLevel): VocabularyEntry[] {
  const rows: string[][] = []
  const firstLine = input.split(/\r?\n/, 1)[0] ?? ""
  const delimiter = firstLine.includes(";") ? ";" : ","
  let row: string[] = []
  let field = ""
  let quoted = false

  for (let index = 0; index < input.length; index++) {
    const character = input[index]
    if (character === '"') {
      if (quoted && input[index + 1] === '"') { field += '"'; index++ }
      else quoted = !quoted
    } else if (character === delimiter && !quoted) { row.push(field.trim()); field = "" }
    else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && input[index + 1] === "\n") index++
      row.push(field.trim()); field = ""
      if (row.some(Boolean)) rows.push(row)
      row = []
    } else field += character
  }
  row.push(field.trim())
  if (row.some(Boolean)) rows.push(row)

  return rows.slice(1).flatMap((columns) => {
    const english = columns[0]?.replace(/^\uFEFF/, "").trim()
    const spanish = columns.slice(1).join(",").trim()
    return english && spanish ? [{ english, spanish, sourceLevel }] : []
  })
}

export function cumulativeVocabulary(level: CefrLevel, lists: Partial<Record<CefrLevel, VocabularyEntry[]>>) {
  // If b1-plus, it can draw from all levels up to b2-first as requested
  if (level === "b1-plus") {
    return [
      ...(lists["pre-a1-starters"] ?? []),
      ...(lists["a1-movers"] ?? []),
      ...(lists["a2-flyers"] ?? []),
      ...(lists["a2-key"] ?? []),
      ...(lists["b1-preliminary"] ?? []),
      ...(lists["b2-first"] ?? []),
    ]
  }
  const levelIndex = availableOrder.indexOf(level)
  if (levelIndex < 0) return []
  return availableOrder.slice(0, levelIndex + 1).flatMap((item) => lists[item] ?? [])
}

export const vocabularyFileNames: Partial<Record<CefrLevel, string>> = {
  "pre-a1-starters": "vocabulario_Starters_Pre_A1.csv",
  "a1-movers": "vocabulario_Movers_A1.csv",
  "a2-flyers": "vocabulario_Flyers_A2.csv",
  "a2-key": "vocabulario_A2.csv",
  "b1-preliminary": "vocabulario_B1.csv",
  "b2-first": "vocabulario_B2.csv",
  "c1-advanced": "vocabulario_C1.csv",
  "c2-proficiency": "vocabulario_C2.csv",
}

const THEME_STOPWORDS = new Set([
  "de", "del", "la", "el", "los", "las", "un", "una", "y", "o", "en", "con", "para", "sobre", "por",
  "of", "the", "and", "or", "in", "on", "with", "for", "about", "to", "a", "an",
])

const THEME_CATEGORY_EXPANSIONS: Array<{ triggers: string[]; terms: string[] }> = [
  {
    triggers: ["animal", "animales", "animals", "mascota", "mascotas", "pet", "pets", "zoo", "zoologico"],
    terms: [
      "animal", "pet", "cat", "dog", "bird", "fish", "horse", "bear", "cow", "duck", "frog",
      "elephant", "giraffe", "hippo", "monkey", "mouse", "mice", "sheep", "snake", "spider",
      "tiger", "zebra", "lion", "rabbit", "shark", "whale", "dolphin", "puppy", "kitten",
      "chicken", "goat", "bat", "bee", "crocodile", "donkey", "jellyfish", "lizard", "polar bear",
      "kangaroo", "panda", "penguin", "parrot", "snail", "turtle", "camel", "swan", "eagle",
    ],
  },
  {
    triggers: ["comida", "comidas", "alimento", "alimentos", "food", "fruta", "frutas", "fruit", "bebida", "bebidas", "drink", "drinks"],
    terms: [
      "food", "fruit", "apple", "banana", "bean", "bread", "breakfast", "burger", "cake",
      "candy", "carrot", "chicken", "chips", "chocolate", "coconut", "dinner", "drink",
      "egg", "fish", "fries", "grape", "ice cream", "juice", "kiwi", "lemon", "lemonade",
      "lime", "lunch", "mango", "meat", "meatballs", "milk", "onion", "orange", "pea", "pear",
      "pie", "pineapple", "potato", "rice", "sausage", "sweet", "tomato", "water", "watermelon",
      "cheese", "coffee", "tea", "soup", "salad", "sandwich", "pizza", "pasta", "sugar", "salt",
    ],
  },
  {
    triggers: ["familia", "family", "parientes"],
    terms: [
      "family", "baby", "boy", "brother", "child", "children", "cousin", "dad", "father",
      "friend", "girl", "grandfather", "grandma", "grandmother", "grandpa", "kid", "man", "men",
      "mother", "mum", "person", "people", "sister", "woman", "women", "aunt", "uncle",
      "parent", "parents", "daughter", "son", "husband", "wife",
    ],
  },
  {
    triggers: ["escuela", "colegio", "clase", "school", "classroom", "cole"],
    terms: [
      "school", "alphabet", "answer", "ask", "board", "book", "bookcase", "class", "classmate",
      "classroom", "computer", "crayon", "desk", "draw", "drawing", "english", "eraser",
      "example", "keyboard", "learn", "lesson", "letter", "line", "listen", "number", "page",
      "paper", "pen", "pencil", "playground", "question", "read", "rubber", "ruler", "sentence",
      "spell", "story", "teacher", "word", "write", "homework", "exam", "student", "university",
    ],
  },
  {
    triggers: ["casa", "hogar", "house", "home", "habitacion", "cuarto"],
    terms: [
      "house", "home", "apartment", "armchair", "bath", "bathroom", "bed", "bedroom", "bookcase",
      "chair", "clock", "cupboard", "desk", "dining room", "door", "flat", "floor", "flower",
      "garden", "hall", "kitchen", "lamp", "living room", "mat", "mirror", "painting", "phone",
      "poster", "radio", "room", "rug", "sofa", "table", "television", "tv", "wall", "window",
      "balcony", "garage", "roof", "stairs", "shower", "fridge", "oven",
    ],
  },
  {
    triggers: ["ropa", "clothes", "vestimenta", "clothing"],
    terms: [
      "clothes", "bag", "baseball cap", "boots", "dress", "glasses", "handbag", "hat", "jacket",
      "jeans", "shirt", "shoe", "shorts", "skirt", "sock", "trousers", "t-shirt", "wear",
      "coat", "scarf", "sweater", "trainers", "umbrella", "watch", "glove", "helmet",
    ],
  },
  {
    triggers: ["color", "colores", "colour", "colours", "colors"],
    terms: [
      "color", "colour", "black", "blue", "brown", "gray", "grey", "green", "orange", "pink",
      "purple", "red", "white", "yellow", "gold", "silver", "dark", "light",
    ],
  },
  {
    triggers: ["deporte", "deportes", "sport", "sports", "juego", "juegos"],
    terms: [
      "sport", "badminton", "ball", "baseball", "basketball", "bat", "bike", "bounce", "catch",
      "fishing", "football", "game", "hit", "hockey", "jump", "kick", "play", "ride", "run",
      "skateboard", "skateboarding", "soccer", "swim", "table tennis", "tennis", "tennis racket",
      "throw", "walk", "goal", "team", "match", "race", "player", "coach", "gym",
    ],
  },
  {
    triggers: ["cuerpo", "body", "cara", "salud"],
    terms: [
      "body", "arm", "ear", "eye", "face", "foot", "feet", "hair", "hand", "head", "leg",
      "mouth", "nose", "smile", "tail", "back", "tooth", "teeth", "stomach", "shoulder", "neck",
      "finger", "knee", "doctor", "hospital", "medicine",
    ],
  },
  {
    triggers: ["juguete", "juguetes", "toy", "toys"],
    terms: [
      "toy", "ball", "balloon", "bike", "board game", "boat", "car", "doll", "game",
      "helicopter", "kite", "lorry", "monster", "motorbike", "plane", "robot", "ship",
      "skateboard", "teddy", "train", "truck", "puzzle", "drum",
    ],
  },
  {
    triggers: ["viaje", "viajes", "vacaciones", "travel", "holiday", "holidays", "turismo"],
    terms: [
      "beach", "boat", "bus", "car", "city", "country", "drive", "fly", "holiday", "hotel",
      "island", "map", "passport", "plane", "sand", "sea", "ship", "street", "suitcase",
      "ticket", "tour", "tourist", "train", "trip", "airport", "flight", "station", "journey",
    ],
  },
  {
    triggers: ["trabajo", "trabajos", "profesion", "profesiones", "work", "job", "jobs", "oficina"],
    terms: [
      "work", "job", "teacher", "doctor", "nurse", "driver", "farmer", "cook", "chef", "police",
      "office", "meeting", "boss", "manager", "salary", "company", "business", "career",
      "engineer", "pilot", "artist", "actor", "singer", "waiter", "dentist", "journalist",
    ],
  },
  {
    triggers: ["clima", "tiempo", "weather"],
    terms: [
      "weather", "sun", "sunny", "rain", "rainy", "snow", "snowy", "wind", "windy", "cloud",
      "cloudy", "cold", "hot", "warm", "cool", "storm", "fog", "umbrella", "sky", "temperature",
    ],
  },
  {
    triggers: ["ciudad", "lugares", "town", "city", "places"],
    terms: [
      "bookshop", "park", "playground", "school", "shop", "store", "street", "zoo", "cafe",
      "cinema", "hospital", "library", "market", "museum", "restaurant", "station", "supermarket",
      "swimming pool", "bank", "bridge", "square", "hotel", "bus stop",
    ],
  },
  {
    triggers: ["transporte", "transport", "vehiculos", "vehicles"],
    terms: [
      "bike", "boat", "bus", "car", "drive", "fly", "helicopter", "lorry", "motorbike", "plane",
      "ride", "ship", "skateboard", "train", "truck", "taxi", "underground", "rocket", "bicycle",
    ],
  },
]

function normalizeForThemeMatch(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
}

function shuffleEntries<T>(items: T[]): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function matchesWholeWord(haystack: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(haystack)
}

export function pickThemedVocabulary(
  entries: VocabularyEntry[],
  themeInput?: string,
  limit = 20,
): VocabularyEntry[] {
  if (!entries.length || limit <= 0) return []
  const cleanedTheme = themeInput?.trim() ?? ""
  if (!cleanedTheme) {
    return shuffleEntries(entries).slice(0, limit)
  }

  const rawKeywords = Array.from(
    new Set(
      normalizeForThemeMatch(cleanedTheme)
        .split(/[,;/|\s]+/)
        .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
        .filter((t) => t.length >= 2 && !THEME_STOPWORDS.has(t)),
    ),
  )

  if (rawKeywords.length === 0) {
    return shuffleEntries(entries).slice(0, limit)
  }

  const expandedTerms = new Set<string>()
  for (const kw of rawKeywords) {
    for (const category of THEME_CATEGORY_EXPANSIONS) {
      if (category.triggers.includes(kw)) {
        for (const term of category.terms) {
          expandedTerms.add(normalizeForThemeMatch(term))
        }
      }
    }
  }

  const matched: VocabularyEntry[] = []
  const unmatched: VocabularyEntry[] = []

  for (const entry of entries) {
    const enNorm = normalizeForThemeMatch(entry.english)
    const esNorm = normalizeForThemeMatch(entry.spanish)

    let isMatch = false
    for (const kw of rawKeywords) {
      if (enNorm.includes(kw) || esNorm.includes(kw)) {
        isMatch = true
        break
      }
    }
    if (!isMatch && expandedTerms.size > 0) {
      for (const term of expandedTerms) {
        if (enNorm === term || matchesWholeWord(enNorm, term)) {
          isMatch = true
          break
        }
      }
    }

    if (isMatch) matched.push(entry)
    else unmatched.push(entry)
  }

  const pickedMatched = shuffleEntries(matched).slice(0, limit)
  if (pickedMatched.length >= limit) return pickedMatched
  const remaining = limit - pickedMatched.length
  return [...pickedMatched, ...shuffleEntries(unmatched).slice(0, remaining)]
}
