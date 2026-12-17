// Cards that fold down to one row: their title and what they need at hand.
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** Whether a card is folded, remembered per card between visits. Until it is folded or unfolded by hand, `start` says. */
export function useFolded(id: string, start = false): [boolean, (folded?: boolean) => void] {
  const key = `bridge.folded.${id}`
  const [chosen, choose] = useState(() => localStorage.getItem(key))
  const folded = chosen === null ? start : chosen === '1'
  return [
    folded,
    (to = !folded) => {
      localStorage.setItem(key, to ? '1' : '0')
      choose(to ? '1' : '0')
    }
  ]
}

/** The arrow at the end of a card's header that folds the card. */
export function FoldButton({ folded, onToggle }: { folded: boolean; onToggle: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-expanded={!folded} aria-label={folded ? t('Expand') : t('Collapse')} onClick={onToggle}>
          <ChevronDown className={cn('transition-transform', folded && '-rotate-90 rtl:rotate-90')} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{folded ? t('Expand') : t('Collapse')}</TooltipContent>
    </Tooltip>
  )
}

/** A card title that folds the card when clicked, like its arrow. */
export const foldTitle = 'flex min-w-0 cursor-pointer items-center gap-2 select-none'
/** A folded card is just its header: one row, title and buttons centred on each other. */
export const foldedCard = 'py-3'
export const foldedHeader = 'grid-rows-1 items-center *:data-[slot=card-action]:row-span-1 *:data-[slot=card-action]:self-center'
