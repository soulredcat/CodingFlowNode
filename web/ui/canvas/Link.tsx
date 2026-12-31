import { BaseEdge, type EdgeProps } from '@xyflow/react'
import type { Drawing } from './routing/paths'

export function Link(props: EdgeProps) {
  const { path, spot } = props.data!.drawing as Drawing
  return (
    <BaseEdge
      path={path}
      labelX={spot.x}
      labelY={spot.y}
      label={props.label}
      labelStyle={props.labelStyle}
      labelBgStyle={props.labelBgStyle}
      labelBgPadding={props.labelBgPadding}
      labelBgBorderRadius={props.labelBgBorderRadius}
      style={props.style}
      markerEnd={props.markerEnd}
      interactionWidth={16}
    />
  )
}
