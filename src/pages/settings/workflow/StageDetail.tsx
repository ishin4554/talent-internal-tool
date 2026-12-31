import { defaultAvailability } from '../../../../shared/availability.ts'
import { uid } from '../../../../shared/defaults.ts'
import type { ScoreCriterion, Stage } from '../../../../shared/types.ts'
import { AvailabilitySettings } from './AvailabilitySettings.tsx'
import { addTransition, moveStage, newTargets, removeStage, type Flow } from './ops.ts'
import type { Selection } from './WorkflowCanvas.tsx'

interface Props {
  flow: Flow
  stage: Stage
  count: number
  onChange: (next: Flow) => void
  onSelect: (s: Selection) => void
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))

export function StageDetail({ flow, stage, count, onChange, onSelect }: Props) {
  const index = flow.stages.findIndex((s) => s.id === stage.id)
  const name = new Map(flow.stages.map((s) => [s.id, s.name || '（未命名）']))
  const setStage = (s: Stage) => onChange({ ...flow, stages: replaceAt(flow.stages, index, s) })
  const setCriterion = (ci: number, c: ScoreCriterion) => setStage({ ...stage, criteria: replaceAt(stage.criteria, ci, c) })
  const outgoing = flow.transitions.filter((t) => t.from === stage.id)
  const targets = newTargets(flow, stage.id)

  const today = () => new Date().toLocaleDateString('sv-SE')
  // A time survey does not score, so switching to it clears the scorecard; switching back starts an empty one.
  function setKind(kind: string) {
    if (kind === 'survey') setStage({ ...stage, criteria: [], availability: stage.availability ?? defaultAvailability(today()) })
    else setStage({ id: stage.id, name: stage.name, criteria: stage.criteria })
  }

  function connect(to: string) {
    const { next, id } = addTransition(flow, stage.id, to)
    onChange(next)
    onSelect({ kind: 'transition', id })
  }

  return (
    <div className="wf-detail" role="region" aria-label="狀態設定">
      <h3>「{stage.name || '未命名'}」狀態</h3>
      {index === 0 && <p className="muted small">報名送出後，人選會先進到這個狀態。</p>}
      <label className="field">
        <span>狀態名稱</span>
        <input value={stage.name} onChange={(e) => setStage({ ...stage, name: e.target.value })} />
      </label>
      <label className="field">
        <span>狀態類型</span>
        <select
          value={stage.availability ? 'survey' : 'normal'}
          disabled={count > 0}
          aria-describedby={count > 0 ? 'stage-kind-locked' : undefined}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="normal">一般（可以設定打分表）</option>
          <option value="survey">時間調查（收集可以面試的時段，不打分）</option>
        </select>
        {/* Switching drops the scorecard or the survey (and its links), so only while the stage is empty. */}
        {count > 0 && <small id="stage-kind-locked" className="muted">還有 {count} 位人選在這個狀態，移走後才能改類型。</small>}
      </label>
      <div className="row">
        <button className="btn" disabled={index === 0} onClick={() => onChange(moveStage(flow, stage.id, -1))}>往前移</button>
        <button className="btn" disabled={index === flow.stages.length - 1} onClick={() => onChange(moveStage(flow, stage.id, 1))}>往後移</button>
        <button
          className="link-btn danger"
          disabled={count > 0}
          title={count > 0 ? `還有 ${count} 位人選在這個狀態` : undefined}
          onClick={() => {
            onChange(removeStage(flow, stage.id))
            onSelect(null)
          }}
        >
          刪除狀態
        </button>
      </div>

      {stage.availability ? (
        <AvailabilitySettings
          flow={flow}
          stage={{ ...stage, availability: stage.availability }}
          onChange={(availability) => setStage({ ...stage, availability })}
          onSelect={onSelect}
        />
      ) : (
        <>
          <h4>打分表</h4>
          <p className="muted small">有打分項目時，進到這個狀態的人選就能被打分。</p>
          <div className="criteria">
            {stage.criteria.map((c, ci) => (
              <div key={c.id} className="row">
                <input aria-label="打分項目" value={c.label} onChange={(e) => setCriterion(ci, { ...c, label: e.target.value })} />
                <label className="inline">
                  滿分
                  <input type="number" min={1} max={10} value={c.max} onChange={(e) => setCriterion(ci, { ...c, max: Number(e.target.value) })} />
                </label>
                <button className="link-btn danger" onClick={() => setStage({ ...stage, criteria: stage.criteria.filter((x) => x.id !== c.id) })}>移除</button>
              </div>
            ))}
            <button className="link-btn" onClick={() => setStage({ ...stage, criteria: [...stage.criteria, { id: uid('c'), label: '', max: 5 }] })}>
              ＋ 打分項目
            </button>
          </div>
        </>
      )}

      <h4>可以切換到</h4>
      {outgoing.length === 0 && <p className="muted small">還沒有切換，人選會停在這個狀態。</p>}
      <ul className="wf-links">
        {outgoing.map((t) => (
          <li key={t.id}>
            <button className="link-btn" onClick={() => onSelect({ kind: 'transition', id: t.id })}>
              → {name.get(t.to)}
            </button>
            <span className="muted small">{t.actions.length > 0 ? `產生 ${t.actions.length} 封待寄信` : '不寄信'}</span>
          </li>
        ))}
      </ul>
      {targets.length > 0 && (
        <select aria-label="新增切換到" value="" onChange={(e) => e.target.value && connect(e.target.value)}>
          <option value="">＋ 新增切換到…</option>
          {targets.map((id) => <option key={id} value={id}>{name.get(id)}</option>)}
        </select>
      )}
    </div>
  )
}
