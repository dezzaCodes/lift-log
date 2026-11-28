/* Lift Log: reconcile this phone's sets with the signed-in account (Firestore).

   Runs once each time you sign in or open the app signed in, on the first
   server snapshot. After that Firestore is the source of truth and every change
   is written straight through (it queues writes while offline).

   reconcile(localSets, localDeleted, cloudSets, knownIds) → { sets, upload, remove }
     localSets     sets on this phone
     localDeleted  { id: ts } sets deleted on this phone while signed out
     cloudSets     sets in the account right now
     knownIds      ids this phone saw in the account last time (to spot sets
                   deleted on another device while this phone was away)

   Pure function: unit-tested in Node. */
(function (root) {
  'use strict';

  function validSet(s) {
    return !!s && typeof s.id === 'string' && typeof s.exercise === 'string' &&
      typeof s.ts === 'number' && isFinite(s.ts) &&
      typeof s.reps === 'number' && isFinite(s.reps) && s.reps > 0 &&
      typeof s.weightKg === 'number' && isFinite(s.weightKg) && s.weightKg >= 0 &&
      (s.unit === 'reps' || s.unit === 'sec');
  }

  function clean(s) {
    return { id: s.id, exercise: s.exercise, weightKg: s.weightKg, reps: s.reps, unit: s.unit, ts: s.ts };
  }

  function reconcile(localSets, localDeleted, cloudSets, knownIds) {
    var deleted = localDeleted && typeof localDeleted === 'object' ? localDeleted : {};
    var known = {};
    (knownIds || []).forEach(function (id) { known[id] = 1; });

    var cloud = {};
    (cloudSets || []).forEach(function (s) { if (validSet(s)) cloud[s.id] = clean(s); });

    // Deleted on this phone while signed out → delete in the account too.
    var remove = Object.keys(deleted).filter(function (id) { return cloud[id]; });
    remove.forEach(function (id) { delete cloud[id]; });

    // Only on this phone: new (upload it) unless the account used to have it,
    // which means it was deleted on another device (drop it).
    var upload = [];
    (localSets || []).forEach(function (s) {
      if (!validSet(s) || cloud[s.id] || deleted[s.id] || known[s.id]) return;
      var c = clean(s);
      upload.push(c);
      cloud[s.id] = c;
    });

    var sets = Object.keys(cloud).map(function (k) { return cloud[k]; })
      .sort(function (a, b) { return a.ts - b.ts || (a.id < b.id ? -1 : 1); });
    return { sets: sets, upload: upload, remove: remove };
  }

  var api = { reconcile: reconcile, validSet: validSet };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LiftSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
