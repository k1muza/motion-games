// Top-level display document owns the screen lock, independent of the games.
// No fake video, polling input events or global power-management changes.
export function createScreenWakeLock({doc, nav, secure, report}) {
  let enabled = false, lock = null, pending = false, generation = 0;
  let status = 'inactive';
  function publish(next, force = false) {
    if (force || next !== status) { status = next; report(next); }
  }
  function visible() { return doc.visibilityState === 'visible'; }
  async function release() {
    const old = lock;
    lock = null;
    if (old && !old.released) {
      try { await old.release(); } catch (_) {}
    }
  }
  async function request() {
    if (!enabled) return;
    if (!secure) { publish('insecure'); return; }
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
      publish('unsupported'); return;
    }
    if (!visible()) { publish('released'); return; }
    if (pending || (lock && !lock.released)) return;
    const epoch = generation;
    pending = true;
    publish('pending');
    try {
      const sentinel = await nav.wakeLock.request('screen');
      if (epoch !== generation || !enabled || !visible()) {
        try { await sentinel.release(); } catch (_) {}
        return;
      }
      if (sentinel.released) { publish('released'); return; }
      lock = sentinel;
      sentinel.addEventListener('release', () => {
        if (lock !== sentinel) return;
        lock = null;
        publish(enabled ? 'released' : 'inactive');
      });
      publish('active');
    } catch (_) {
      if (epoch === generation && enabled) publish('denied');
    } finally { pending = false; }
  }
  function setEnabled(value) {
    if (value !== enabled) {
      generation++;
      enabled = value;
    }
    if (!enabled) { void release(); publish('inactive'); return; }
    // Re-report status on reconnect even if the lock did not change.
    publish(status, true);
    void request();
  }
  function visibilityChanged() {
    if (!visible()) {
      generation++;
      void release();
      publish(enabled ? 'released' : 'inactive');
    } else void request();
  }
  doc.addEventListener('visibilitychange', visibilityChanged);
  return {
    setEnabled,
    retry: request,
    get status() { return status; },
    dispose() {
      setEnabled(false);
      doc.removeEventListener('visibilitychange', visibilityChanged);
    }
  };
}
