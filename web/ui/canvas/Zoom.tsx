import { useReactFlow, useViewport } from '@xyflow/react'
import { Minus, Plus, Maximize, Pause, Play } from 'lucide-react'
import type { useFlow } from './flow/Flow'

type Fit = NonNullable<Parameters<ReturnType<typeof useReactFlow>['fitView']>[0]>
const usual: Fit = { padding: '6%', maxZoom: 1.2 }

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
