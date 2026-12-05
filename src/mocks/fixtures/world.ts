import { faker } from '@faker-js/faker'
import type {
  Beat,
  LatLng,
  Product,
  Salesman,
  Shop,
  ShopType,
  Territory,
  TransportMode,
  Visit,
} from '@/shared/api/generated/model'
import districtGeometry from '@/shared/geo/bd-districts.json'
import { DISTRICTS } from '@/shared/geo/districts'
import { TERRITORY_COLORS } from '@/shared/geo/territory-colors'
import { addDays } from '@/shared/lib/dates'
import { bboxOf, convexHull, distanceKm, inRing, type Point } from '../lib/geo'
import { normal, pick, rand } from '../lib/random'
import { scenarioIs } from '../scenarios'
import { businessDate, dayNumber, workingDays } from './calendar'

export const SAMPLE_SHOPS = 50_000
/** The real shop master; each sample shop stands for 14 or 15 of these. */
export const TOTAL_SHOPS = 719_817
const TERRITORY_COUNT = 60

export const TYPES: readonly {
  type: ShopType
  share: number
  suffixes: readonly [string, string][]
}[] = [
  {
    type: 'grocery',
    share: 0.52,
    suffixes: [
      ['Store', 'স্টোর'],
      ['Grocery', 'মুদি দোকান'],
      ['General Store', 'জেনারেল স্টোর'],
    ],
  },
  {
    type: 'pharmacy',
    share: 0.14,
    suffixes: [
      ['Pharmacy', 'ফার্মেসি'],
      ['Medical Hall', 'মেডিকেল হল'],
    ],
  },
  {
    type: 'wholesale',
    share: 0.08,
    suffixes: [
      ['Traders', 'ট্রেডার্স'],
      ['Enterprise', 'এন্টারপ্রাইজ'],
    ],
  },
  {
    type: 'general',
    share: 0.2,
    suffixes: [
      ['Variety Store', 'ভ্যারাইটিজ স্টোর'],
      ['Confectionery', 'কনফেকশনারি'],
    ],
  },
  {
    type: 'other',
    share: 0.06,
    suffixes: [
      ['Tea Stall', 'টি স্টল'],
      ['Corner', 'কর্নার'],
    ],
  },
]

const PREFIXES: readonly [string, string][] = [
  ['Mayer Doa', 'মায়ের দোয়া'],
  ['Bhai Bhai', 'ভাই ভাই'],
  ['Bismillah', 'বিসমিল্লাহ'],
  ['Al Madina', 'আল মদিনা'],
  ['Janata', 'জনতা'],
  ['New Star', 'নিউ স্টার'],
  ['Shahjalal', 'শাহজালাল'],
  ['Rupali', 'রূপালী'],
  ['Satata', 'সততা'],
  ['Ekota', 'একতা'],
  ['Al Amin', 'আল আমিন'],
  ['Makka', 'মক্কা'],
  ['Tin Bhai', 'তিন ভাই'],
  ['Grameen', 'গ্রামীণ'],
  ['Padma', 'পদ্মা'],
  ['Meghna', 'মেঘনা'],
  ['Jamuna', 'যমুনা'],
  ['Sonali', 'সোনালী'],
  ['Adarsha', 'আদর্শ'],
  ['Nobin', 'নবীন'],
  ['Haque', 'হক'],
  ['Rahman', 'রহমান'],
  ['Islam', 'ইসলাম'],
  ['Das', 'দাস'],
]

const FIRST = [
  'Abdul',
  'Md. Rafiq',
  'Shahin',
  'Kamal',
  'Jahangir',
  'Sumon',
  'Rubel',
  'Masud',
  'Nasir',
  'Liton',
  'Tanvir',
  'Bappi',
  'Arif',
  'Sohel',
  'Mizan',
  'Ratan',
  'Uttam',
  'Selim',
  'Faruk',
  'Rasel',
]
const LAST = [
  'Islam',
  'Hossain',
  'Rahman',
  'Uddin',
  'Ahmed',
  'Miah',
  'Alam',
  'Das',
  'Sarker',
  'Chowdhury',
  'Khan',
  'Mondal',
]

const CATEGORIES: readonly {
  name: string
  items: readonly [string, string][]
  leadTimeDays: number
}[] = [
  {
    name: 'Biscuits',
    items: [
      ['Milk Biscuit', 'মিল্ক বিস্কুট'],
      ['Salted Cracker', 'সল্টেড ক্র্যাকার'],
      ['Toast', 'টোস্ট'],
    ],
    leadTimeDays: 7,
  },
  {
    name: 'Noodles',
    items: [
      ['Masala Noodles', 'মসলা নুডলস'],
      ['Chicken Noodles', 'চিকেন নুডলস'],
    ],
    leadTimeDays: 10,
  },
  {
    name: 'Soap',
    items: [
      ['Beauty Soap', 'বিউটি সোপ'],
      ['Antiseptic Soap', 'অ্যান্টিসেপটিক সাবান'],
    ],
    leadTimeDays: 14,
  },
  {
    name: 'Detergent',
    items: [
      ['Detergent Powder', 'ডিটারজেন্ট পাউডার'],
      ['Laundry Bar', 'কাপড় কাচার সাবান'],
    ],
    leadTimeDays: 14,
  },
  {
    name: 'Edible oil',
    items: [
      ['Soybean Oil', 'সয়াবিন তেল'],
      ['Mustard Oil', 'সরিষার তেল'],
    ],
    leadTimeDays: 21,
  },
  {
    name: 'Tea',
    items: [
      ['Black Tea', 'চা পাতা'],
      ['Premium Tea', 'প্রিমিয়াম চা'],
    ],
    leadTimeDays: 12,
  },
  {
    name: 'Spices',
    items: [
      ['Turmeric Powder', 'হলুদ গুঁড়া'],
      ['Chilli Powder', 'মরিচ গুঁড়া'],
      ['Cumin Powder', 'জিরা গুঁড়া'],
    ],
    leadTimeDays: 10,
  },
  {
    name: 'Beverages',
    items: [
      ['Mango Drink', 'ম্যাঙ্গো ড্রিংক'],
      ['Orange Drink', 'অরেঞ্জ ড্রিংক'],
    ],
    leadTimeDays: 5,
  },
]
const BRANDS: readonly [string, string][] = [
  ['Shapla', 'শাপলা'],
  ['Doyel', 'দোয়েল'],
  ['Nodi', 'নদী'],
  ['Surjo', 'সূর্য'],
  ['Tara', 'তারা'],
]
const SIZES = ['50 g', '100 g', '200 g', '500 g', '1 kg']

const CITY_CENTRES: Record<string, Point> = {
  Dhaka: [90.4, 23.77],
  Chattogram: [91.82, 22.35],
  Sylhet: [91.87, 24.9],
  Khulna: [89.55, 22.82],
}

interface District {
  name: string
  rings: Point[][]
  centre: Point
  markets: Point[]
  populationK: number
}

export interface World {
  shops: Shop[]
  shopById: Map<string, Shop>
  weight: (index: number) => number
  marketOf: Uint16Array
  territories: Territory[]
  hulls: Map<string, Point[]>
  salesmen: Salesman[]
  depots: Map<string, Point>
  products: Product[]
  shopsByTerritory: Map<string, Shop[]>
}

function buildDistricts(): District[] {
  const population = new Map(DISTRICTS.map((d) => [d.name, d.populationK]))
  return districtGeometry.features.map((f, di) => {
    const rings = f.geometry.coordinates.map((polygon) => polygon[0] as Point[])
    const main = rings[0] ?? []
    const xs = main.map((p) => p[0])
    const ys = main.map((p) => p[1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const name = f.properties.name
    const populationK = population.get(name) ?? 1000
    const randomInside = (salt: number): Point => {
      for (let t = 0; t < 200; t++) {
        const p: Point = [
          x0 + rand(di, salt + t) * (x1 - x0),
          y0 + rand(di, salt + t + 7000) * (y1 - y0),
        ]
        if (inRing(p, main)) return p
      }
      return main[0] ?? [90, 24]
    }
    const centre = CITY_CENTRES[name] ?? randomInside(1)
    const markets = Array.from({ length: Math.max(4, Math.round(populationK / 180)) }, (_, m) =>
      m === 0 ? centre : randomInside(1000 + m * 211),
    )
    return { name, rings, centre, markets, populationK }
  })
}

/** Largest-remainder split of `seats` by weight. */
function apportion(weights: number[], seats: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0)
  const exact = weights.map((w) => (w / total) * seats)
  const out = exact.map(Math.floor)
  const order = exact.map((e, i) => [e % 1, i] as const).sort((a, b) => b[0] - a[0])
  let left = seats - out.reduce((a, b) => a + b, 0)
  for (const [, i] of order) if (left-- > 0) out[i] = (out[i] ?? 0) + 1
  return out
}

function typeFor(r: number) {
  let acc = 0
  for (const t of TYPES) if (r < (acc += t.share)) return t
  return pick(TYPES, 0)
}

function buildWorld(): World {
  faker.seed(719_817)
  const districts = buildDistricts()
  const counts = apportion(
    districts.map((d) => d.populationK),
    SAMPLE_SHOPS,
  )
  const seats = apportion(
    districts.map((d) => d.populationK),
    TERRITORY_COUNT,
  )

  const seeds: { point: Point; name: string }[] = []
  districts.forEach((d, di) => {
    const n = seats[di] ?? 0
    for (let k = 0; k < n; k++) {
      seeds.push({ point: d.markets[k] ?? d.centre, name: n > 1 ? `${d.name} ${k + 1}` : d.name })
    }
  })

  const shops: Shop[] = []
  const marketOf = new Uint16Array(SAMPLE_SHOPS)
  let marketBase = 0
  districts.forEach((d, di) => {
    for (let k = 0; k < (counts[di] ?? 0); k++) {
      const i = shops.length
      const m = rand(i, 1) < 0.35 ? 0 : 1 + Math.floor(rand(i, 2) * (d.markets.length - 1))
      marketOf[i] = marketBase + m
      const market = d.markets[m] ?? d.centre
      const spread = m === 0 ? 0.035 : 0.012
      let point: Point = market
      for (let t = 0; t < 4; t++) {
        const p: Point = [
          market[0] + normal(i, 10 + t) * spread,
          market[1] + normal(i, 20 + t) * spread,
        ]
        if (d.rings.some((r) => inRing(p, r))) {
          point = p
          break
        }
      }
      const kind = typeFor(rand(i, 3))
      const prefix = pick(PREFIXES, rand(i, 4))
      const suffix = pick(kind.suffixes, rand(i, 5))
      const imp = rand(i, 6)
      const importance = imp < 0.15 ? 'A' : imp < 0.5 ? 'B' : 'C'
      const loc = rand(i, 7)
      const locationStatus = loc < 0.12 ? 'missing' : loc < 0.145 ? 'suspect' : 'ok'
      const st = rand(i, 8)
      let best = 0
      let bestDistance = Infinity
      seeds.forEach((s, si) => {
        const dist = (s.point[0] - point[0]) ** 2 + (s.point[1] - point[1]) ** 2
        if (dist < bestDistance) [best, bestDistance] = [si, dist]
      })
      shops.push({
        id: `shop-${i + 1}`,
        code: `S${String(100_001 + i)}`,
        name: `${prefix[0]} ${suffix[0]}`,
        nameBn: `${prefix[1]} ${suffix[1]}`,
        type: kind.type,
        importance,
        visitFrequencyPerMonth: importance === 'A' ? 4 : importance === 'B' ? 2 : 1,
        district: d.name,
        urbanRural: m === 0 ? 'urban' : 'rural',
        ...(locationStatus !== 'missing' && {
          location: { lng: Number(point[0].toFixed(5)), lat: Number(point[1].toFixed(5)) },
        }),
        locationStatus,
        territoryId: `ter-${best + 1}`,
        status: st < 0.03 ? 'closed' : st < 0.09 ? 'unverified' : 'active',
      })
    }
    marketBase += d.markets.length
  })

  const shopsByTerritory = new Map<string, Shop[]>()
  for (const s of shops) {
    const list = shopsByTerritory.get(s.territoryId ?? '')
    if (list) list.push(s)
    else shopsByTerritory.set(s.territoryId ?? '', [s])
  }

  const salesmen: Salesman[] = seeds.map((seed, i) => {
    const mode: TransportMode = seed.name.startsWith('Dhaka')
      ? pick(['walk', 'bicycle'] as const, rand(i, 30))
      : pick(['motorbike', 'motorbike', 'bicycle', 'van'] as const, rand(i, 30))
    return {
      id: `sm-${i + 1}`,
      code: `SR-${String(i + 1).padStart(3, '0')}`,
      name: `${faker.helpers.arrayElement(FIRST)} ${faker.helpers.arrayElement(LAST)}`,
      depotId: `dep-${i + 1}`,
      transportMode: mode,
      shiftMinutes: 480,
      territoryIds: [`ter-${i + 1}`],
    }
  })
  const depots = new Map(seeds.map((s, i) => [`dep-${i + 1}`, s.point]))

  const hulls = new Map<string, Point[]>()
  const territories: Territory[] = seeds.map((seed, i) => {
    const id = `ter-${i + 1}`
    const own = shopsByTerritory.get(id) ?? []
    hulls.set(
      id,
      convexHull(
        own.flatMap((s): Point[] => (s.location ? [[s.location.lng, s.location.lat]] : [])),
      ),
    )
    return {
      id,
      name: seed.name,
      color: TERRITORY_COLORS[i % TERRITORY_COLORS.length] ?? '#008DF9',
      salesmanId: `sm-${i + 1}`,
      shopCount: own.length,
      locked: i === 4 || i === 17,
      bbox: bboxOf(hulls.get(id) ?? []),
      workload: { medianDayMinutes: 0, worstDayMinutes: 0, visitsPerWeek: 0 },
    }
  })

  const products: Product[] = Array.from({ length: 400 }, (_, i) => {
    const category = pick(CATEGORIES, (i % CATEGORIES.length) / CATEGORIES.length)
    const variant = Math.floor(i / CATEGORIES.length)
    const item = category.items[variant % category.items.length] ?? ['Item', 'পণ্য']
    const brand = BRANDS[Math.floor(variant / 2) % BRANDS.length] ?? ['Shapla', 'শাপলা']
    const size = SIZES[Math.floor(variant / 10) % SIZES.length] ?? '100 g'
    return {
      id: `prd-${i + 1}`,
      sku: `${category.name.slice(0, 3).toUpperCase()}-${String(i + 1).padStart(4, '0')}`,
      name: `${brand[0]} ${item[0]} ${size}`,
      nameBn: `${brand[1]} ${item[1]} ${size}`,
      unit: 'cartons',
      packSize: faker.helpers.arrayElement([12, 24, 48, 72]),
      category: category.name,
      leadTimeDays: category.leadTimeDays,
    }
  })

  const extra = TOTAL_SHOPS - SAMPLE_SHOPS * 14
  return {
    shops,
    shopById: new Map(shops.map((s) => [s.id, s])),
    weight: (i) => (i < extra ? 15 : 14),
    marketOf,
    territories,
    hulls,
    salesmen,
    depots,
    products,
    shopsByTerritory,
  }
}

let cached: World | undefined
export function world(): World {
  if (!cached) {
    cached = buildWorld()
    for (const t of cached.territories) t.workload = workloadOf(cached, t)
  }
  return cached
}

export const shopIndex = (id: string) => Number(id.slice(5)) - 1

const SPEED_KMH: Record<TransportMode, number> = { walk: 4.5, bicycle: 11, motorbike: 24, van: 20 }
const VISIT_MINUTES = { A: 13, B: 10, C: 8 }
const STOPS_PER_DAY = 24

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(Math.floor(minutes % 60)).padStart(2, '0')}`

const toPoint = (l: LatLng): Point => [l.lng, l.lat]
const routable = new Map<string, Shop[]>()

/** Call after shops move between territories or get a new location. */
export function forgetRoutes() {
  routable.clear()
}

function routableShops(w: World, territoryId: string): Shop[] {
  let list = routable.get(territoryId)
  if (!list) {
    // Neighbouring shops share a market, so consecutive slices form compact days.
    list = (w.shopsByTerritory.get(territoryId) ?? [])
      .filter((s) => s.location && s.status !== 'closed')
      .sort((a, b) => {
        const ia = shopIndex(a.id)
        const ib = shopIndex(b.id)
        return (
          (w.marketOf[ia] ?? 0) - (w.marketOf[ib] ?? 0) ||
          (a.location?.lng ?? 0) - (b.location?.lng ?? 0)
        )
      })
    routable.set(territoryId, list)
  }
  return list
}

function beatFor(w: World, salesman: Salesman, date: string): Beat {
  const pool = routableShops(w, salesman.territoryIds[0] ?? '')
  const si = Number(salesman.id.slice(3))
  const stops = STOPS_PER_DAY + Math.round(rand(si, dayNumber(date)) * 5)
  const start = (dayNumber(date) * STOPS_PER_DAY) % Math.max(1, pool.length - stops)
  const todo = pool.slice(start, start + stops)
  let at: Point = w.depots.get(salesman.depotId) ?? [90.4, 23.77]
  let time = 9 * 60
  const visits: Visit[] = []
  let travelTotal = 0
  let visitTotal = 0
  const heavy = scenarioIs('infeasible_territory') && salesman.id === 'sm-1'
  while (todo.length > 0) {
    let next = 0
    let km = Infinity
    todo.forEach((s, i) => {
      const dist = s.location ? distanceKm(at, toPoint(s.location)) : Infinity
      if (dist < km) [next, km] = [i, dist]
    })
    const [shop] = todo.splice(next, 1)
    if (!shop?.location) break
    // The leg from the depot is capped: field staff start from home, not always from the depot.
    const travel = Math.min(
      visits.length === 0 ? 45 : 60,
      Math.max(2, Math.round(((km * 1.35) / SPEED_KMH[salesman.transportMode]) * 60)),
    )
    const visit = VISIT_MINUTES[shop.importance] + (heavy ? 12 : 0)
    time += travel
    visits.push({
      shopId: shop.id,
      seq: visits.length + 1,
      arrive: clock(time),
      depart: clock(time + visit),
      travelMinutesFromPrev: travel,
      visitMinutes: visit,
    })
    time += visit
    travelTotal += travel
    visitTotal += visit
    at = toPoint(shop.location)
  }
  return {
    id: `beat-${salesman.id}-${date}`,
    salesmanId: salesman.id,
    date,
    visits,
    totalTravelMinutes: travelTotal,
    totalVisitMinutes: visitTotal,
    feasible: travelTotal + visitTotal <= salesman.shiftMinutes,
    source: rand(si, 900 + dayNumber(date)) < 0.06 ? 'fallback' : 'optimized',
  }
}

export const getBeat = (salesman: Salesman, date: string) => beatFor(world(), salesman, date)

function workloadOf(w: World, territory: Territory): Territory['workload'] {
  const salesman = w.salesmen.find((s) => s.id === territory.salesmanId)
  if (!salesman) return { medianDayMinutes: 0, worstDayMinutes: 0, visitsPerWeek: 0 }
  const days = workingDays(businessDate(), addDays(businessDate(), 13))
  const beats = days.map((d) => beatFor(w, salesman, d))
  const minutes = beats.map((b) => b.totalTravelMinutes + b.totalVisitMinutes).sort((a, b) => a - b)
  return {
    medianDayMinutes: minutes[Math.floor(minutes.length / 2)] ?? 0,
    worstDayMinutes: minutes.at(-1) ?? 0,
    visitsPerWeek: Math.round(
      (beats.reduce((n, b) => n + b.visits.length, 0) / Math.max(1, beats.length)) * 6,
    ),
  }
}
