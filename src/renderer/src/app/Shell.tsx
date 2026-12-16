import { Zap } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { TOOLS } from './toolRegistry'

export function Shell(): ReactNode {
  const [activeId, setActiveId] = useState(TOOLS[0].id)
  const active = TOOLS.find((t) => t.id === activeId) ?? TOOLS[0]
  const Active = active.component

  return (
    <div className="flex h-full">
      <nav aria-label="Tools" className="flex w-[68px] shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2">
        <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-ink" title="Engraving Tools">
          <Zap size={18} strokeWidth={2.5} />
        </div>
        {TOOLS.map((tool) => {
          const Icon = tool.icon
          const current = tool.id === active.id
          return (
            <button
              key={tool.id}
              type="button"
              title={`${tool.name}: ${tool.description}`}
              aria-current={current ? 'page' : undefined}
              onClick={() => setActiveId(tool.id)}
              className={`flex w-[58px] flex-col items-center gap-1 rounded-md py-2 text-[10.5px] leading-tight transition-colors ${
                current ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-raised hover:text-text'
              }`}
            >
              <Icon size={19} />
              {tool.short}
            </button>
          )
        })}
      </nav>
      <div className="min-w-0 flex-1">
        <Active />
      </div>
    </div>
  )
}
