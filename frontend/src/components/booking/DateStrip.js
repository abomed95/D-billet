import { dayParts, formatDayLong } from '../../lib/format';

/** One chip per day. Days without a departure stay visible but unusable. */
const DateStrip = ({ days, value, onChange, onMore, loadingMore }) => (
  <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Date de départ">
    {days.map((day) => {
      const { weekday, day: number, month } = dayParts(day.date);
      const selected = day.date === value;
      return (
        <button
          key={day.date}
          type="button"
          disabled={!day.has_service}
          aria-pressed={selected}
          title={`${formatDayLong(day.date)}${day.has_service ? '' : ', pas de départ'}`}
          onClick={() => onChange(day.date)}
          data-testid={`date-${day.date}`}
          className={`flex w-[68px] shrink-0 flex-col items-center rounded-xl border py-2.5 leading-tight transition-colors ${
            selected
              ? 'border-primary bg-primary text-primary-foreground'
              : day.has_service
                ? 'border-input bg-card hover:border-primary'
                : 'cursor-not-allowed border-transparent bg-muted text-muted-foreground'
          }`}
        >
          <span className="text-xs font-semibold">{weekday}</span>
          <span className={`text-xl font-extrabold ${day.has_service ? '' : 'line-through decoration-2'}`}>{number}</span>
          <span className="text-xs font-semibold">{month}</span>
        </button>
      );
    })}
    {onMore && (
      <button type="button" onClick={onMore} disabled={loadingMore} className="w-[84px] shrink-0 rounded-xl border border-dashed border-input px-2 text-sm font-bold text-primary hover:border-primary">
        {loadingMore ? 'Chargement…' : 'Plus de dates'}
      </button>
    )}
  </div>
);

export default DateStrip;
