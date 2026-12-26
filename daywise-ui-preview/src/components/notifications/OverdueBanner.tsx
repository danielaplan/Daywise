import Icon from '../Icons'

export default function OverdueBanner({ count, onReview, onLater }: {
  count: number; onReview: () => void; onLater: () => void
}) {
  return (
    <section className="dw-overdue" aria-label="Overdue reminder">
      <span className="dw-overdue__icon"><Icon name="clock" size={20} /></span>
      <div className="dw-overdue__text">
        <strong>{count} {count === 1 ? 'task is' : 'tasks are'} overdue</strong>
        <span>Review what needs a new plan.</span>
      </div>
      <div className="dw-overdue__actions">
        <button type="button" className="btn btn-primary" onClick={onReview}>Review tasks</button>
        <button type="button" className="btn btn-secondary" onClick={onLater}>Later</button>
      </div>
    </section>
  )
}
