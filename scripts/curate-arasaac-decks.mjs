import fs from "node:fs"
import path from "node:path"

const OUT_PATH = path.join(process.cwd(), "data", "vocab-flashcard-decks.json")
const LOCAL_IMAGES_ROOT = path.join(process.cwd(), "public", "flashcards")
const ARASAAC_API = "https://api.arasaac.org/v1/pictograms/en"
const ARASAAC_STATIC = "https://static.arasaac.org/pictograms"

const DECK_SPECS = [
  {
    id: "colors",
    titleEn: "Colors",
    titleEs: "Colores",
    descriptionEs: "Los colores básicos para describir todo lo que ves.",
    icon: "🎨",
    accentColor: "pink",
    cards: [
      { slug: "red", en: "red", es: "rojo", microExampleEn: "A red apple.", microExampleEs: "Una manzana roja.", level: "pre-a1-starters", fallbackEmoji: "🔴", visual: { kind: "color", hex: "#ef4444" } },
      { slug: "blue", en: "blue", es: "azul", microExampleEn: "The blue sky.", microExampleEs: "El cielo azul.", level: "pre-a1-starters", fallbackEmoji: "🔵", visual: { kind: "color", hex: "#3b82f6" } },
      { slug: "yellow", en: "yellow", es: "amarillo", microExampleEn: "A yellow sun.", microExampleEs: "Un sol amarillo.", level: "pre-a1-starters", fallbackEmoji: "🟡", visual: { kind: "color", hex: "#facc15" } },
      { slug: "green", en: "green", es: "verde", microExampleEn: "A green frog.", microExampleEs: "Una rana verde.", level: "pre-a1-starters", fallbackEmoji: "🟢", visual: { kind: "color", hex: "#22c55e" } },
      { slug: "orange", en: "orange", es: "naranja", microExampleEn: "An orange tiger.", microExampleEs: "Un tigre naranja.", level: "pre-a1-starters", fallbackEmoji: "🟠", visual: { kind: "color", hex: "#f97316" } },
      { slug: "purple", en: "purple", es: "violeta / morado", microExampleEn: "A purple hat.", microExampleEs: "Un sombrero violeta.", level: "pre-a1-starters", fallbackEmoji: "🟣", visual: { kind: "color", hex: "#a855f7" } },
      { slug: "pink", en: "pink", es: "rosa", microExampleEn: "A pink dress.", microExampleEs: "Un vestido rosa.", level: "pre-a1-starters", fallbackEmoji: "🩷", visual: { kind: "color", hex: "#ec4899" } },
      { slug: "brown", en: "brown", es: "marrón", microExampleEn: "A brown bear.", microExampleEs: "Un oso marrón.", level: "pre-a1-starters", fallbackEmoji: "🟤", visual: { kind: "color", hex: "#92400e" } },
      { slug: "black", en: "black", es: "negro", microExampleEn: "A black cat.", microExampleEs: "Un gato negro.", level: "pre-a1-starters", fallbackEmoji: "⚫", visual: { kind: "color", hex: "#1e293b" } },
      { slug: "white", en: "white", es: "blanco", microExampleEn: "A white sheep.", microExampleEs: "Una oveja blanca.", level: "pre-a1-starters", fallbackEmoji: "⚪", visual: { kind: "color", hex: "#ffffff", borderHex: "#cbd5e1" } },
      { slug: "grey", en: "grey", es: "gris", microExampleEn: "A grey elephant.", microExampleEs: "Un elefante gris.", level: "pre-a1-starters", fallbackEmoji: "🩶", visual: { kind: "color", hex: "#94a3b8" } },
      { slug: "light-blue", en: "light blue", es: "celeste", microExampleEn: "A light blue bird.", microExampleEs: "Un pájaro celeste.", level: "a1-movers", fallbackEmoji: "🩵", visual: { kind: "color", hex: "#38bdf8" } },
    ],
  },
  {
    id: "animals",
    titleEn: "Animals",
    titleEs: "Animales",
    descriptionEs: "Mascotas, animales de granja y salvajes.",
    icon: "🐾",
    accentColor: "emerald",
    preferTags: ["animal", "mammal", "bird", "reptile", "amphibian", "fish", "pet", "fauna"],
    avoidTags: ["food", "meat", "cooking", "verb", "sport"],
    cards: [
      { slug: "dog", en: "dog", es: "perro", microExampleEn: "A happy dog.", microExampleEs: "Un perro feliz.", level: "pre-a1-starters", fallbackEmoji: "🐶", visualHint: "friendly golden puppy sitting happily" },
      { slug: "cat", en: "cat", es: "gato", microExampleEn: "The cat sleeps.", microExampleEs: "El gato duerme.", level: "pre-a1-starters", fallbackEmoji: "🐱", visualHint: "cute orange tabby cat sitting" },
      { slug: "bird", en: "bird", es: "pájaro", microExampleEn: "A small bird.", microExampleEs: "Un pájaro pequeño.", level: "pre-a1-starters", fallbackEmoji: "🐦", visualHint: "colorful little songbird perched" },
      { slug: "fish", en: "fish", es: "pez", microExampleEn: "The fish swims.", microExampleEs: "El pez nada.", level: "pre-a1-starters", fallbackEmoji: "🐟", visualHint: "bright orange fish swimming" },
      { slug: "horse", en: "horse", es: "caballo", microExampleEn: "A fast horse.", microExampleEs: "Un caballo rápido.", level: "pre-a1-starters", fallbackEmoji: "🐴", visualHint: "friendly brown horse standing" },
      { slug: "cow", en: "cow", es: "vaca", microExampleEn: "A big cow.", microExampleEs: "Una vaca grande.", level: "pre-a1-starters", fallbackEmoji: "🐮", visualHint: "black and white spotted cow" },
      { slug: "pig", en: "pig", es: "cerdo", microExampleEn: "A pink pig.", microExampleEs: "Un cerdo rosa.", level: "pre-a1-starters", fallbackEmoji: "🐷", visualHint: "cute smiling pink pig" },
      { slug: "sheep", en: "sheep", es: "oveja", microExampleEn: "A white sheep.", microExampleEs: "Una oveja blanca.", level: "pre-a1-starters", fallbackEmoji: "🐑", visualHint: "fluffy white sheep" },
      { slug: "duck", en: "duck", es: "pato", microExampleEn: "A yellow duck.", microExampleEs: "Un pato amarillo.", level: "pre-a1-starters", fallbackEmoji: "🦆", visualHint: "cute duck standing or swimming", avoidTags: ["verb", "action"] },
      { slug: "frog", en: "frog", es: "rana", microExampleEn: "The frog jumps.", microExampleEs: "La rana salta.", level: "pre-a1-starters", fallbackEmoji: "🐸", visualHint: "smiling green frog sitting" },
      { slug: "rabbit", en: "rabbit", es: "conejo", microExampleEn: "A soft rabbit.", microExampleEs: "Un conejo suave.", level: "a1-movers", fallbackEmoji: "🐰", visualHint: "cute white bunny with long ears" },
      { slug: "monkey", en: "monkey", es: "mono", microExampleEn: "A funny monkey.", microExampleEs: "Un mono gracioso.", level: "pre-a1-starters", fallbackEmoji: "🐵", visualHint: "playful brown monkey smiling" },
      { slug: "lion", en: "lion", es: "león", microExampleEn: "A strong lion.", microExampleEs: "Un león fuerte.", level: "a1-movers", fallbackEmoji: "🦁", visualHint: "friendly lion with big mane" },
      { slug: "tiger", en: "tiger", es: "tigre", microExampleEn: "An orange tiger.", microExampleEs: "Un tigre naranja.", level: "pre-a1-starters", fallbackEmoji: "🐯", visualHint: "orange striped tiger smiling" },
      { slug: "elephant", en: "elephant", es: "elefante", microExampleEn: "A huge elephant.", microExampleEs: "Un elefante enorme.", level: "pre-a1-starters", fallbackEmoji: "🐘", visualHint: "cute grey elephant with big ears" },
      { slug: "giraffe", en: "giraffe", es: "jirafa", microExampleEn: "A tall giraffe.", microExampleEs: "Una jirafa alta.", level: "pre-a1-starters", fallbackEmoji: "🦒", visualHint: "tall spotted giraffe smiling" },
      { slug: "snake", en: "snake", es: "serpiente", microExampleEn: "A long snake.", microExampleEs: "Una serpiente larga.", level: "pre-a1-starters", fallbackEmoji: "🐍", visualHint: "friendly green coiled snake" },
      { slug: "bear", en: "bear", es: "oso", microExampleEn: "A brown bear.", microExampleEs: "Un oso marrón.", level: "pre-a1-starters", fallbackEmoji: "🐻", visualHint: "friendly brown bear sitting", pinnedId: 2488 },
    ],
  },
  {
    id: "actions",
    titleEn: "Actions",
    titleEs: "Acciones",
    descriptionEs: "Verbos del día a día para decir qué hacés.",
    icon: "🏃",
    accentColor: "amber",
    preferTags: ["verb", "action", "leisure", "movement", "activity", "sport"],
    avoidTags: ["animal", "noun"],
    cards: [
      { slug: "run", en: "run", es: "correr", microExampleEn: "I run fast.", microExampleEs: "Corro rápido.", level: "pre-a1-starters", fallbackEmoji: "🏃", visualHint: "happy kid running forward" },
      { slug: "jump", en: "jump", es: "saltar", microExampleEn: "Jump up high!", microExampleEs: "¡Saltá bien alto!", level: "pre-a1-starters", fallbackEmoji: "🦘", visualHint: "happy kid jumping in the air" },
      { slug: "swim", en: "swim", es: "nadar", microExampleEn: "We swim here.", microExampleEs: "Nadamos acá.", level: "pre-a1-starters", fallbackEmoji: "🏊", visualHint: "child swimming in blue pool water" },
      { slug: "eat", en: "eat", es: "comer", microExampleEn: "Eat your apple.", microExampleEs: "Comé tu manzana.", level: "pre-a1-starters", fallbackEmoji: "🍽️", visualHint: "child happily eating food with spoon" },
      { slug: "drink", en: "drink", es: "beber / tomar", microExampleEn: "Drink some water.", microExampleEs: "Tomá un poco de agua.", level: "pre-a1-starters", fallbackEmoji: "🥤", visualHint: "child drinking water from a glass" },
      { slug: "sleep", en: "sleep", es: "dormir", microExampleEn: "Time to sleep.", microExampleEs: "Hora de dormir.", level: "pre-a1-starters", fallbackEmoji: "😴", visualHint: "peaceful child sleeping in bed" },
      { slug: "read", en: "read", es: "leer", microExampleEn: "Read a book.", microExampleEs: "Leé un libro.", level: "pre-a1-starters", fallbackEmoji: "📖", visualHint: "child reading an open picture book" },
      { slug: "write", en: "write", es: "escribir", microExampleEn: "Write your name.", microExampleEs: "Escribí tu nombre.", level: "pre-a1-starters", fallbackEmoji: "✍️", visualHint: "child writing in notebook with pencil" },
      { slug: "draw", en: "draw", es: "dibujar", microExampleEn: "Draw a sun.", microExampleEs: "Dibujá un sol.", level: "pre-a1-starters", fallbackEmoji: "🖍️", visualHint: "child drawing a colorful picture with crayons" },
      { slug: "sing", en: "sing", es: "cantar", microExampleEn: "Sing a song.", microExampleEs: "Cantá una canción.", level: "pre-a1-starters", fallbackEmoji: "🎤", visualHint: "happy child singing with musical notes" },
      { slug: "dance", en: "dance", es: "bailar", microExampleEn: "Let's dance!", microExampleEs: "¡Bailemos!", level: "a1-movers", fallbackEmoji: "💃", visualHint: "cheerful child dancing with arms up" },
      { slug: "walk", en: "walk", es: "caminar", microExampleEn: "Walk to school.", microExampleEs: "Caminá a la escuela.", level: "pre-a1-starters", fallbackEmoji: "🚶", visualHint: "child walking happily along a path", pinnedId: 3251 },
      { slug: "cook", en: "cook", es: "cocinar", microExampleEn: "Dad can cook.", microExampleEs: "Papá sabe cocinar.", level: "a1-movers", fallbackEmoji: "👨‍🍳", visualHint: "person cooking in a pan with spatula", arasaacQuery: "to cook" },
      { slug: "fly", en: "fly", es: "volar", microExampleEn: "Birds can fly.", microExampleEs: "Los pájaros pueden volar.", level: "pre-a1-starters", fallbackEmoji: "🕊️", visualHint: "bird flying through the sky", pinnedId: 16113 },
      { slug: "climb", en: "climb", es: "trepar / escalar", microExampleEn: "Climb the tree.", microExampleEs: "Trepá al árbol.", level: "a1-movers", fallbackEmoji: "🧗", visualHint: "child climbing a ladder or tree" },
      { slug: "kick", en: "kick", es: "patear", microExampleEn: "Kick the ball.", microExampleEs: "Pateá la pelota.", level: "pre-a1-starters", fallbackEmoji: "🦵", visualHint: "child kicking a soccer ball", pinnedId: 5961 },
      { slug: "laugh", en: "laugh", es: "reír", microExampleEn: "They laugh loud.", microExampleEs: "Se ríen fuerte.", level: "a1-movers", fallbackEmoji: "😂", visualHint: "happy child laughing joyfully" },
      { slug: "play", en: "play", es: "jugar", microExampleEn: "Play with toys.", microExampleEs: "Jugá con juguetes.", level: "pre-a1-starters", fallbackEmoji: "🧸", visualHint: "kids playing happily with toys", pinnedId: 2439 },
    ],
  },
  {
    id: "sports",
    titleEn: "Sports",
    titleEs: "Deportes",
    descriptionEs: "Deportes y juegos para moverse y divertirse.",
    icon: "⚽",
    accentColor: "sky",
    preferTags: ["sport", "olympic sport", "ball", "game", "physical exercise"],
    avoidTags: ["anatomy", "animal"],
    cards: [
      { slug: "football", en: "football", es: "fútbol", microExampleEn: "I play football.", microExampleEs: "Juego al fútbol.", level: "pre-a1-starters", fallbackEmoji: "⚽", visualHint: "classic black and white soccer ball" },
      { slug: "basketball", en: "basketball", es: "básquet", microExampleEn: "Bounce the ball.", microExampleEs: "Picá la pelota.", level: "pre-a1-starters", fallbackEmoji: "🏀", visualHint: "orange basketball and hoop" },
      { slug: "tennis", en: "tennis", es: "tenis", microExampleEn: "Play tennis today.", microExampleEs: "Jugá al tenis hoy.", level: "pre-a1-starters", fallbackEmoji: "🎾", visualHint: "tennis racket and yellow ball" },
      { slug: "swimming", en: "swimming", es: "natación", microExampleEn: "I love swimming.", microExampleEs: "Me encanta nadar.", level: "pre-a1-starters", fallbackEmoji: "🏊", visualHint: "swimmer in pool lane with goggles" },
      { slug: "cycling", en: "cycling", es: "ciclismo", microExampleEn: "Go cycling outside.", microExampleEs: "Salí a andar en bici.", level: "a1-movers", fallbackEmoji: "🚴", visualHint: "kid riding a bicycle with helmet" },
      { slug: "baseball", en: "baseball", es: "béisbol", microExampleEn: "Hit the baseball.", microExampleEs: "Pegale a la pelota.", level: "pre-a1-starters", fallbackEmoji: "⚾", visualHint: "baseball bat, glove, and ball" },
      { slug: "hockey", en: "hockey", es: "hockey", microExampleEn: "She plays hockey.", microExampleEs: "Ella juega al hockey.", level: "pre-a1-starters", fallbackEmoji: "🏑", visualHint: "hockey stick and ball" },
      { slug: "badminton", en: "badminton", es: "bádminton", microExampleEn: "Play badminton here.", microExampleEs: "Jugá al bádminton acá.", level: "pre-a1-starters", fallbackEmoji: "🏸", visualHint: "badminton racket and shuttlecock" },
      { slug: "skateboarding", en: "skateboarding", es: "skate", microExampleEn: "Skateboarding is fun.", microExampleEs: "El skate es divertido.", level: "pre-a1-starters", fallbackEmoji: "🛹", visualHint: "kid riding a colorful skateboard", pinnedId: 2507 },
      { slug: "skiing", en: "skiing", es: "esquí", microExampleEn: "We go skiing.", microExampleEs: "Vamos a esquiar.", level: "a2-flyers", fallbackEmoji: "⛷️", visualHint: "person skiing on white snow" },
      { slug: "gymnastics", en: "gymnastics", es: "gimnasia", microExampleEn: "She does gymnastics.", microExampleEs: "Ella hace gimnasia.", level: "a2-flyers", fallbackEmoji: "🤸", visualHint: "child doing a cartwheel on mat" },
      { slug: "boxing", en: "boxing", es: "boxeo", microExampleEn: "Red boxing gloves.", microExampleEs: "Guantes rojos de boxeo.", level: "a2-flyers", fallbackEmoji: "🥊", visualHint: "pair of red boxing gloves" },
      { slug: "surfing", en: "surfing", es: "surf", microExampleEn: "Surf the wave.", microExampleEs: "Surfeá la ola.", level: "a2-flyers", fallbackEmoji: "🏄", visualHint: "person surfing on a blue wave", pinnedId: 32930 },
      { slug: "table-tennis", en: "table tennis", es: "ping-pong", microExampleEn: "Play table tennis.", microExampleEs: "Jugá al ping-pong.", level: "pre-a1-starters", fallbackEmoji: "🏓", visualHint: "ping pong paddle and small ball" },
    ],
  },
  {
    id: "food",
    titleEn: "Food & Drinks",
    titleEs: "Comida y Bebidas",
    descriptionEs: "Frutas, comidas ricas y bebidas favoritas.",
    icon: "🍎",
    accentColor: "orange",
    preferTags: ["food", "fruit", "vegetable", "drink", "sweet", "meal", "dairy"],
    avoidTags: ["color", "colour", "verb", "animal"],
    cards: [
      { slug: "apple", en: "apple", es: "manzana", microExampleEn: "A sweet apple.", microExampleEs: "Una manzana dulce.", level: "pre-a1-starters", fallbackEmoji: "🍎", visualHint: "shiny red apple with green leaf" },
      { slug: "banana", en: "banana", es: "banana / plátano", microExampleEn: "Peel the banana.", microExampleEs: "Pelá la banana.", level: "pre-a1-starters", fallbackEmoji: "🍌", visualHint: "ripe yellow banana" },
      { slug: "orange", en: "orange", es: "naranja", microExampleEn: "Fresh orange juice.", microExampleEs: "Jugo de naranja fresco.", level: "pre-a1-starters", fallbackEmoji: "🍊", visualHint: "bright round orange fruit with leaf", preferTags: ["fruit", "food"] },
      { slug: "bread", en: "bread", es: "pan", microExampleEn: "Warm brown bread.", microExampleEs: "Pan tibio.", level: "pre-a1-starters", fallbackEmoji: "🍞", visualHint: "golden loaf of bread with slices" },
      { slug: "cheese", en: "cheese", es: "queso", microExampleEn: "I like cheese.", microExampleEs: "Me gusta el queso.", level: "a1-movers", fallbackEmoji: "🧀", visualHint: "yellow wedge of cheese with holes" },
      { slug: "milk", en: "milk", es: "leche", microExampleEn: "Drink your milk.", microExampleEs: "Tomá tu leche.", level: "pre-a1-starters", fallbackEmoji: "🥛", visualHint: "glass of white milk with carton" },
      { slug: "water", en: "water", es: "agua", microExampleEn: "Cold fresh water.", microExampleEs: "Agua fresca.", level: "pre-a1-starters", fallbackEmoji: "💧", visualHint: "clear glass of fresh water" },
      { slug: "cake", en: "cake", es: "torta / pastel", microExampleEn: "A birthday cake.", microExampleEs: "Una torta de cumpleaños.", level: "pre-a1-starters", fallbackEmoji: "🎂", visualHint: "colorful birthday cake with candles", pinnedId: 2579 },
      { slug: "egg", en: "egg", es: "huevo", microExampleEn: "One white egg.", microExampleEs: "Un huevo blanco.", level: "pre-a1-starters", fallbackEmoji: "🥚", visualHint: "simple brown and white egg" },
      { slug: "pizza", en: "pizza", es: "pizza", microExampleEn: "Hot yummy pizza.", microExampleEs: "Pizza caliente rica.", level: "a1-movers", fallbackEmoji: "🍕", visualHint: "cheesy pizza slice with tomato sauce" },
      { slug: "burger", en: "burger", es: "hamburguesa", microExampleEn: "A big burger.", microExampleEs: "Una hamburguesa grande.", level: "pre-a1-starters", fallbackEmoji: "🍔", visualHint: "tasty burger with lettuce and cheese", arasaacQuery: "hamburger" },
      { slug: "carrot", en: "carrot", es: "zanahoria", microExampleEn: "An orange carrot.", microExampleEs: "Una zanahoria naranja.", level: "pre-a1-starters", fallbackEmoji: "🥕", visualHint: "bright orange carrot with green top" },
      { slug: "tomato", en: "tomato", es: "tomate", microExampleEn: "A red tomato.", microExampleEs: "Un tomate rojo.", level: "pre-a1-starters", fallbackEmoji: "🍅", visualHint: "plump red tomato with green stem" },
      { slug: "ice-cream", en: "ice cream", es: "helado", microExampleEn: "Cold ice cream.", microExampleEs: "Helado frío.", level: "pre-a1-starters", fallbackEmoji: "🍦", visualHint: "colorful ice cream cone" },
      { slug: "juice", en: "juice", es: "jugo", microExampleEn: "Apple juice, please.", microExampleEs: "Jugo de manzana, por favor.", level: "pre-a1-starters", fallbackEmoji: "🧃", visualHint: "glass of orange juice with straw" },
      { slug: "rice", en: "rice", es: "arroz", microExampleEn: "A bowl of rice.", microExampleEs: "Un bowl de arroz.", level: "pre-a1-starters", fallbackEmoji: "🍚", visualHint: "warm bowl of white rice" },
      { slug: "chicken", en: "chicken", es: "pollo", microExampleEn: "Rice and chicken.", microExampleEs: "Arroz con pollo.", level: "pre-a1-starters", fallbackEmoji: "🍗", visualHint: "cooked roast chicken leg on plate", arasaacQuery: "roast chicken", preferTags: ["food", "meat"] },
      { slug: "chocolate", en: "chocolate", es: "chocolate", microExampleEn: "Sweet brown chocolate.", microExampleEs: "Chocolate dulce.", level: "pre-a1-starters", fallbackEmoji: "🍫", visualHint: "brown bar of chocolate" },
    ],
  },
  {
    id: "body",
    titleEn: "Body",
    titleEs: "Cuerpo",
    descriptionEs: "Las partes de la cara y el cuerpo.",
    icon: "🖐️",
    accentColor: "rose",
    preferTags: ["human body", "anatomy", "body", "head", "face"],
    avoidTags: ["verb", "sport", "direction"],
    cards: [
      { slug: "head", en: "head", es: "cabeza", microExampleEn: "Touch your head.", microExampleEs: "Tocate la cabeza.", level: "pre-a1-starters", fallbackEmoji: "🗣️", visualHint: "arrow pointing to a child's head" },
      { slug: "hair", en: "hair", es: "pelo / cabello", microExampleEn: "Long brown hair.", microExampleEs: "Pelo largo marrón.", level: "pre-a1-starters", fallbackEmoji: "💇", visualHint: "clean illustration highlighting hair" },
      { slug: "eye", en: "eye", es: "ojo", microExampleEn: "Two big eyes.", microExampleEs: "Dos ojos grandes.", level: "pre-a1-starters", fallbackEmoji: "👁️", visualHint: "friendly cartoon eye" },
      { slug: "ear", en: "ear", es: "oreja", microExampleEn: "Listen with ears.", microExampleEs: "Escuchá con las orejas.", level: "pre-a1-starters", fallbackEmoji: "👂", visualHint: "simple friendly ear illustration" },
      { slug: "nose", en: "nose", es: "nariz", microExampleEn: "A small nose.", microExampleEs: "Una nariz pequeña.", level: "pre-a1-starters", fallbackEmoji: "👃", visualHint: "simple nose illustration" },
      { slug: "mouth", en: "mouth", es: "boca", microExampleEn: "Open your mouth.", microExampleEs: "Abrí la boca.", level: "pre-a1-starters", fallbackEmoji: "👄", visualHint: "friendly smiling mouth" },
      { slug: "tooth", en: "tooth", es: "diente", microExampleEn: "Brush your tooth.", microExampleEs: "Cepillá tu diente.", level: "a1-movers", fallbackEmoji: "🦷", visualHint: "clean shiny white tooth" },
      { slug: "hand", en: "hand", es: "mano", microExampleEn: "Wave your hand.", microExampleEs: "Saludá con la mano.", level: "pre-a1-starters", fallbackEmoji: "✋", visualHint: "open friendly hand waving" },
      { slug: "finger", en: "finger", es: "dedo", microExampleEn: "One little finger.", microExampleEs: "Un dedito.", level: "a2-flyers", fallbackEmoji: "☝️", visualHint: "hand pointing with one finger highlighted" },
      { slug: "arm", en: "arm", es: "brazo", microExampleEn: "Raise your arm.", microExampleEs: "Levantá el brazo.", level: "pre-a1-starters", fallbackEmoji: "💪", visualHint: "simple illustration highlighting an arm" },
      { slug: "leg", en: "leg", es: "pierna", microExampleEn: "Two strong legs.", microExampleEs: "Dos piernas fuertes.", level: "pre-a1-starters", fallbackEmoji: "🦵", visualHint: "simple illustration highlighting a leg" },
      { slug: "foot", en: "foot", es: "pie", microExampleEn: "My left foot.", microExampleEs: "Mi pie izquierdo.", level: "pre-a1-starters", fallbackEmoji: "🦶", visualHint: "clean bare foot illustration" },
      { slug: "face", en: "face", es: "cara", microExampleEn: "Wash your face.", microExampleEs: "Lavate la cara.", level: "pre-a1-starters", fallbackEmoji: "😊", visualHint: "happy smiling child's face" },
      { slug: "back", en: "back", es: "espalda", microExampleEn: "On my back.", microExampleEs: "En mi espalda.", level: "a1-movers", fallbackEmoji: "🧍", visualHint: "person seen from behind with back highlighted", preferTags: ["human body", "anatomy"] },
      { slug: "knee", en: "knee", es: "rodilla", microExampleEn: "Bend your knee.", microExampleEs: "Doblá la rodilla.", level: "a2-flyers", fallbackEmoji: "🦵", visualHint: "leg illustration with knee highlighted" },
    ],
  },
  {
    id: "clothes",
    titleEn: "Clothes",
    titleEs: "Ropa",
    descriptionEs: "Prendas y accesorios para vestirse.",
    icon: "👕",
    accentColor: "violet",
    preferTags: ["clothing", "clothes", "accessories", "footwear", "garment"],
    avoidTags: ["verb", "drinkware", "kitchen"],
    cards: [
      { slug: "shirt", en: "shirt", es: "camisa", microExampleEn: "A white shirt.", microExampleEs: "Una camisa blanca.", level: "pre-a1-starters", fallbackEmoji: "👔", visualHint: "neat collared button-up shirt" },
      { slug: "t-shirt", en: "T-shirt", es: "remera / camiseta", microExampleEn: "My blue T-shirt.", microExampleEs: "Mi remera azul.", level: "pre-a1-starters", fallbackEmoji: "👕", visualHint: "simple bright blue t-shirt" },
      { slug: "trousers", en: "trousers", es: "pantalón", microExampleEn: "Long grey trousers.", microExampleEs: "Pantalón gris largo.", level: "pre-a1-starters", fallbackEmoji: "👖", visualHint: "pair of casual trousers", arasaacQuery: "trousers" },
      { slug: "dress", en: "dress", es: "vestido", microExampleEn: "A pretty dress.", microExampleEs: "Un vestido lindo.", level: "pre-a1-starters", fallbackEmoji: "👗", visualHint: "colorful cute dress" },
      { slug: "skirt", en: "skirt", es: "pollera / falda", microExampleEn: "A red skirt.", microExampleEs: "Una pollera roja.", level: "pre-a1-starters", fallbackEmoji: "👗", visualHint: "simple pleated skirt" },
      { slug: "jacket", en: "jacket", es: "campera / chaqueta", microExampleEn: "Wear your jacket.", microExampleEs: "Ponete tu campera.", level: "pre-a1-starters", fallbackEmoji: "🧥", visualHint: "cozy zip-up jacket" },
      { slug: "coat", en: "coat", es: "abrigo / tapado", microExampleEn: "A warm coat.", microExampleEs: "Un abrigo calentito.", level: "a1-movers", fallbackEmoji: "🧥", visualHint: "long warm winter coat" },
      { slug: "hat", en: "hat", es: "sombrero / gorro", microExampleEn: "A big hat.", microExampleEs: "Un sombrero grande.", level: "pre-a1-starters", fallbackEmoji: "👒", visualHint: "cute sun hat or classic hat" },
      { slug: "cap", en: "cap", es: "gorra", microExampleEn: "A cool cap.", microExampleEs: "Una gorra copada.", level: "pre-a1-starters", fallbackEmoji: "🧢", visualHint: "sporty baseball cap", pinnedId: 2411 },
      { slug: "shoe", en: "shoe", es: "zapato / zapatilla", microExampleEn: "One red shoe.", microExampleEs: "Un zapato rojo.", level: "pre-a1-starters", fallbackEmoji: "👟", visualHint: "single neat sneaker shoe" },
      { slug: "boots", en: "boots", es: "botas", microExampleEn: "Rain boots ready.", microExampleEs: "Botas de lluvia listas.", level: "pre-a1-starters", fallbackEmoji: "👢", visualHint: "pair of yellow rain boots" },
      { slug: "sock", en: "sock", es: "media / calcetín", microExampleEn: "A striped sock.", microExampleEs: "Una media rayada.", level: "pre-a1-starters", fallbackEmoji: "🧦", visualHint: "colorful striped sock" },
      { slug: "glasses", en: "glasses", es: "anteojos / gafas", microExampleEn: "Grandpa wears glasses.", microExampleEs: "El abuelo usa anteojos.", level: "pre-a1-starters", fallbackEmoji: "👓", visualHint: "pair of eyeglasses", preferTags: ["accessories", "clothing", "optics"], avoidTags: ["drinkware", "kitchen", "cup"] },
      { slug: "shorts", en: "shorts", es: "short / pantalón corto", microExampleEn: "Green summer shorts.", microExampleEs: "Shorts verdes de verano.", level: "pre-a1-starters", fallbackEmoji: "🩳", visualHint: "pair of sporty summer shorts", pinnedId: 13638 },
      { slug: "scarf", en: "scarf", es: "bufanda", microExampleEn: "A long scarf.", microExampleEs: "Una bufanda larga.", level: "a1-movers", fallbackEmoji: "🧣", visualHint: "cozy striped winter scarf" },
    ],
  },
  {
    id: "house",
    titleEn: "House",
    titleEs: "Casa",
    descriptionEs: "Habitaciones, muebles y objetos del hogar.",
    icon: "🏠",
    accentColor: "teal",
    preferTags: ["house", "home", "furniture", "room", "building", "object"],
    avoidTags: ["verb", "sport"],
    cards: [
      { slug: "house", en: "house", es: "casa", microExampleEn: "A cozy house.", microExampleEs: "Una casa acogedora.", level: "pre-a1-starters", fallbackEmoji: "🏠", visualHint: "cute house with red roof and garden" },
      { slug: "bed", en: "bed", es: "cama", microExampleEn: "In my bed.", microExampleEs: "En mi cama.", level: "pre-a1-starters", fallbackEmoji: "🛏️", visualHint: "cozy bed with pillow and blanket" },
      { slug: "chair", en: "chair", es: "silla", microExampleEn: "Sit on chair.", microExampleEs: "Sentate en la silla.", level: "pre-a1-starters", fallbackEmoji: "🪑", visualHint: "simple wooden chair" },
      { slug: "table", en: "table", es: "mesa", microExampleEn: "On the table.", microExampleEs: "Sobre la mesa.", level: "pre-a1-starters", fallbackEmoji: "🪵", visualHint: "simple wooden dining table" },
      { slug: "sofa", en: "sofa", es: "sofá / sillón", microExampleEn: "A soft sofa.", microExampleEs: "Un sofá suave.", level: "pre-a1-starters", fallbackEmoji: "🛋️", visualHint: "comfortable colorful sofa" },
      { slug: "lamp", en: "lamp", es: "lámpara", microExampleEn: "Turn on lamp.", microExampleEs: "Prendé la lámpara.", level: "pre-a1-starters", fallbackEmoji: "💡", visualHint: "warm glowing table lamp" },
      { slug: "door", en: "door", es: "puerta", microExampleEn: "Open the door.", microExampleEs: "Abrí la puerta.", level: "pre-a1-starters", fallbackEmoji: "🚪", visualHint: "wooden front door with handle" },
      { slug: "window", en: "window", es: "ventana", microExampleEn: "Look out window.", microExampleEs: "Mirá por la ventana.", level: "pre-a1-starters", fallbackEmoji: "🪟", visualHint: "bright window with blue sky outside" },
      { slug: "kitchen", en: "kitchen", es: "cocina", microExampleEn: "In the kitchen.", microExampleEs: "En la cocina.", level: "pre-a1-starters", fallbackEmoji: "🍳", visualHint: "neat cozy kitchen room" },
      { slug: "bathroom", en: "bathroom", es: "baño", microExampleEn: "Clean the bathroom.", microExampleEs: "Limpiá el baño.", level: "pre-a1-starters", fallbackEmoji: "🛁", visualHint: "simple bathroom with sink and tub", pinnedId: 5921 },
      { slug: "bedroom", en: "bedroom", es: "dormitorio", microExampleEn: "My sunny bedroom.", microExampleEs: "Mi dormitorio soleado.", level: "pre-a1-starters", fallbackEmoji: "🛌", visualHint: "kid's bedroom with bed and lamp" },
      { slug: "garden", en: "garden", es: "jardín", microExampleEn: "Flowers in garden.", microExampleEs: "Flores en el jardín.", level: "pre-a1-starters", fallbackEmoji: "🌻", visualHint: "sunny green garden with flowers" },
      { slug: "clock", en: "clock", es: "reloj de pared", microExampleEn: "Check the clock.", microExampleEs: "Mirá el reloj.", level: "pre-a1-starters", fallbackEmoji: "🕰️", visualHint: "round wall clock with hands" },
      { slug: "mirror", en: "mirror", es: "espejo", microExampleEn: "A clean mirror.", microExampleEs: "Un espejo limpio.", level: "pre-a1-starters", fallbackEmoji: "🪞", visualHint: "oval framed wall mirror" },
      { slug: "television", en: "television", es: "televisor", microExampleEn: "Watch the television.", microExampleEs: "Mirá la tele.", level: "pre-a1-starters", fallbackEmoji: "📺", visualHint: "flat screen TV" },
      { slug: "fridge", en: "fridge", es: "heladera / nevera", microExampleEn: "Milk in fridge.", microExampleEs: "Leche en la heladera.", level: "a2-flyers", fallbackEmoji: "🧊", visualHint: "clean kitchen refrigerator", arasaacQuery: "refrigerator" },
    ],
  },
  {
    id: "school",
    titleEn: "School",
    titleEs: "Escuela",
    descriptionEs: "Útiles, materiales y palabras del aula.",
    icon: "🎒",
    accentColor: "indigo",
    preferTags: ["school", "education", "stationery", "writing", "object", "classroom"],
    avoidTags: ["verb", "sport", "animal"],
    cards: [
      { slug: "school", en: "school", es: "escuela", microExampleEn: "Go to school.", microExampleEs: "Ir a la escuela.", level: "pre-a1-starters", fallbackEmoji: "🏫", visualHint: "cheerful school building" },
      { slug: "teacher", en: "teacher", es: "maestro/a / profe", microExampleEn: "Our kind teacher.", microExampleEs: "Nuestra profe amable.", level: "pre-a1-starters", fallbackEmoji: "👩‍🏫", visualHint: "smiling teacher next to board" },
      { slug: "book", en: "book", es: "libro", microExampleEn: "Open your book.", microExampleEs: "Abrí tu libro.", level: "pre-a1-starters", fallbackEmoji: "📘", visualHint: "colorful closed storybook" },
      { slug: "pencil", en: "pencil", es: "lápiz", microExampleEn: "A yellow pencil.", microExampleEs: "Un lápiz amarillo.", level: "pre-a1-starters", fallbackEmoji: "✏️", visualHint: "sharpened yellow wooden pencil" },
      { slug: "pen", en: "pen", es: "lapicera / bolígrafo", microExampleEn: "A blue pen.", microExampleEs: "Una lapicera azul.", level: "pre-a1-starters", fallbackEmoji: "🖊️", visualHint: "simple blue ballpoint pen" },
      { slug: "eraser", en: "rubber / eraser", es: "goma de borrar", microExampleEn: "Use an eraser.", microExampleEs: "Usá una goma.", level: "pre-a1-starters", fallbackEmoji: "🧽", visualHint: "cute pink and blue eraser", pinnedId: 2409 },
      { slug: "ruler", en: "ruler", es: "regla", microExampleEn: "A long ruler.", microExampleEs: "Una regla larga.", level: "pre-a1-starters", fallbackEmoji: "📏", visualHint: "wooden measuring ruler" },
      { slug: "desk", en: "desk", es: "escritorio / banco", microExampleEn: "On my desk.", microExampleEs: "En mi escritorio.", level: "pre-a1-starters", fallbackEmoji: "🪑", visualHint: "clean wooden school desk" },
      { slug: "school-bag", en: "school bag", es: "mochila", microExampleEn: "Pack your bag.", microExampleEs: "Armá tu mochila.", level: "pre-a1-starters", fallbackEmoji: "🎒", visualHint: "colorful kid's school backpack", arasaacQuery: "backpack" },
      { slug: "crayon", en: "crayon", es: "crayón", microExampleEn: "A red crayon.", microExampleEs: "Un crayón rojo.", level: "pre-a1-starters", fallbackEmoji: "🖍️", visualHint: "colorful wax crayon", pinnedId: 4951 },
      { slug: "board", en: "board", es: "pizarrón", microExampleEn: "Look at board.", microExampleEs: "Mirá el pizarrón.", level: "pre-a1-starters", fallbackEmoji: "🧑‍🏫", visualHint: "green classroom chalkboard", arasaacQuery: "blackboard" },
      { slug: "computer", en: "computer", es: "computadora", microExampleEn: "Use the computer.", microExampleEs: "Usá la computadora.", level: "pre-a1-starters", fallbackEmoji: "💻", visualHint: "modern desktop computer screen" },
      { slug: "paper", en: "paper", es: "papel / hoja", microExampleEn: "White drawing paper.", microExampleEs: "Papel blanco para dibujar.", level: "pre-a1-starters", fallbackEmoji: "📄", visualHint: "stack of clean white paper sheets" },
      { slug: "scissors", en: "scissors", es: "tijera", microExampleEn: "Cut with scissors.", microExampleEs: "Cortá con tijera.", level: "a2-flyers", fallbackEmoji: "✂️", visualHint: "kid-safe rounded scissors" },
      { slug: "notebook", en: "notebook", es: "cuaderno", microExampleEn: "My English notebook.", microExampleEs: "Mi cuaderno de inglés.", level: "a1-movers", fallbackEmoji: "📓", visualHint: "spiral-bound school notebook" },
      { slug: "classroom", en: "classroom", es: "aula / salón", microExampleEn: "In the classroom.", microExampleEs: "En el aula.", level: "pre-a1-starters", fallbackEmoji: "🏫", visualHint: "bright school classroom with desks" },
    ],
  },
  {
    id: "transport",
    titleEn: "Transport",
    titleEs: "Transporte",
    descriptionEs: "Vehículos para viajar por tierra, agua y aire.",
    icon: "🚗",
    accentColor: "cyan",
    preferTags: ["transport", "vehicle", "means of transport", "travel", "air transport", "water transport", "land transport"],
    avoidTags: ["verb", "clothing", "sport"],
    cards: [
      { slug: "car", en: "car", es: "auto / coche", microExampleEn: "A red car.", microExampleEs: "Un auto rojo.", level: "pre-a1-starters", fallbackEmoji: "🚗", visualHint: "friendly shiny red car" },
      { slug: "bus", en: "bus", es: "colectivo / autobús", microExampleEn: "Take the bus.", microExampleEs: "Tomá el colectivo.", level: "pre-a1-starters", fallbackEmoji: "🚌", visualHint: "bright yellow city bus" },
      { slug: "bike", en: "bike", es: "bicicleta", microExampleEn: "Ride my bike.", microExampleEs: "Ando en mi bici.", level: "pre-a1-starters", fallbackEmoji: "🚲", visualHint: "colorful kid's bicycle", arasaacQuery: "bicycle" },
      { slug: "train", en: "train", es: "tren", microExampleEn: "A long train.", microExampleEs: "Un tren largo.", level: "pre-a1-starters", fallbackEmoji: "🚂", visualHint: "classic passenger train on tracks" },
      { slug: "plane", en: "plane", es: "avión", microExampleEn: "The plane flies.", microExampleEs: "El avión vuela.", level: "pre-a1-starters", fallbackEmoji: "✈️", visualHint: "white passenger airplane flying", arasaacQuery: "airplane" },
      { slug: "boat", en: "boat", es: "bote / lancha", microExampleEn: "A small boat.", microExampleEs: "Un bote pequeño.", level: "pre-a1-starters", fallbackEmoji: "⛵", visualHint: "cute sailboat on blue water" },
      { slug: "ship", en: "ship", es: "barco", microExampleEn: "A huge ship.", microExampleEs: "Un barco enorme.", level: "pre-a1-starters", fallbackEmoji: "🚢", visualHint: "big cruise ship on ocean" },
      { slug: "truck", en: "truck", es: "camión", microExampleEn: "A blue truck.", microExampleEs: "Un camión azul.", level: "pre-a1-starters", fallbackEmoji: "🚚", visualHint: "sturdy delivery truck" },
      { slug: "motorbike", en: "motorbike", es: "moto", microExampleEn: "A fast motorbike.", microExampleEs: "Una moto rápida.", level: "pre-a1-starters", fallbackEmoji: "🏍️", visualHint: "sporty red motorcycle", arasaacQuery: "motorcycle" },
      { slug: "helicopter", en: "helicopter", es: "helicóptero", microExampleEn: "Look, a helicopter!", microExampleEs: "¡Mirá, un helicóptero!", level: "pre-a1-starters", fallbackEmoji: "🚁", visualHint: "bright helicopter in sky" },
      { slug: "taxi", en: "taxi", es: "taxi", microExampleEn: "Call a taxi.", microExampleEs: "Llamá un taxi.", level: "a1-movers", fallbackEmoji: "🚕", visualHint: "yellow taxi cab" },
      { slug: "rocket", en: "rocket", es: "cohete", microExampleEn: "Zoom, a rocket!", microExampleEs: "¡Zuum, un cohete!", level: "a2-flyers", fallbackEmoji: "🚀", visualHint: "colorful toy space rocket flying" },
      { slug: "scooter", en: "scooter", es: "monopatín / scooter", microExampleEn: "Ride your scooter.", microExampleEs: "Andá en tu monopatín.", level: "a1-movers", fallbackEmoji: "🛴", visualHint: "kid's kick scooter", pinnedId: 2508 },
      { slug: "skateboard", en: "skateboard", es: "patineta / skate", microExampleEn: "My new skateboard.", microExampleEs: "Mi patineta nueva.", level: "pre-a1-starters", fallbackEmoji: "🛹", visualHint: "colorful wooden skateboard" },
    ],
  },
]

function findLocalImage(deckId, slug) {
  for (const ext of ["webp", "png", "jpg", "jpeg"]) {
    const filePath = path.join(LOCAL_IMAGES_ROOT, deckId, `${slug}.${ext}`)
    if (fs.existsSync(filePath)) {
      return `/flashcards/${deckId}/${slug}.${ext}`
    }
  }
  return null
}

function scoreCandidate(candidate, queryLower, preferTags, avoidTags) {
  let score = 0
  const keywords = Array.isArray(candidate.keywords) ? candidate.keywords : []
  const tags = Array.isArray(candidate.tags)
    ? candidate.tags.map((t) => String(t).toLowerCase())
    : []

  const exactKeyword = keywords.find(
    (k) => String(k.keyword || "").trim().toLowerCase() === queryLower,
  )
  if (exactKeyword) score += 50
  else if (
    keywords.some((k) => String(k.keyword || "").trim().toLowerCase().includes(queryLower))
  ) {
    score += 20
  }

  for (const pref of preferTags) {
    if (tags.includes(pref.toLowerCase())) score += 30
  }
  for (const avoid of avoidTags) {
    if (tags.includes(avoid.toLowerCase())) score -= 40
  }

  if (candidate.schematic === false) score += 15
  if (candidate.aac === true && candidate.aacColor === false) score -= 10
  return score
}

async function fetchCandidates(query) {
  const encoded = encodeURIComponent(query)
  for (const mode of ["bestsearch", "search"]) {
    try {
      const res = await fetch(`${ARASAAC_API}/${mode}/${encoded}`, {
        headers: { Accept: "application/json" },
      })
      if (!res.ok) continue
      const data = await res.json()
      if (Array.isArray(data) && data.length > 0) return data
    } catch {
      /* try next mode */
    }
  }
  return []
}

async function checkImageHead(id) {
  const url = `${ARASAAC_STATIC}/${id}/${id}_500.png`
  try {
    const res = await fetch(url, { method: "HEAD" })
    return res.status === 200
  } catch {
    return false
  }
}

async function curateCard(deck, card) {
  // 1. Pre-defined visual (e.g. CSS color swatch)
  if (card.visual) {
    return {
      id: `${deck.id}-${card.slug}`,
      slug: card.slug,
      en: card.en,
      es: card.es,
      microExampleEn: card.microExampleEn,
      microExampleEs: card.microExampleEs,
      level: card.level,
      visual: card.visual,
      fallbackEmoji: card.fallbackEmoji,
    }
  }

  // 2. Local custom/AI illustration overrides ARASAAC automatically
  const localSrc = findLocalImage(deck.id, card.slug)
  if (localSrc) {
    console.log(`  [LOCAL] ${deck.id}/${card.slug} -> ${localSrc}`)
    return {
      id: `${deck.id}-${card.slug}`,
      slug: card.slug,
      en: card.en,
      es: card.es,
      microExampleEn: card.microExampleEn,
      microExampleEs: card.microExampleEs,
      level: card.level,
      visualHint: card.visualHint,
      visual: { kind: "image", src: localSrc },
      fallbackEmoji: card.fallbackEmoji,
    }
  }

  // 3. Pinned curated ARASAAC ID (prevents homonym drift on re-runs)
  if (card.pinnedId) {
    console.log(`  [PIN] ${deck.id}/${card.slug} -> #${card.pinnedId}`)
    return {
      id: `${deck.id}-${card.slug}`,
      slug: card.slug,
      en: card.en,
      es: card.es,
      microExampleEn: card.microExampleEn,
      microExampleEs: card.microExampleEs,
      level: card.level,
      visualHint: card.visualHint,
      visual: { kind: "arasaac", pictogramId: card.pinnedId },
      fallbackEmoji: card.fallbackEmoji,
    }
  }

  // 4. ARASAAC lookup with safety + tag disambiguation
  const query = card.arasaacQuery || card.en
  const queryLower = query.trim().toLowerCase()
  const preferTags = [...(deck.preferTags || []), ...(card.preferTags || [])]
  const avoidTags = [...(deck.avoidTags || []), ...(card.avoidTags || [])]

  const candidates = (await fetchCandidates(query)).filter(
    (c) => c && c._id && c.sex !== true && c.violence !== true,
  )

  const ranked = candidates
    .map((c) => ({
      c,
      score: scoreCandidate(c, queryLower, preferTags, avoidTags),
    }))
    .sort((a, b) => b.score - a.score)

  for (const item of ranked.slice(0, 5)) {
    const id = Number(item.c._id)
    const ok = await checkImageHead(id)
    if (ok) {
      const kwList = (item.c.keywords || []).map((k) => k.keyword).slice(0, 3).join(", ")
      const tagList = (item.c.tags || []).slice(0, 4).join(", ")
      console.log(`  [OK] ${deck.id}/${card.slug} (q="${query}") -> #${id} | s=${item.score} | kw=[${kwList}] | tags=[${tagList}]`)
      return {
        id: `${deck.id}-${card.slug}`,
        slug: card.slug,
        en: card.en,
        es: card.es,
        microExampleEn: card.microExampleEn,
        microExampleEs: card.microExampleEs,
        level: card.level,
        visualHint: card.visualHint,
        visual: { kind: "arasaac", pictogramId: id },
        fallbackEmoji: card.fallbackEmoji,
      }
    }
  }

  console.warn(`  [MISSING] ${deck.id}/${card.slug} (q="${query}") -> no valid ARASAAC pictogram found!`)
  return {
    id: `${deck.id}-${card.slug}`,
    slug: card.slug,
    en: card.en,
    es: card.es,
    microExampleEn: card.microExampleEn,
    microExampleEs: card.microExampleEs,
    level: card.level,
    visualHint: card.visualHint,
    visual: { kind: "arasaac", pictogramId: 0 },
    fallbackEmoji: card.fallbackEmoji,
  }
}

async function main() {
  const outputDecks = []
  let totalCards = 0
  let missingCount = 0

  for (const deck of DECK_SPECS) {
    console.log(`\n=== Deck: ${deck.id} (${deck.cards.length} cards) ===`)
    const cards = []
    for (const card of deck.cards) {
      const curated = await curateCard(deck, card)
      if (curated.visual.kind === "arasaac" && curated.visual.pictogramId === 0) {
        missingCount++
      }
      cards.push(curated)
      totalCards++
    }
    outputDecks.push({
      id: deck.id,
      titleEn: deck.titleEn,
      titleEs: deck.titleEs,
      descriptionEs: deck.descriptionEs,
      icon: deck.icon,
      accentColor: deck.accentColor,
      cards,
    })
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true })
  fs.writeFileSync(OUT_PATH, JSON.stringify(outputDecks, null, 2) + "\n", "utf-8")
  console.log(`\nDone! Wrote ${outputDecks.length} decks (${totalCards} cards, ${missingCount} missing) to ${OUT_PATH}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
