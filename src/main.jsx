                  (_, i) => i + 1
                ).map(n => (
                  <button
                    type="button"
                    key={n}
                    className={
                      Number(form.courts) === n
                        ? 'court-option active'
                        : 'court-option'
                    }
                    onClick={() =>
                      setForm({ ...form, courts: String(n) })
                    }
                  >
                    {n}
                  </button>
                ))}
              </div>

              <div className="capacity-note">
                <Users size={16}/>
                <span>
                  Up to <strong>{Number(form.courts) * 5} players</strong> at any one time
                </span>
              </div>

              <button
                className="primary-button submit-button"
                type="submit"
                disabled={creating}
              >
                {creating ? 'Creating event…' : 'Create event'}
                {!creating && <ArrowLeft className="arrow-flip" size={17}/>}
              </button>
            </form>
          </div>
        </div>
      )}

      {createdEvent && (
        <div className="modal-backdrop organiser-token-backdrop">
          <div className="modal organiser-token-modal">
            <div className="modal-head">
              <div>
                <div className="eyebrow">
                  {createdEvent.merged ? 'SESSION UPDATED' : 'SUCCESS'}
                </div>
                <h2>
                  {createdEvent.merged
                    ? 'Courts added successfully'
                    : 'Event created successfully'}
                </h2>
              </div>

              <div className="success-icon">
                <ShieldCheck size={26}/>
              </div>
            </div>
