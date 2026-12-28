import Icon from '../Icons'

export default function OverdueBanner({ count, onReview, onLater, inline }: {
  inline?: boolean; count: number; onReview: () => void; onLater: () => void
}) {
  return (
    <section className="dw-overdue" aria-label="Overdue reminder">
      <span className="dw-overdue__icon"><Icon name={inline ? 'alert' : 'clock'} size={20} /></span>
      <div className="dw-overdue__text">
        <strong>{count} {count === 1 ? 'task is' : 'tasks are'} overdue{inline && ' from earlier'}</strong>
        {inline ? <span> · Action required</span> : <span>Review what needs a new plan.</span>}
      </div>
      <div className="dw-overdue__actions">
        <button type="button" className="btn btn-primary" onClick={onReview}>
          {inline ? <>Review {count} {count === 1 ? 'task' : 'tasks'} <Icon name="arrow-right" size={15}/></> : 'Review tasks'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onLater} aria-label={inline ? 'Remind me later' : undefined} title={inline ? 'Remind me later' : undefined}>{inline ? <Icon name="x" size={16}/> : 'Later'}</button>
      </div>
    </section>
  )
}
