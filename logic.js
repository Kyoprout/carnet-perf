/* logic.js — Logique pure (aucun DOM) : dates, arrondis, double progression,
 * tendance, 1RM, statistiques d'assiduité. Exposé via l'objet global `Logic`. */
const Logic = (() => {
  'use strict';

  /* ---------- Nombres ---------- */
  // Arrondi au 0,5 kg le plus proche.
  const round05 = (n) => Math.round(n * 2) / 2;

  // Affichage kg à la française (virgule, pas de décimale inutile).
  const fmtKg = (n) => {
    const r = round05(n);
    return (Number.isInteger(r) ? String(r) : r.toFixed(1)).replace('.', ',');
  };

  // 1RM estimé — Epley : 1RM = poids × (1 + reps/30).
  const epley1RM = (weight, reps) => round05(weight * (1 + reps / 30));

  /* ---------- Dates (tout en local, format YYYY-MM-DD) ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => toISO(new Date());
  const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const c = new Date(d); c.setDate(c.getDate() + n); return c; };

  // Clé de semaine = date (ISO) du lundi de la semaine (semaine à la française).
  const weekKey = (d) => {
    const day = (d.getDay() + 6) % 7; // 0 = lundi … 6 = dimanche
    return toISO(addDays(d, -day));
  };

  const fmtDateShort = (iso) =>
    parseISO(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

  // Date relative compacte : "aujourd'hui", "hier", "il y a 5 j", "il y a 3 sem".
  const daysSince = (iso) => Math.round((parseISO(todayISO()) - parseISO(iso)) / 86400000);
  const fmtAgo = (iso) => {
    const d = daysSince(iso);
    if (d <= 0) return "aujourd'hui";
    if (d === 1) return 'hier';
    if (d < 7) return `il y a ${d} j`;
    return `il y a ${Math.round(d / 7)} sem`;
  };

  /* ---------- Blocs (rotation des exercices tous les 2 mois) ---------- */
  // Ajout de mois calendaire avec jour borné (31 janv + 1 mois → 28/29 févr).
  const addMonths = (d, n) => {
    const c = new Date(d);
    const day = c.getDate();
    c.setDate(1);
    c.setMonth(c.getMonth() + n);
    const dim = new Date(c.getFullYear(), c.getMonth() + 1, 0).getDate();
    c.setDate(Math.min(day, dim));
    return c;
  };

  // Index du bloc courant (0, 1, 2…) : un bloc = 2 mois calendaires depuis le départ.
  const blockIndex = (startISO) => {
    const start = parseISO(startISO);
    const today = parseISO(todayISO());
    let n = 0;
    while (addMonths(start, (n + 1) * 2) <= today) n++;
    return n;
  };

  // Date (ISO) de la prochaine rotation d'exercices.
  const nextRotationISO = (startISO) =>
    toISO(addMonths(parseISO(startISO), (blockIndex(startISO) + 1) * 2));

  const daysUntil = (iso) => Math.round((parseISO(iso) - parseISO(todayISO())) / 86400000);

  /* ---------- Séries ----------
   * Nouvelles entrées : { sets:[8,8,7] } (reps ou secondes par série).
   * Compat : anciennes entrées { reps } / { seconds } lues comme une série unique.
   */
  const setsOf = (entry) => {
    if (!entry) return [];
    if (entry.sets && entry.sets.length) return entry.sets;
    if (entry.reps != null) return [entry.reps];
    if (entry.seconds != null) return [entry.seconds];
    return [];
  };
  const minSet = (entry) => { const s = setsOf(entry); return s.length ? Math.min(...s) : null; };
  const maxSet = (entry) => { const s = setsOf(entry); return s.length ? Math.max(...s) : null; };

  /* ---------- Tendance ---------- */
  // Score de progression selon le type (meilleure série pour comparer deux séances).
  const scoreOf = (ex, entry) => {
    if (!entry) return null;
    const best = maxSet(entry);
    if (best == null) return null;
    if (ex.type === 'charge') return (entry.weight || 0) * (1 + best / 30);
    if (ex.type === 'reps' || ex.type === 'hold') return best;
    return null;
  };

  // 'up' | 'down' | 'flat' | null (null si moins de 2 entrées).
  const trend = (ex, history) => {
    if (!history || history.length < 2) return null;
    const a = scoreOf(ex, history[history.length - 2]);
    const b = scoreOf(ex, history[history.length - 1]);
    if (a == null || b == null) return null;
    if (b > a + 1e-9) return 'up';
    if (b < a - 1e-9) return 'down';
    return 'flat';
  };

  /* ---------- Records ---------- */
  // Meilleure perf de l'historique : { entry, score, date } — date = jour où le
  // record a été établi (une égalité ultérieure n'est pas un nouveau record).
  const bestRecord = (ex, history) => {
    if (!history || !history.length) return null;
    let best = null, bestScore = -Infinity;
    for (const e of history) {
      const s = scoreOf(ex, e);
      if (s == null) continue;
      if (s > bestScore + 1e-9) { bestScore = s; best = e; }
    }
    return best ? { entry: best, score: bestScore, date: best.date } : null;
  };

  /* ---------- Stagnation ----------
   * Nombre d'entrées consécutives en fin d'historique sans NOUVEAU record de
   * score (meilleur score jamais atteint). Un vrai plateau, pas une oscillation.
   */
  const STALL_THRESHOLD = 3;
  const stallCount = (ex, history) => {
    if (!history || history.length < 2) return 0;
    let best = -Infinity, prev = null, count = 0;
    for (const e of history) {
      const s = scoreOf(ex, e);
      if (s == null) continue;
      // Grosse baisse (> 7 %) vs la séance précédente = décharge ou variante
      // durcie volontaire → nouveau cycle : on repart de ce niveau, compteur à 0.
      if (prev != null && s < prev * 0.93) { best = s; count = 0; prev = s; continue; }
      if (s > best + 1e-9) { best = s; count = 0; }
      else count++;
      prev = s;
    }
    return count;
  };

  /* ---------- Projection des prochaines séances (double progression itérée) ---------- */
  // À partir d'un point {weight, reps}, déroule `steps` séances si tout se passe bien.
  const projectCharge = (ex, start, steps = 3) => {
    const high = ex.low + (ex.cat === 'coiffe' ? 3 : 2);
    const inc = ex.cat === 'coiffe' ? Math.min(ex.inc, 1) : ex.inc;
    const out = [];
    let w = start.weight, r = start.reps;
    for (let i = 0; i < steps; i++) {
      if (r < high) r += 1;
      else { w = round05(w + inc); r = ex.low; }
      out.push({ weight: w, reps: r });
    }
    return out;
  };

  /* ---------- Résumé du dernier log (pour l'affichage "Dernier :") ---------- */
  const lastLabel = (ex, history) => {
    if (!history || !history.length) return null;
    const e = history[history.length - 1];
    const sets = setsOf(e).join('·');
    if (ex.type === 'charge') return `${fmtKg(e.weight)} kg × ${sets}`;
    if (ex.type === 'reps')   return `${sets} reps`;
    if (ex.type === 'hold')   return `${sets} s`;
    return null;
  };

  /* ---------- Double progression / suggestion ---------- */
  // Renvoie { text, reminders:[...], prefill:{weight?,reps?,seconds?}, oneRM?:number }
  const suggest = (ex, history) => {
    const last = history && history.length ? history[history.length - 1] : null;
    const reminders = [];
    if (ex.cat === 'explosif') reminders.push('Garde une exécution explosive — si la vitesse chute, tu ne montes pas.');
    if (ex.cat === 'coiffe')   reminders.push('Reste léger, priorité contrôle (épaule) — incréments minimes.');
    if (ex.note)               reminders.push(ex.note);

    // ----- Type charge : double progression + réaction à la stagnation -----
    if (ex.type === 'charge') {
      const high = ex.low + (ex.cat === 'coiffe' ? 3 : 2);
      const stalls = stallCount(ex, history);
      let out;
      if (!last) {
        out = {
          text: `Prends un poids que tu tiens en ${ex.low} reps avec 2 en réserve.`,
          prefill: { weight: '', reps: ex.low },
        };
      } else if (daysSince(last.date) > 42) {
        // Longue pause (rotation de bloc, blessure…) : on reprend un cran en dessous.
        const w = round05(last.weight * 0.9);
        out = {
          text: `Pas touché depuis ${fmtAgo(last.date).replace('il y a ', '')} — reprends à ${fmtKg(w)} kg (−10 %) et remonte vite.`,
          prefill: { weight: w, reps: ex.low },
          resumed: true,
        };
      } else if (stalls >= STALL_THRESHOLD) {
        // Plateau : on réagit au lieu d'insister.
        if (ex.cat === 'coiffe') {
          // Stagner sur la coiffe est normal et souhaitable : on ne décharge pas, on ne force pas.
          out = {
            text: `${stalls} séances au même niveau — normal pour la coiffe : reste à ${fmtKg(last.weight)} kg, priorité contrôle.`,
            prefill: { weight: last.weight, reps: Math.min(minSet(last), high) },
            stalled: true, noPlan: true,
          };
        } else {
          // Décharge classique : −10 %, retour à `low` reps, on reconstruit rep par rep.
          const w = round05(last.weight * 0.9);
          out = {
            text: `Ça stagne depuis ${stalls} séances — décharge à ${fmtKg(w)} kg (−10 %) et reconstruis rep par rep.`,
            prefill: { weight: w, reps: ex.low },
            stalled: true,
          };
          if (ex.cat === 'explosif') reminders.push('Profite de la décharge pour retrouver de la vitesse maximale.');
        }
      } else if (minSet(last) < high) {
        // La série la plus faible n'a pas atteint la cible haute : même charge, +1 rep.
        const wk = minSet(last);
        out = {
          text: `Garde ${fmtKg(last.weight)} kg — vise ${wk + 1} reps sur toutes les séries (jusqu'à ${high}).`,
          prefill: { weight: last.weight, reps: wk + 1 },
        };
      } else {
        // Toutes les séries à la cible haute : on monte la charge, retour à `low` reps.
        const inc = ex.cat === 'coiffe' ? Math.min(ex.inc, 1) : ex.inc; // coiffe : incrément plafonné
        const w = round05(last.weight + inc);
        out = {
          text: `Objectif atteint — monte à ${fmtKg(w)} kg et redescends à ${ex.low} reps.`,
          prefill: { weight: w, reps: ex.low },
        };
      }
      out.reminders = reminders;
      // 1RM estimé : uniquement mouvements composés/explosifs (meilleure série).
      if (last && (ex.cat === 'compose' || ex.cat === 'explosif')) {
        out.oneRM = epley1RM(last.weight, maxSet(last));
      }
      // Plan des prochaines séances si on connaît le point de départ.
      if (!out.noPlan && typeof out.prefill.weight === 'number') {
        out.plan = projectCharge(ex, out.prefill, 3);
      }
      return out;
    }

    // ----- Type reps : on progresse en répétitions -----
    if (ex.type === 'reps') {
      if (!last) return { text: `Vise ${ex.low} reps propres.`, prefill: { reps: ex.low }, reminders };
      const stalls = stallCount(ex, history);
      const wk = minSet(last);
      if (stalls >= STALL_THRESHOLD) {
        return {
          text: `${stalls} séances au même nombre — durcis l'exercice (hauteur, amplitude, tempo) plutôt que forcer le compte.`,
          prefill: { reps: wk }, reminders, stalled: true,
        };
      }
      return { text: `Ajoute une rep — vise ${wk + 1} sur toutes les séries.`, prefill: { reps: wk + 1 }, reminders };
    }

    // ----- Type hold (gainage) : +5 s quand la cible est tenue -----
    if (ex.type === 'hold') {
      if (!last) return { text: `Tiens ${ex.low} s en contrôle.`, prefill: { seconds: ex.low }, reminders };
      const stalls = stallCount(ex, history);
      const wk = minSet(last);
      if (stalls >= STALL_THRESHOLD) {
        return {
          text: `${stalls} séances au même temps — durcis la position (levier, surface instable) plutôt que rallonger.`,
          prefill: { seconds: wk }, reminders, stalled: true,
        };
      }
      if (wk < ex.low)
        return { text: `Reviens à la cible : tiens ${ex.low} s.`, prefill: { seconds: ex.low }, reminders };
      const s = wk + 5;
      return { text: `Tenu ${wk} s — vise ${s} s (+5 s).`, prefill: { seconds: s }, reminders };
    }

    // ----- Type mob : simple coche -----
    return { text: 'Coche « fait » après la mobilité.', prefill: {}, reminders };
  };

  /* ---------- Assiduité ----------
   * done = liste de { date:'YYYY-MM-DD', sessionId }
   */
  const sessionsThisMonth = (done) => {
    const now = new Date();
    return done.filter((s) => {
      const d = parseISO(s.date);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }).length;
  };

  // Série de semaines consécutives (avec ≥ 1 séance). Tolérance : la semaine en
  // cours pas encore entamée ne casse pas la série.
  const weekStreak = (done) => {
    const keys = new Set(done.map((s) => weekKey(parseISO(s.date))));
    let cur = weekKey(new Date());
    if (!keys.has(cur)) cur = weekKey(addDays(parseISO(cur), -7)); // grâce pour la semaine en cours
    let streak = 0;
    while (keys.has(cur)) { streak++; cur = weekKey(addDays(parseISO(cur), -7)); }
    return streak;
  };

  // Bande d'activité des N derniers jours (par défaut 21), du plus ancien au plus récent.
  const activityBand = (done, days = 21) => {
    const active = new Set(done.map((s) => s.date));
    const out = [];
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const iso = toISO(addDays(today, -i));
      out.push({ date: iso, active: active.has(iso), isToday: i === 0 });
    }
    return out;
  };

  // La séance a-t-elle été cochée cette semaine ?
  const doneThisWeek = (done, sessionId) => {
    const wk = weekKey(new Date());
    return done.some((s) => s.sessionId === sessionId && weekKey(parseISO(s.date)) === wk);
  };

  const doneToday = (done, sessionId) => {
    const t = todayISO();
    return done.some((s) => s.sessionId === sessionId && s.date === t);
  };

  return {
    round05, fmtKg, epley1RM,
    todayISO, toISO, parseISO, addDays, weekKey, fmtDateShort, fmtAgo, daysSince,
    addMonths, blockIndex, nextRotationISO, daysUntil,
    trend, lastLabel, suggest, stallCount, projectCharge, scoreOf, bestRecord,
    setsOf, minSet, maxSet,
    sessionsThisMonth, weekStreak, activityBand, doneThisWeek, doneToday,
  };
})();
