import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  BLANK_DRAFT,
  type Money,
  type PriceList,
  type PricedMaterial,
  type QuoteDraft,
  RATE_DEFAULTS,
  type Rates,
  type SavedQuote,
  isCurrency,
  learn,
  parsePrices,
  parseQuotes,
  putMaterial,
  putQuote,
  readDraft,
  serializePrices,
  serializeQuotes
} from '../../core/quote'
import { platform } from '../../platform'

/** What stays the same for every quote: how money is written and taxed, and who the quotes are from. */
export interface QuoteSettings extends Money {
  /** who a quote is from, at the top of the customer's sheet */
  business: string
  /** lines under the name: address, phone, email, business number */
  contact: string
  /** days a quoted price holds; 0 leaves the line out */
  validDays: number
  /** lines at the foot of every quote */
  footer: string
}

export const QUOTE_SETTINGS_DEFAULTS: QuoteSettings = {
  currency: 'AUD',
  taxName: 'GST',
  taxRate: 10,
  business: '',
  contact: '',
  validDays: 30,
  footer: ''
}

export const useQuoteSettings = create<QuoteSettings & { patch(p: Partial<QuoteSettings>): void }>()(
  persist(
    (set) => ({
      ...QUOTE_SETTINGS_DEFAULTS,
      patch: (p) => set(p)
    }),
    {
      name: 'engraving-tools:quote-calculator',
      version: 1,
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<QuoteSettings>
        return { ...current, ...s, currency: typeof s.currency === 'string' && isCurrency(s.currency) ? s.currency.toUpperCase() : current.currency }
      }
    }
  )
)

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** An id for a line of a quote or an entry of a list. */
export const freshId = newId

interface QuoteSession {
  draft: QuoteDraft
  /** the saved quote on screen; null while the quote has not been saved */
  savedId: string | null
  /** the quote as it was last saved, opened or started, to tell whether it has changed */
  clean: QuoteDraft
  patch(p: Partial<QuoteDraft>): void
  /** put another quote on screen */
  show(draft: QuoteDraft, savedId: string | null): void
}

/** The quote being worked on. It is kept between sessions as it stands, saved or not. */
export const useQuote = create<QuoteSession>()(
  persist(
    (set) => ({
      draft: BLANK_DRAFT,
      savedId: null,
      clean: BLANK_DRAFT,
      patch: (p) => set((s) => ({ draft: { ...s.draft, ...p } })),
      show: (draft, savedId) => set({ draft, savedId, clean: draft })
    }),
    {
      name: 'engraving-tools:quote-draft',
      version: 1,
      partialize: (s) => ({ draft: s.draft, savedId: s.savedId, clean: s.clean }),
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<QuoteSession>
        if (!s.draft) return current
        return { ...current, draft: readDraft(s.draft), savedId: typeof s.savedId === 'string' ? s.savedId : null, clean: readDraft(s.clean ?? s.draft) }
      }
    }
  )
)

interface QuoteData {
  prices: PriceList
  quotes: SavedQuote[]
  loaded: boolean
  load(): Promise<void>
  setRates(patch: Partial<Rates>): Promise<void>
  /** add a material (id null) or change one; resolves to its id */
  saveMaterial(id: string | null, material: Omit<PricedMaterial, 'id'>): Promise<string>
  removeMaterial(id: string): Promise<void>
  /** take a job that was timed into the correction of the time estimate */
  learnTime(raw: number, actual: number): Promise<void>
  forgetTimes(): Promise<void>
  /** save a quote (id null for a new one) with what it came to; resolves to its id */
  saveQuote(id: string | null, draft: QuoteDraft, total: number, each: number, currency: string): Promise<string>
  removeQuote(id: string): Promise<void>
}

async function read(file: 'prices' | 'quotes'): Promise<string | null> {
  try {
    return await platform.loadData(file)
  } catch {
    return null
  }
}

/** The price list and the saved quotes, each in a file of its own in the user data folder. */
export const useQuoteData = create<QuoteData>((set, get) => {
  const keepPrices = async (prices: PriceList): Promise<void> => {
    set({ prices })
    await platform.saveData('prices', serializePrices(prices))
  }
  const keepQuotes = async (quotes: SavedQuote[]): Promise<void> => {
    set({ quotes })
    await platform.saveData('quotes', serializeQuotes(quotes))
  }
  return {
    prices: { materials: [], rates: RATE_DEFAULTS, timing: [] },
    quotes: [],
    loaded: false,
    async load() {
      if (get().loaded) return
      const [prices, quotes] = await Promise.all([read('prices'), read('quotes')])
      set({ prices: parsePrices(prices), quotes: parseQuotes(quotes), loaded: true })
    },
    setRates(patch) {
      const prices = get().prices
      return keepPrices({ ...prices, rates: { ...prices.rates, ...patch } })
    },
    async saveMaterial(id, material) {
      const prices = get().prices
      const own = id ?? newId()
      await keepPrices({ ...prices, materials: putMaterial(prices.materials, { ...material, id: own }) })
      return own
    },
    removeMaterial(id) {
      const prices = get().prices
      return keepPrices({ ...prices, materials: prices.materials.filter((m) => m.id !== id) })
    },
    learnTime(raw, actual) {
      const prices = get().prices
      return keepPrices({ ...prices, timing: learn(prices.timing, raw, actual) })
    },
    forgetTimes() {
      return keepPrices({ ...get().prices, timing: [] })
    },
    async saveQuote(id, draft, total, each, currency) {
      const now = new Date().toISOString()
      const before = id ? get().quotes.find((q) => q.id === id) : undefined
      const own = before ? before.id : newId()
      await keepQuotes(putQuote(get().quotes, { id: own, draft, total, each, currency, created: before?.created ?? now, updated: now }))
      return own
    },
    removeQuote(id) {
      return keepQuotes(get().quotes.filter((q) => q.id !== id))
    }
  }
})
