import { useReactFlow, useViewport } from '@xyflow/react'
import { Minus, Plus, Maximize, Pause, Play } from 'lucide-react'
import type { useFlow } from './flow/Flow'

export type Fit = NonNullable<Parameters<ReturnType<typeof useReactFlow>['fitView']>[0]>
// The controls at the bottom left stay clear of the map.
export const usual = {
  padding: { x: '4%', top: '12px', bottom: '72px' },
  minZoom: 0.15,
  maxZoom: 1.15,
} satisfies Fit

export function Zoom({ flow, options = usual }: { flow: ReturnType<typeof useFlow>; options?: Fit }) {
  const { zoomIn, zoomOut, fitView } = useReactFlow()
  const { zoom } = useViewport()
  return (
    <div className="zoom">
      <button title="Zoom out" onClick={() => zoomOut()}>
        <Minus />
      </button>
      <span>{Math.round(zoom * 100)}%</span>
      <button title="Zoom in" onClick={() => zoomIn()}>
        <Plus />
      </button>
      <i />
      <button title="Fit to screen" onClick={() => fitView(options)}>
        <Maximize />
      </button>
      {flow.allowed && (
        <button title={flow.on ? 'Pause flow' : 'Play flow'} onClick={flow.toggle}>
          {flow.on ? <Pause /> : <Play />}
        </button>
      )}
    </div>
  )
}
