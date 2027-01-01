import type { Flow } from './ops.ts'
import { layoutWorkflow, NODE_H, NODE_W } from './layout.ts'

export type Selection = { kind: 'stage' | 'transition'; id: string } | null

interface Props {
  flow: Flow
  selected: Selection
  counts: Map<string, number>
  errorStages: ReadonlySet<string>
  errorTransitions: ReadonlySet<string>
  onSelect: (s: Selection) => void
}

const isSel = (sel: Selection, kind: 'stage' | 'transition', id: string) => sel?.kind === kind && sel.id === id

export function WorkflowCanvas({ flow, selected, counts, errorStages, errorTransitions, onSelect }: Props) {
  const layout = layoutWorkflow(flow.stages, flow.transitions)
  const name = new Map(flow.stages.map((s) => [s.id, s.name || '（未命名）']))
  const first = layout.nodes[0]

  return (
    <div className="wf-scroll">
      <div className="wf-canvas" style={{ width: layout.width, height: layout.height }}>
        <svg width={layout.width} height={layout.height} aria-hidden="true">
          <defs>
            <marker id="wf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" className="wf-arrowhead" />
            </marker>
            <marker id="wf-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" className="wf-arrowhead on" />
            </marker>
          </defs>
          {first && (
            <path d={`M 6 ${first.y + NODE_H / 2} L ${first.x - 2} ${first.y + NODE_H / 2}`} className="wf-entry" markerEnd="url(#wf-arrow)" />
          )}
          {layout.edges.map((e) => {
            const on = isSel(selected, 'transition', e.transition.id)
            return (
              <g key={e.transition.id} className={`wf-edge${on ? ' on' : ''}`} onClick={() => onSelect({ kind: 'transition', id: e.transition.id })}>
                <path d={e.path} className="wf-hit" />
                <path d={e.path} className="wf-line" markerEnd={`url(#${on ? 'wf-arrow-on' : 'wf-arrow'})`} />
              </g>
            )
          })}
        </svg>
        {first && (
          <span className="wf-entry-label" style={{ left: 6, top: first.y + NODE_H / 2 - 24 }}>報名</span>
        )}
        {layout.nodes.map((n) => {
          const count = counts.get(n.stage.id) ?? 0
          const crit = n.stage.criteria.length
          return (
            <button
              key={n.stage.id}
              type="button"
              className={`wf-node${isSel(selected, 'stage', n.stage.id) ? ' on' : ''}${errorStages.has(n.stage.id) ? ' has-error' : ''}`}
              style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
              aria-label={`${name.get(n.stage.id)} 狀態`}
              aria-pressed={isSel(selected, 'stage', n.stage.id)}
              onClick={() => onSelect({ kind: 'stage', id: n.stage.id })}
            >
              <strong>{name.get(n.stage.id)}</strong>
              <span>
                {n.stage.availability ? '時間調查' : crit > 0 ? `打分 ${crit} 項` : '不打分'}
                {count > 0 && <em>{count} 人</em>}
              </span>
            </button>
          )
        })}
        {layout.edges.map((e) => {
          const mails = e.transition.actions.length
          return (
            <button
              key={e.transition.id}
              type="button"
              className={`wf-chip${mails > 0 ? ' has-mail' : ''}${isSel(selected, 'transition', e.transition.id) ? ' on' : ''}${errorTransitions.has(e.transition.id) ? ' has-error' : ''}`}
              style={{ left: e.label.x, top: e.label.y }}
              aria-label={`${name.get(e.transition.from)} → ${name.get(e.transition.to)}`}
              aria-pressed={isSel(selected, 'transition', e.transition.id)}
              title={mails > 0 ? `切換時產生 ${mails} 封待寄信` : '切換時不寄信'}
              onClick={() => onSelect({ kind: 'transition', id: e.transition.id })}
            >
              {mails > 0 ? `${mails} 封信` : ''}
            </button>
          )
        })}
      </div>
    </div>
  )
}
