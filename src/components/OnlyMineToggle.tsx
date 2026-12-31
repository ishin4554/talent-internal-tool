/** "Only candidates waiting for my score": shared by the board and the list so the choice carries over. */
export function OnlyMineToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="only-mine small">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      只看待我打分
    </label>
  )
}
