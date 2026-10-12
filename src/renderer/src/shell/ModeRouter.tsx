import type { ComponentProps } from 'react'
import { MiniView } from '../views/MiniView'
import { MediumView } from '../views/MediumView'
import { FullView } from '../views/FullView'
import type { LegacyLayout } from './mode'

type ModeRouterProps = ComponentProps<typeof FullView> & { layout: LegacyLayout }

/** Migration boundary: keep legacy presentations until each experience is built. */
export function ModeRouter({ layout, ...props }: ModeRouterProps) {
  if (layout === 'mini') return <MiniView onEdit={props.onEditTask} onDelete={props.onDeleteTask} />
  if (layout === 'medium') return <MediumView selectedDate={props.selectedDate} onSelectDate={props.onSelectDate} onEdit={props.onEditTask} onDelete={props.onDeleteTask} />
  return <FullView {...props} />
}
