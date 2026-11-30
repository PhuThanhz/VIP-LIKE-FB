/**
 * Atomic in-process KPI slot coordinator for parallel Via workers.
 * Prevents concurrent Vias from clicking the final Like simultaneously and overshooting targetLikes.
 */
function createKpiCoordinator(target) {
  const goal = Math.max(0, parseInt(target, 10) || 0);
  let confirmed = 0;
  let reserved = 0;

  return {
    get target() {
      return goal;
    },
    get confirmed() {
      return confirmed;
    },
    get reserved() {
      return reserved;
    },
    isEnabled() {
      return goal > 0;
    },
    isReached() {
      return goal > 0 && confirmed >= goal;
    },
    isFull() {
      return goal > 0 && confirmed + reserved >= goal;
    },
    seedConfirmed(count) {
      confirmed = Math.max(0, parseInt(count, 10) || 0);
    },
    tryReserve() {
      if (goal > 0 && confirmed + reserved >= goal) {
        return null;
      }
      reserved += 1;
      let released = false;
      return (succeeded = false) => {
        if (released) return;
        released = true;
        reserved = Math.max(0, reserved - 1);
        if (succeeded) confirmed += 1;
      };
    },
  };
}

module.exports = { createKpiCoordinator };
