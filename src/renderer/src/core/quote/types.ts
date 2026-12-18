/**
 * A quote: what a job costs to make and what to ask for it. The price list
 * (materials and hourly rates) is kept by the app; a quote names its materials
 * by their place in that list, so a price that changes is changed everywhere.
 */

export type MaterialKind = 'sheet' | 'piece'

/** A material in the price list: a sheet that items are cut from, or a blank bought by the piece. */
export interface PricedMaterial {
  id: string
  name: string
  kind: MaterialKind
  /** what one sheet or one piece costs */
  price: number
  /** size of the sheet in millimetres; only means something for a sheet */
  width: number
  height: number
}

export interface Rates {
  /** what an hour of the laser running is charged at */
  machine: number
  /** what an hour of work by hand is charged at */
  labour: number
  /** the least a job is priced at before tax; 0 for none */
  minimum: number
  /** percent a new quote starts with */
  markup: number
  /** an item's price is rounded to this; 0 rounds to the smallest coin of the currency */
  roundTo: number
}

/** A job whose real time was typed in: what the estimate said before any correction, and what it took. Seconds. */
export interface TimingSample {
  raw: number
  actual: number
}

export interface PriceList {
  materials: PricedMaterial[]
  rates: Rates
  timing: TimingSample[]
}

export const RATE_DEFAULTS: Rates = { machine: 30, labour: 40, minimum: 0, markup: 30, roundTo: 0 }

export const EMPTY_PRICES: PriceList = { materials: [], rates: RATE_DEFAULTS, timing: [] }

/** How money is written and taxed. Part of the app's settings. */
export interface Money {
  /** ISO code: AUD, USD, EUR */
  currency: string
  /** what the tax is called on a quote: GST, VAT */
  taxName: string
  /** percent; 0 when no tax is charged */
  taxRate: number
}

/** A material one item takes. */
export interface MaterialLine {
  id: string
  /** id in the price list; empty until one is chosen */
  materialId: string
  /** the material's name when it was chosen, to say what is missing if it leaves the list */
  name: string
  /** the piece of sheet one item takes, millimetres */
  width: number
  height: number
  /** blanks one item takes */
  count: number
}

export interface ExtraLine {
  id: string
  label: string
  amount: number
  per: 'item' | 'job'
}

export type LayerKind = 'fill' | 'line' | 'image'
export type LayerJob = 'engrave' | 'score' | 'cut' | 'ignore'

/** One colour of a drawing, as laser software would make a layer of it. */
export interface ArtworkLayer {
  /** #rrggbb, or an empty string for pictures */
  color: string
  kind: LayerKind
  /** length of the lines, millimetres; 0 for fills */
  length: number
  /** area the head sweeps to engrave a fill: each row from its first ink to its last, square millimetres */
  swept: number
  job: LayerJob
}

/** What was measured in an artwork file. The file itself is not kept. */
export interface ArtworkMeasure {
  name: string
  width: number
  height: number
  layers: ArtworkLayer[]
}

export interface LaserStep {
  /** mm per second */
  speed: number
  passes: number
}

export interface EngraveStep extends LaserStep {
  linesPerCm: number
}

export interface LaserSteps {
  engrave: EngraveStep
  score: LaserStep
  cut: LaserStep
}

export type TimeSource = 'typed' | 'artwork'
export type MarkupKind = 'markup' | 'margin'

export interface QuoteDraft {
  /** what is being made */
  title: string
  customer: string
  /** the quote's number or reference, as the maker writes it */
  reference: string
  /** lines for the customer, printed under the price */
  notes: string
  quantity: number
  /** how many items one run of the laser makes */
  perRun: number
  materials: MaterialLine[]
  /** percent of the items expected to be spoiled; their material is paid for too */
  waste: number
  /** charge every sheet that is started, not only the part that is used */
  wholeSheets: boolean
  timeSource: TimeSource
  /** time of one run as typed in, seconds */
  runSeconds: number
  artwork: ArtworkMeasure | null
  steps: LaserSteps
  /** minutes of work once for the job: drawing, preparing files, setting up */
  setupMinutes: number
  /** minutes of work for every item: loading, cleaning, packing */
  handlingMinutes: number
  extras: ExtraLine[]
  markupKind: MarkupKind
  /** percent */
  markup: number
  /** other quantities to price as well, as typed: "10, 25, 50" */
  ladder: string
}

export const STEP_DEFAULTS: LaserSteps = {
  engrave: { speed: 200, linesPerCm: 100, passes: 1 },
  score: { speed: 100, passes: 1 },
  cut: { speed: 8, passes: 1 }
}

export const BLANK_DRAFT: QuoteDraft = {
  title: '',
  customer: '',
  reference: '',
  notes: '',
  quantity: 1,
  perRun: 1,
  materials: [],
  waste: 0,
  wholeSheets: false,
  timeSource: 'typed',
  runSeconds: 0,
  artwork: null,
  steps: STEP_DEFAULTS,
  setupMinutes: 0,
  handlingMinutes: 0,
  extras: [],
  markupKind: 'markup',
  markup: RATE_DEFAULTS.markup,
  ladder: ''
}

/** A quote that was saved, with the price it came to on that day. */
export interface SavedQuote {
  id: string
  draft: QuoteDraft
  /** what the whole job came to, tax included, and what one item did */
  total: number
  each: number
  currency: string
  /** ISO timestamps */
  created: string
  updated: string
}
