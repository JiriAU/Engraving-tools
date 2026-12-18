import { type ReactNode, useMemo } from 'react'
import { currencies } from '../../core/quote'
import { Field, NumberInput, Select, TextArea, TextInput } from '../../ui/controls'
import { useQuoteSettings } from './store'

/** The quote calculator's part of the Settings window: how money is written and taxed, and who quotes are from. */
export function QuoteAppSettings(): ReactNode {
  const s = useQuoteSettings()
  const options = useMemo(() => currencies().map((c) => ({ value: c, label: c })), [])
  return (
    <>
      <Field label="Currency">
        <Select ariaLabel="Currency" width={110} value={s.currency} onChange={(currency) => s.patch({ currency })} options={options} />
      </Field>
      <Field label="Tax rate" hint="Added to every quote and shown on it. Leave it at 0 if you do not charge tax.">
        <NumberInput ariaLabel="Tax rate" value={s.taxRate} onChange={(taxRate) => s.patch({ taxRate })} unit="%" min={0} max={100} decimals={2} />
      </Field>
      <Field label="What the tax is called">
        <div className="w-[110px]">
          <TextInput ariaLabel="What the tax is called" placeholder="GST" value={s.taxName} onChange={(taxName) => s.patch({ taxName: taxName.slice(0, 20) })} />
        </div>
      </Field>
      <Field label="Quotes are from">
        <div className="w-[240px]">
          <TextInput ariaLabel="Quotes are from" placeholder="Your name or business" value={s.business} onChange={(business) => s.patch({ business: business.slice(0, 80) })} />
        </div>
      </Field>
      <div className="flex flex-col gap-1">
        <span>Lines under the name</span>
        <TextArea ariaLabel="Lines under the name" rows={3} placeholder={'Address, phone, email\nBusiness number'} value={s.contact} onChange={(contact) => s.patch({ contact: contact.slice(0, 400) })} />
      </div>
      <Field label="A quoted price holds for" hint="The quote says until when. 0 leaves that out.">
        <NumberInput ariaLabel="A quoted price holds for" value={s.validDays} onChange={(validDays) => s.patch({ validDays: Math.round(validDays) })} unit="days" min={0} max={365} decimals={0} width={118} />
      </Field>
      <div className="flex flex-col gap-1">
        <span>At the foot of every quote</span>
        <TextArea ariaLabel="At the foot of every quote" rows={2} placeholder="How to order and how to pay" value={s.footer} onChange={(footer) => s.patch({ footer: footer.slice(0, 600) })} />
      </div>
    </>
  )
}
