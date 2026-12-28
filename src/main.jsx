<>
  <section className="events-section">
    <div className="section-head">
      <div>
        <div className="eyebrow">COURT CLUB</div>
        <h2>Available sessions</h2>
      </div>
    </div>

    {loading ? (
      <div className="empty-state">Loading sessions…</div>
    ) : visible.length === 0 ? (
      <div className="empty-state">
        <CalendarDays size={28}/>
        <strong>No sessions available yet.</strong>
        <span>Be the first to organise a game.</span>
      </div>
    ) : (
      <div className="event-grid">
        {visible.map(e => {
          const c = counts(e);
          return (
            <article
              className="event-card"
              key={e.id}
              onClick={() => {
                setSelected(e.id);
                history.replaceState({}, '', `?event=${e.id}`);
              }}
            >
              <div className="card-date">
                <CalendarDays size={15}/>
                {fmtShort(e.event_date)}
              </div>
              <h3>{e.start_time.slice(0,5)} – {e.end_time.slice(0,5)}</h3>
              <div className="card-location">
                <MapPin size={15}/>{e.location}
              </div>
              <div className="card-bottom">
                <span><Users size={15}/>{e.courts} courts</span>
                <strong className={c.available===0?'full':''}>
                  {c.available===0?'Full':`${c.available} spaces available`}
                </strong>
              </div>
              <div className="dual-meter">
                <i style={{width:`${c.first/c.cap*100}%`}}/>
                <i style={{width:`${c.second/c.cap*100}%`}}/>
              </div>
              <div className="meter-labels">
                <span>1st half: {c.cap-c.first} free</span>
                <span>2nd half: {c.cap-c.second} free</span>
              </div>
            </article>
          );
        })}
      </div>
    )}
  </section>
</>
{!active && (
  <div className="fixed-create">
    <button
      className="primary-button"
      onClick={() => setModal(true)}
    >
      <Plus size={20}/>
      Create a new event
    </button>
  </div>
)}
