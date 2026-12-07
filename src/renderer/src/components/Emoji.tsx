// Telegram's animated emoji (from github.com/Tarikul-Islam-Anik/Telegram-Animated-Emojis; the art is
// Telegram's), bundled so they show without the internet. Decoration only: screen readers skip them.
import { cn } from '@/lib/utils'
import compass from '@/assets/emoji/compass.webp'
import fox from '@/assets/emoji/fox.webp'
import inbox from '@/assets/emoji/inbox.webp'
import magnifier from '@/assets/emoji/magnifier.webp'
import megaphone from '@/assets/emoji/megaphone.webp'
import memo from '@/assets/emoji/memo.webp'
import partyPopper from '@/assets/emoji/party-popper.webp'
import rocket from '@/assets/emoji/rocket.webp'
import sparkles from '@/assets/emoji/sparkles.webp'
import testTube from '@/assets/emoji/test-tube.webp'
import thinking from '@/assets/emoji/thinking.webp'

const EMOJI = { compass, fox, inbox, magnifier, megaphone, memo, 'party-popper': partyPopper, rocket, sparkles, 'test-tube': testTube, thinking }
export type EmojiName = keyof typeof EMOJI

export function Emoji({ name, className }: { name: EmojiName; className?: string }) {
  return <img src={EMOJI[name]} alt="" aria-hidden draggable={false} className={cn('inline-block size-5 shrink-0 select-none', className)} />
}
