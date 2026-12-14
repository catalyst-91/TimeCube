'use strict';

(() => {
  function projectRundown(cues, index, clock, plannedStart, active, remaining) {
    let cursor = Math.max(clock, plannedStart || clock);
    return cues.slice(index).map((cue, offset) => {
      if (!offset && active) {
        cursor = clock + Math.max(0, remaining);
        return { start: null, lateBy: 0, end: cursor };
      }
      const fixed = cue.fixedStart ? new Date(cue.fixedStart).getTime() : NaN;
      const start = Number.isFinite(fixed) ? Math.max(cursor, fixed) : cursor;
      const lateBy = Number.isFinite(fixed) ? Math.max(0, start - fixed) : 0;
      cursor = start + cue.minutes * 60000;
      return { start, lateBy, end: cursor };
    });
  }

  if (typeof module !== 'undefined') module.exports = { projectRundown };
  if (typeof window !== 'undefined') window.timeCubeProject = projectRundown;
})();
