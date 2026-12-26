import type { TraceStep } from '../types'

function body(step: TraceStep): string {
  if (step.type === 'tool_call') return JSON.stringify(step.params ?? {})
  if (step.type === 'tool_result') return typeof step.result === 'string' ? step.result : JSON.stringify(step.result)
  if (step.type === 'tool_error') return step.error ?? ''
  return step.text ?? ''
}

function label(step: TraceStep): string {
  switch (step.type) {
    case 'tool_call':
      return `→ ${step.tool}`
    case 'tool_result':
      return `${step.tool} returned (${step.elapsedMs}ms)`
    case 'tool_error':
      return `${step.tool} failed (${step.elapsedMs}ms)`
    case 'final_answer':
      return 'final answer'
  }
}

export default function TraceStepView({ step }: { step: TraceStep }) {
  return (
    <div className={`step step_${step.type}`}>
      <div className="step_label">{label(step)}</div>
      <div className="step_body mono">{body(step)}</div>
    </div>
  )
}
