                    try {
                      window.open(googleCalendarUrl(details), '_blank', 'noopener,noreferrer');
                    } catch (error) { setSheetError(error.message); }
                  }}>Google Calendar</button>
                </div>
              </>
            );
          })()}

          {sheet.type === 'share' && (
            <>
              <p className="court-sheet-copy">Copy the invitation below to share it in your group chat.</p>
              <textarea className="court-sheet-share" value={sheet.message}
                readOnly rows={5} onFocus={e => e.target.select()}/>
              <div className="court-sheet-actions single">
                <button type="button" className="primary-button" onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(sheet.message);
                    closeSheet();
                    toast('Invitation copied.');
                  } catch {
                    setSheetError('Select the invitation text and copy it manually.');
                  }
                }}><Copy size={16}/> Copy invitation</button>
              </div>
            </>
          )}
          {sheetError && <p className="court-sheet-error" role="alert">{sheetError}</p>}
        </BottomSheet>
      )}

      {notice && (
        <div className="toast">
          <Check size={16}/>{notice}
        </div>
      )}
    </div>
  );
}

function addHour(t) {
  const [h, m] = t.split(':').map(Number);

  return `${String((h + 1) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

createRoot(document.getElementById('root')).render(<App/>);
