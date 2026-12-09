import type { EventInput } from '../../../shared/eventConfig.ts'
import { uid } from '../../../shared/defaults.ts'
import type { ScoreCriterion, Stage } from '../../../shared/types.ts'
import type { Patch } from './EventSettings.tsx'

interface Props {
  draft: EventInput
  patch: Patch
  occupied: Set<string>
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, j) => (j === i ? item : x))
const swap = <T,>(list: T[], i: number, j: number) => list.map((x, k) => (k === i ? list[j] : k === j ? list[i] : x))

export function StagesEditor({ draft, patch, occupied }: Props) {
  const setStage = (i: number, s: Stage) => patch({ stages: replaceAt(draft.stages, i, s) })
  const remove = (id: string) =>
    patch({
      stages: draft.stages.filter((s) => s.id !== id),
      transitions: draft.transitions.filter((t) => t.from !== id && t.to !== id),
    })
  const setCriterion = (i: number, ci: number, c: ScoreCriterion) =>
    setStage(i, { ...draft.stages[i], criteria: replaceAt(draft.stages[i].criteria, ci, c) })

  return (
    <section className="settings-sec">
      <h2>招募流程狀態與打分表</h2>
      <p className="muted small">第一個狀態是報名後的起始狀態。為狀態加上打分項目，進到這個狀態的人選就能被打分。</p>
      <ol className="stage-edit-list">
        {draft.stages.map((s, i) => (
          <li key={s.id} className="stage-edit">
            <div className="row">
              <input aria-label="狀態名稱" value={s.name} onChange={(e) => setStage(i, { ...s, name: e.target.value })} />
              <button className="icon-btn" disabled={i === 0} onClick={() => patch({ stages: swap(draft.stages, i, i - 1) })} aria-label="上移">↑</button>
              <button className="icon-btn" disabled={i === draft.stages.length - 1} onClick={() => patch({ stages: swap(draft.stages, i, i + 1) })} aria-label="下移">↓</button>
              <button
                className="link-btn danger"
                disabled={occupied.has(s.id)}
                title={occupied.has(s.id) ? '還有人選在這個狀態' : undefined}
                onClick={() => remove(s.id)}
              >
                刪除
              </button>
            </div>
            <div className="criteria">
              {s.criteria.map((c, ci) => (
                <div key={c.id} className="row">
                  <input aria-label="打分項目" value={c.label} onChange={(e) => setCriterion(i, ci, { ...c, label: e.target.value })} />
                  <label className="inline">
                    滿分
                    <input type="number" min={1} max={10} value={c.max} onChange={(e) => setCriterion(i, ci, { ...c, max: Number(e.target.value) })} />
                  </label>
                  <button className="link-btn danger" onClick={() => setStage(i, { ...s, criteria: s.criteria.filter((x) => x.id !== c.id) })}>移除</button>
                </div>
              ))}
              <button className="link-btn" onClick={() => setStage(i, { ...s, criteria: [...s.criteria, { id: uid('c'), label: '', max: 5 }] })}>
                ＋ 打分項目
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button className="btn" onClick={() => patch({ stages: [...draft.stages, { id: uid('s'), name: '新狀態', criteria: [] }] })}>新增狀態</button>
    </section>
  )
}
