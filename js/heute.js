// Heute-Seite (Startseite) und Abendroutine.
// Heute: Hauptziele, Zeitplan (Termine + eigene Blöcke), To-dos für heute, Gewohnheiten,
// Momentstimmung, morgens Aufsteh- und Schlafenszeit.
// Abendroutine: ① Tag abschließen (Tracker-Felder) ② nächsten Tag planen → dessen Heute-Seite. Mit Wochentagen
// statt heute/morgen, damit es auch nach Mitternacht eindeutig ist (#heute/abend/<Schritt>/<Tag>).
// Der Tag wechselt um 5 Uhr morgens (logicalToday).

import { h } from './ui.js';
import { miniCard } from './mini.js';
import * as sync from './sync.js';
import * as gcal from './gcal.js';
import { habitsFor } from './config.js';
import { box, dayPage, fmt1, sleepMinutes, fmtDuration, MOMENT_KINDS } from './tracker.js';
import { checkSvg, applyDone, plannedFor, doneOn, fmtDue, fmtDeadline, deadlineClass, metaShown, prioLevel, prioMark, prioClass } from './todos.js';
import { isApp } from './native.js';
import { loadLayouts, currentKind, narrow } from './heuteordnung.js';
import { demoNight } from './demo.js';
import { dayNoteOn } from './todos.js';
import { photoCard } from './fotos.js';
import { secondCard } from './filmseite.js';
import { suggestNight, setSuggestOn, openUsageSettings, whenVisible } from './schlaf.js';
import {
  isDemo, demoTags, getPlan, savePlan, getDay, updateDay, getTasks, saveTask, loadEvents,
  timeline, goalsEditor, blockPlanner, todoPicker, logicalToday, addDays, validDay, longDate, fmtClock,
  isNight, weekday, DAY_START_HOUR,
} from './plan.js';

const STATES = ['', 'voll', 'halb'];
const MORNING_SKIP_KEY = 'dt_morningSkip'; // Datum, an dem die Morgenkarte weggeklickt wurde
export const EVENING_KEY = 'dt_eveningTime'; // Uhrzeit für den Hinweis, „aus“ = kein Hinweis
export const EVENING_LATER_KEY = 'dt_eveningLater'; // Datum, an dem „Heute nicht“ gewählt wurde
export const EVENING_EVENT = 'dt-evening'; // „Heute nicht“ gewählt: Handy-Erinnerung beenden (js/notify.js)
export const eveningTime = () => localStorage.getItem(EVENING_KEY) ?? '21:00';

const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

let toastTimer = null;
function toast(text) {
  const el = document.getElementById('htoast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = text;
  el.hidden = false;
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}

// ---------- Einstieg ----------
export function heuteView(args = []) {
  if (args[0] === 'abend') return eveningView(args[1] === '2' ? 2 : 1, args[2]);
  return todayPage(validDay(args[0]) ? args[0] : logicalToday());
}

// ---------- Heute ----------
function todayPage(day) {
  const isToday = day === logicalToday();
  const root = h('section', { class: 'today', id: 'heute' });
  const body = h('div', { class: 'today-body' }, h('p', { class: 'muted' }, 'Lade …'));
  const nav = h('div', { class: 'daynav' },
    h('a', { class: 'btn small', href: `#heute/${addDays(day, -1)}`, 'aria-label': 'Vorheriger Tag', id: 'prev-day' }, '‹'),
    h('h2', { class: 'hand day-h' }, isToday ? 'Heute' : longDate(day).split(',')[0], h('span', { class: 'day-sub' }, isToday ? longDate(day) : longDate(day).split(', ')[1])),
    h('a', { class: 'btn small', href: `#heute/${addDays(day, 1)}`, 'aria-label': 'Nächster Tag', id: 'next-day' }, '›'),
    isToday ? null : h('a', { class: 'btn small', href: '#heute' }, 'Heute'));
  root.append(
    h('div', { class: 'thead' }, nav,
      h('div', { class: 'row tight' },
        h('a', { class: 'btn small evening-btn', href: '#heute/abend/1', id: 'evening-start' }, '☾ Abendroutine'))),
    body, h('div', { class: 'toast', id: 'htoast', hidden: true, role: 'status' }));

  let plan, tag, tasks, events, calStatus, prevSleep, closedYesterday, layouts;
  let showPicker = false;
  const blk = { open: false, editId: null }; // Eingabezeile der Zeitblöcke
  const minis = miniCard(day); // lädt und zeichnet sich selbst (Timer läuft beim Neuzeichnen weiter)

  async function load() {
    await null;
    [plan, tag, tasks, { events, status: calStatus }, prevSleep, layouts] = await Promise.all([
      getPlan(day), getDay(day), getTasks(), loadEvents(day, addDays(day, 1)), getDay(addDays(day, -1)).then((d) => d.sleep), loadLayouts()]);
    closedYesterday = plan.closedAt;
    draw();
    suggestSleep();
  }
  const save = () => savePlan(day, plan);

  function draw() {
    if (!root.isConnected) return;
    const top = morningTop();
    cards = {};
    body.replaceChildren(...[
      top ? sleepCard(true) : null,
      plan.closedAt ? h('div', { class: 'banner closed', id: 'closed-banner' },
        h('span', {}, '✓ Tag abgeschlossen. '),
        h('a', { href: `#heute/${addDays(day, 1)}` }, `Plan für ${weekday(addDays(day, 1))} ansehen`)) : null,
      grid].filter(Boolean));
    arrange();
  }

  // --- Karten in der eingestellten Anordnung (Einstellungen → Heute) ---
  const makeCard = {
    goals: goalsCard, todos: todosCard, schedule: scheduleCard, habits: habitsCard, minis: () => minis,
    mood: () => momentCard('mood'), energy: () => momentCard('energy'), photo: () => photoCard(day), sekunde: () => secondCard(day),
  };
  const grid = h('div', { class: 'today-grid' });
  let cards = {}; // seit dem letzten Zeichnen gebaute Karten
  function arrange() {
    const { cols, hidden } = layouts[currentKind()];
    const shown = cols.map((ids) => ids.filter((id) => !hidden.includes(id))).filter((ids) => ids.length);
    grid.classList.toggle('one', shown.length < 2);
    grid.replaceChildren(...(shown.length
      ? shown.map((ids) => h('div', { class: 'col' }, ids.map((id) => (cards[id] ||= makeCard[id]()))))
      : [h('p', { class: 'muted', id: 'all-hidden' }, 'Alle Karten sind ausgeblendet. ', h('a', { href: '#einstellungen/heute' }, 'Karten einblenden'))]));
  }
  // Fenster schmaler oder breiter gezogen: nur umstellen, Eingaben bleiben stehen.
  const onWidth = () => {
    if (!root.isConnected) return narrow.removeEventListener('change', onWidth);
    if (layouts) arrange();
  };
  narrow.addEventListener('change', onWidth);

  // --- Morgenkarte: Aufstehzeit heute, Schlafenszeit gestern, Dauer, Qualität ---
  // Nur solange Aufstehzeit oder Schlafenszeit fehlt (und nicht weggeklickt); sonst im Tracker eintragen.
  const morningTop = () => isToday && (!tag.wake || !prevSleep) && (isDemo() || localStorage.getItem(MORNING_SKIP_KEY) !== day);
  // Eingaben bleiben stehen, bis „Speichern“ gedrückt wird (Entwurf in sleepDraft).
  let sleepDraft = null;
  // Vorschlag aus der Handynutzung: füllt nur leere Felder, die noch nicht angefasst wurden.
  let suggest = { status: 'nein', night: null };
  async function suggestSleep() {
    if (!morningTop()) return;
    const next = isDemo() ? { status: 'ok', night: { sleep: '23:48', wake: '07:12' } } : await suggestNight(day);
    if (!root.isConnected || !morningTop() || JSON.stringify(next) === JSON.stringify(suggest)) return;
    suggest = next;
    const old = document.getElementById('morning-card');
    // Nicht neu zeichnen, während gerade ein Feld der Karte bedient wird.
    if (old && !old.contains(document.activeElement)) old.replaceWith(sleepCard(true));
  }
  function fillSuggested(d) {
    for (const [f, saved] of [['sleep', prevSleep], ['wake', tag.wake]]) {
      if (saved || d.touched[f]) continue;
      d[f] = suggest.night?.[f] || '';
    }
  }
  const suggested = (d, f) => !!d[f] && !d.touched[f] && d[f] === suggest.night?.[f] && !(f === 'sleep' ? prevSleep : tag.wake);
  function sleepCard(top) {
    const d = sleepDraft || (sleepDraft = { wake: tag.wake, sleep: prevSleep, q: tag.sleepQ, touched: {} });
    if (top) fillSuggested(d);
    const wake = h('input', { type: 'time', id: 'mc-wake', value: d.wake });
    const sleep = h('input', { type: 'time', id: 'mc-sleep', value: d.sleep });
    const durEl = h('span', { class: 'hand mc-dur', id: 'mc-duration' });
    const showDur = () => {
      const m = sleepMinutes(d.sleep, d.wake);
      durEl.textContent = m == null ? '–' : fmtDuration(m);
    };
    showDur();
    const hint = h('p', { class: 'small muted mc-hint', id: 'mc-hint' });
    const showHint = () => {
      const parts = [suggested(d, 'sleep') && `${d.sleep} zuletzt am Handy`, suggested(d, 'wake') && `${d.wake} zuerst am Handy`].filter(Boolean);
      hint.textContent = parts.length ? `Vorschlag${isDemo() ? ' (Beispiel)' : ''}: ${parts.join(' · ')}` : '';
      hint.hidden = !parts.length;
    };
    showHint();
    const edit = (f, el) => () => {
      if (d[f] !== el.value) d.touched[f] = true;
      d[f] = el.value;
      showDur();
      showHint();
    };
    wake.oninput = wake.onchange = edit('wake', wake);
    sleep.oninput = sleep.onchange = edit('sleep', sleep);
    const ask = top && suggest.status === 'erlaubnis' ? h('div', { class: 'row tight mc-ask', id: 'mc-ask' },
      h('span', { class: 'small muted' }, 'Zeiten aus der Handynutzung vorschlagen?'),
      h('button', { type: 'button', class: 'btn small', id: 'mc-allow', onclick: openUsageSettings }, 'Erlauben'),
      h('button', { type: 'button', class: 'btn small', id: 'mc-no', onclick: () => {
        setSuggestOn(false);
        suggest = { status: 'nein', night: null };
        ask.remove();
        toast('Wieder einschalten: Einstellungen → Sonstiges');
      } }, 'Nein')) : null;
    const qual = h('span', { class: 'sq-pick', id: 'mc-quality', role: 'group', 'aria-label': 'Schlafqualität' });
    const drawQ = () => qual.replaceChildren(...[['schlecht', 'schlecht'], ['mittel', 'mittel'], ['gut', 'gut']].map(([v, l]) =>
      h('button', { type: 'button', class: 'chip sq ' + v + (d.q === v ? ' on' : ''), 'data-v': v, 'aria-pressed': String(d.q === v), onclick: () => {
        d.q = d.q === v ? '' : v;
        drawQ();
      } }, l)));
    drawQ();
    const saveBtn = h('button', { type: 'submit', class: 'btn primary small', id: 'mc-save' }, 'Speichern');
    return h('form', { class: 'card sleep-card' + (top ? ' morning' : ' c-sleep'), id: top ? 'morning-card' : 'sleep-card', onsubmit: async (e) => {
        e.preventDefault();
        await updateDay(day, (x) => {
          x.wake = d.wake;
          x.sleepQ = d.q;
        });
        await updateDay(addDays(day, -1), (x) => (x.sleep = d.sleep));
        tag.wake = d.wake;
        tag.sleepQ = d.q;
        prevSleep = d.sleep;
        sleepDraft = null;
        // Fehlt noch etwas, bleibt die Karte bis zum Wegklicken; sonst verschwindet sie.
        draw();
        if (!morningTop()) toast('Schlaf gespeichert');
      } },
      h('div', { class: 'mc-head' }, h('h3', { class: 'hand' }, top ? 'Guten Morgen' : 'Schlaf'),
        top ? h('button', { type: 'button', class: 'btn small x', id: 'mc-skip', 'aria-label': 'Ausblenden', title: 'Ausblenden (im Tracker eintragbar)', onclick: () => {
          localStorage.setItem(MORNING_SKIP_KEY, day);
          sleepDraft = null;
          draw();
        } }, '×') : null),
      h('div', { class: 'mc-grid' },
        h('label', { for: 'mc-sleep' }, `↓ Schlafenszeit ${isNight() ? weekday(addDays(day, -1)) : 'gestern'}`), sleep,
        h('label', { for: 'mc-wake' }, '↑ Aufstehzeit'), wake,
        h('span', { class: 'mc-l' }, '☾ Schlafdauer'), durEl,
        h('span', { class: 'mc-l' }, '☾ Qualität'), qual),
      hint, ask,
      h('div', { class: 'row end mc-btns' }, saveBtn));
  }

  // --- Zeitplan ---
  let planner = null;
  const calBox = h('div', { id: 'cal-line' });
  // Termine neu geladen: nur Hinweis und Zeitleiste tauschen, Eingaben bleiben stehen.
  gcal.onRefresh(async () => {
    const r = await loadEvents(day, addDays(day, 1));
    if (!plan || !root.isConnected) return; // erstes Laden läuft noch
    ({ events, status: calStatus } = r);
    drawCalLine();
    planner?.setEvents(events);
  }, root);
  function scheduleCard() {
    planner = blockPlanner(day, events, plan, save, blk, { collapsible: true, onChange: () => toggleBtn.replaceChildren(blk.open ? 'Fertig' : '＋ Block') });
    const toggleBtn = h('button', { type: 'button', class: 'btn small', id: 'blocks-toggle', onclick: () => {
      blk.open = !blk.open;
      blk.editId = null;
      draw();
    } }, blk.open ? 'Fertig' : '＋ Block');
    drawCalLine();
    return h('div', { class: 'card c-sched' },
      h('div', { class: 'card-head' }, h('h3', { class: 'hand' }, 'Zeitplan'), toggleBtn),
      calBox, planner,
      h('div', { class: 'legend-row muted small' }, h('span', { class: 'lg ev' }), 'Termine', h('span', { class: 'lg blk' }), 'eigene Blöcke'));
  }
  function drawCalLine() {
    const calLine = calStatus === 'off' && gcal.configured() && !isDemo()
      ? h('p', { class: 'muted small cal-hint' }, isApp() ? 'Termine aus dem Handy-Kalender: ' : 'Termine aus dem Google-Kalender: ', h('a', { href: '#einstellungen/sync' }, 'Kalender verbinden'))
      : calStatus === 'auth' || calStatus === 'manual'
        ? h('p', { class: 'muted small cal-hint' }, calStatus === 'auth' ? (gcal.renews() ? 'Kalender wird verbunden … ' : 'Kalender-Anmeldung abgelaufen. ') : 'Termine werden nur per Klick geladen. ',
          h('button', { type: 'button', class: 'link', id: 'cal-relogin', onclick: async () => {
            try {
              await gcal.loadNow(calStatus);
              load();
            } catch (e) {
              toast(e.message);
            }
          } }, 'Termine laden'))
        : calStatus === 'error' ? h('p', { class: 'muted small cal-hint' }, 'Termine konnten nicht geladen werden.') : null;
    calBox.replaceChildren(...[calLine].filter(Boolean));
  }

  // --- Ziele ---
  function goalsCard() {
    return h('div', { class: 'card c-goals' }, h('h3', { class: 'hand' }, 'Hauptziele'), goalsEditor(plan, save));
  }

  // --- To-dos ---
  function todosCard() {
    const list = plannedFor(tasks, day).sort((a, b) => Number(doneOn(a, day)) - Number(doneOn(b, day)) || a.order - b.order);
    const items = list.map((t) => {
      const done = doneOn(t, day);
      const li = h('li', { class: `todo ${prioClass(t)}` + (done ? ' done' : ''), 'data-id': t.id });
      const check = h('button', { class: 'tcheck' + (done ? ' on' : ''), type: 'button', 'aria-label': done ? 'Wieder öffnen' : 'Erledigt', 'aria-pressed': String(done),
        onclick: async () => {
          if (!done) {
            check.replaceChildren(checkSvg(t.id, true, true));
            li.classList.add('leaving');
            await new Promise((r) => setTimeout(r, 450));
            toast(applyDone(t, true));
          } else if (t.repeat?.type && t.doneLog.includes(day)) {
            t.doneLog = t.doneLog.filter((d) => d !== day); // Fälligkeit bleibt beim nächsten Termin
          } else applyDone(t, false);
          await saveTask(t);
          draw();
        } }, checkSvg(t.id, done));
      const meta = [];
      if (t.deadline && !done && metaShown('deadline')) meta.push(h('span', { class: `m-deadline ${deadlineClass(t.deadline)}` }, fmtDeadline(t.deadline)));
      if (t.due && !done && metaShown('due')) meta.push(h('span', { class: 'm-due' + (t.due < day ? ' missed' : '') }, '📅 ' + fmtDue(t.due) + (t.dueTime ? ` ${t.dueTime}` : '')));
      if (!done && metaShown('prio')) meta.push(...[prioMark(prioLevel(t))].filter(Boolean));
      if (t.repeat?.type) meta.push(h('span', {}, '↻'));
      li.append(h('div', { class: 'trow' }, check,
        h('a', { class: 'tmain', href: `#todos/aktiv/alle/${t.id}` }, h('div', { class: 'ttitle' }, t.title || '(ohne Titel)'), meta.length ? h('div', { class: 'tmeta' }, meta) : null),
        done ? null : h('button', { type: 'button', class: 'btn small x', title: 'Nicht mehr für heute', 'aria-label': 'Nicht mehr für heute', onclick: async () => {
          t.planned = '';
          await saveTask(t);
          draw();
        } }, '×')));
      return li;
    });
    const doneN = list.filter((t) => doneOn(t, day)).length;
    return h('div', { class: 'card c-todos', id: 'today-todos' },
      h('div', { class: 'card-head' }, h('h3', { class: 'hand' }, 'To-dos', list.length ? h('span', { class: 'count' }, ` ${doneN}/${list.length}`) : null),
        h('button', { type: 'button', class: 'btn small', id: 'pick-toggle', onclick: () => ((showPicker = !showPicker), draw()) }, showPicker ? 'Fertig' : '＋ für heute')),
      items.length ? h('ul', { class: 'tlist' }, items) : showPicker ? null : h('p', { class: 'muted small' }, 'Noch keine To-dos für heute gewählt.'),
      showPicker ? todoPicker(day, tasks, { onChange: () => {} }) : null);
  }

  // --- Gewohnheiten ---
  function habitsCard() {
    const grid = h('div', { class: 'hgrid', id: 'today-habits' }, habitsFor(day).map((hb) => {
      const st = tag.habits[hb.id] || '';
      return h('button', { type: 'button', class: 'habit', 'data-habit': hb.id, 'data-state': st || 'leer', title: hb.hint, 'aria-label': `${hb.label}: ${st || 'leer'}`,
        onclick: async () => {
          const next = STATES[(STATES.indexOf(st) + 1) % STATES.length];
          await updateDay(day, (d) => {
            if (next) d.habits[hb.id] = next;
            else delete d.habits[hb.id];
          });
          tag = await getDay(day);
          draw();
        } }, box(st, day + hb.id), h('span', { class: 'hlabel' }, hb.label));
    }));
    return h('div', { class: 'card c-habits' }, h('h3', { class: 'hand' }, 'Gewohnheiten'), grid);
  }

  // --- Momentstimmung / Momentenergie: je eine kleine Karte unter den Gewohnheiten ---
  function momentCard(kind) {
    const K = MOMENT_KINDS[kind];
    const list = tag[K.field];
    const items = list.length
      ? h('ul', { class: 'mlist', id: `${K.id}-list` }, [...list].sort((a, b) => (a.t || '').localeCompare(b.t || '')).map((m) =>
        h('li', {}, h('span', { class: 'muted' }, m.t), h('span', { class: 'hand mv' }, fmt1(m.v)), h('span', { class: 'mw' }, m.why || ''),
          h('button', { type: 'button', class: 'btn small x', 'aria-label': `${K.one} löschen`, onclick: async () => {
            await updateDay(day, (d) => (d[K.field] = d[K.field].filter((x) => x.id !== m.id)));
            tag = await getDay(day);
            draw();
          } }, '×'))))
      : null;
    return h('div', { class: `card c-moment k-${kind}`, id: `${K.id}-card` }, h('h3', { class: 'hand' }, K.one), momentForm(K), items);
  }

  function momentForm(K) {
    const range = h('input', { type: 'range', min: '1', max: '5', step: '0.1', value: '3', id: `${K.pre}-range`, 'aria-label': `${K.what} 1 bis 5` });
    const val = h('span', { class: 'hand mom-val', id: `${K.pre}-val` }, '3,0');
    range.oninput = () => (val.textContent = fmt1(Number(range.value)));
    const why = h('input', { type: 'text', id: `${K.pre}-why`, placeholder: 'Grund (optional)' });
    return h('form', { class: 'moment', id: `${K.id}-form`, onsubmit: async (e) => {
        e.preventDefault();
        const m = { id: Math.random().toString(36).slice(2, 10), t: fmtClock(new Date()), v: Math.round(Number(range.value) * 10) / 10, why: why.value.trim() };
        await updateDay(day, (d) => d[K.field].push(m));
        tag = await getDay(day);
        draw();
        toast(`${K.one} eingetragen`);
      } },
      h('div', { class: 'mom-row' }, h('span', { class: 'muted' }, '1'), range, h('span', { class: 'muted' }, '5'), val),
      h('div', { class: 'mom-row' }, why, h('button', { type: 'submit', class: 'btn primary small', id: `${K.pre}-save` }, 'Eintragen')));
  }

  const unsub = sync.onSyncState((st) => {
    if (!root.isConnected) return unsub();
    const editing = root.contains(document.activeElement) && document.activeElement.matches('input, textarea');
    if (st.status === 'ok' && !isDemo() && !editing) load();
  });
  whenVisible(root, suggestSleep);
  load();
  return root;
}

// ---------- Abendroutine ----------
/** Der Tag, den man statt des vorgeschlagenen abschließen kann: nachts der neue, sonst der Vortag. */
const otherDay = () => addDays(logicalToday(), isNight() ? 1 : -1);

function eveningView(step, wanted) {
  const day = wanted === otherDay() ? wanted : logicalToday();
  const next = addDays(day, 1);
  const root = h('section', { class: 'today evening', id: 'abend' });
  const link = (s, d = day) => `#heute/abend/${s}/${d}`; // Tag bleibt fest, auch wenn es währenddessen 5 Uhr wird
  const steps = h('div', { class: 'tseg steps-nav' },
    h('a', { href: link(1), class: step === 1 ? 'on' : '', id: 'step-1' }, `① ${weekday(day)} abschließen`),
    h('a', { href: link(2), class: step === 2 ? 'on' : '', id: 'step-2' }, `② ${weekday(next)} planen`));
  root.append(
    h('div', { class: 'thead' },
      h('h2', { class: 'hand day-h' }, 'Abendroutine', h('span', { class: 'day-sub' }, longDate(day)))),
    steps);
  const note = dayNote(day, (d) => link(step, d));
  if (note) root.append(note);

  if (step === 1) {
    // Momentstimmungen und -energie des Tages zur Orientierung (nur lesen, nur wenn es welche gab)
    const roCard = (kind) => {
      const K = MOMENT_KINDS[kind];
      const card = h('div', { hidden: true });
      getDay(day).then((d) => {
        if (!d[K.field].length) return;
        card.hidden = false;
        card.className = `card c-moment moments-ro k-${kind}`;
        card.id = `day-${K.id}s`;
        card.append(h('h3', { class: 'hand' }, `${K.many} am ${weekday(day)}`),
          h('ul', { class: 'mlist' }, [...d[K.field]].sort((x, y) => (x.t || '').localeCompare(y.t || '')).map((m) =>
            h('li', {}, h('span', { class: 'muted' }, m.t), h('span', { class: 'hand mv' }, fmt1(m.v)), h('span', { class: 'mw' }, m.why || '')))));
      });
      return card;
    };
    const moments = roCard('mood');
    const emoments = roCard('energy');
    root.append(
      dayPage(day, { embed: true, demo: demoTags() }),
      miniCard(day),
      moments,
      emoments,
      h('div', { class: 'row end' },
        h('a', { class: 'btn', href: '#heute' }, 'Abbrechen'),
        h('a', { class: 'btn primary-link', href: link(2), id: 'to-step-2' }, `Weiter: ${weekday(next)} planen →`)));
    return root;
  }

  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  root.append(body);
  let plan, tasks, events, calStatus;
  const blkNext = { open: true, editId: null };
  const save = () => savePlan(next, plan);
  (async () => {
    await null;
    [plan, tasks, { events, status: calStatus }] = await Promise.all([getPlan(next), getTasks(), loadEvents(next, addDays(next, 1))]);
    draw();
  })();

  let evBox = null, planner = null;
  gcal.onRefresh(async () => {
    const r = await loadEvents(next, addDays(next, 1));
    if (!planner || !root.isConnected) return;
    ({ events, status: calStatus } = r);
    evBox.replaceChildren(evList());
    planner.setEvents(events);
  }, root);

  function evList() {
    const dayEv = gcal.onDay(events, next);
    return dayEv.length
      ? h('ul', { class: 'evlist', id: 'next-events' }, dayEv.map((ev) =>
        h('li', {}, h('span', { class: 'ev-time' }, ev.allDay ? 'ganztägig' : `${fmtClock(ev.start)}–${fmtClock(ev.end)}`), h('span', {}, ev.title))))
      : h('p', { class: 'muted small', id: 'next-events' }, calStatus === 'off' ? 'Kalender nicht verbunden (Einstellungen).' : calStatus === 'ok' ? 'Keine Termine.' : calStatus === 'manual' ? 'Termine werden nur per Klick geladen (Knopf oben rechts).' : 'Termine konnten nicht geladen werden.');
  }

  function draw() {
    if (!root.isConnected) return;
    evBox = h('div', {}, evList());
    planner = blockPlanner(next, events, plan, save, blkNext, { compact: true });
    body.replaceChildren(
      h('div', { class: 'today-grid' },
        h('div', { class: 'col' },
          h('div', { class: 'card' }, h('h3', { class: 'hand' }, `Termine ${longDate(next)}`), evBox),
          h('div', { class: 'card' }, h('h3', { class: 'hand' }, `To-dos für ${weekday(next)}`), todoPicker(next, tasks, { evening: true })),
          h('div', { class: 'card' }, h('h3', { class: 'hand' }, `Ziele für ${weekday(next)}`), h('p', { class: 'muted small' }, `1 bis 3 Dinge, die am ${weekday(next)} wichtig sind.`), goalsEditor(plan, save, 'ngoal'))),
        h('div', { class: 'col' },
          h('div', { class: 'card' }, h('h3', { class: 'hand' }, 'Zeitblöcke'), planner))),
      h('div', { class: 'row end' },
        h('a', { class: 'btn', href: link(1) }, '← Zurück'),
        h('button', { type: 'button', class: 'btn primary', id: 'evening-done', onclick: async () => {
          document.activeElement?.blur?.();
          await save();
          const today = await getPlan(day);
          today.closedAt = Date.now();
          await savePlan(day, today);
          location.hash = '#heute';
        } }, 'Fertig ✓')));
  }
  return root;
}

/**
 * Hinweis, welcher Tag gerade zählt, mit „Ändern“ (anderer Tag). Von Mitternacht bis mittags,
 * danach nur, wenn ein anderer Tag gewählt ist.
 */
function dayNote(day, linkTo) {
  if (!dayNoteOn()) return null; // Einstellungen → Benachrichtigungen → Abendroutine
  const now = new Date();
  const clock = demoNight() || fmtClock(now);
  const cur = logicalToday();
  const changed = day !== cur;
  if (now.getHours() >= 12 && !isNight() && !changed) return null;
  const other = changed ? cur : otherDay();
  const text = changed
    ? [`Du schließt ${weekday(day)} ab.`, `Vorgeschlagen war ${weekday(cur)}.`]
    : isNight()
      ? [`${clock} Uhr, zählt noch zu ${weekday(cur)}.`, `${weekday(addDays(cur, 1))} beginnt um ${DAY_START_HOUR} Uhr.`]
      : [`${clock} Uhr, zählt schon zu ${weekday(cur)}.`, `${weekday(addDays(cur, -1))} endete um ${DAY_START_HOUR} Uhr.`];
  return h('div', { class: 'day-note', id: 'day-note' },
    h('span', {}, h('strong', {}, text[0]), h('br'), text[1]),
    h('a', { class: 'btn small', href: linkTo(other), id: 'day-change', title: `Stattdessen ${weekday(other)} abschließen`, 'aria-label': `Ändern: stattdessen ${weekday(other)} abschließen` }, 'Ändern'));
}

// ---------- Hinweis „Zeit für die Abendroutine“ (Leiste oben) ----------
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Ist es (im Tag ab 5 Uhr gerechnet) nach der eingestellten Uhrzeit? */
export function afterEveningTime(now = new Date(), time = eveningTime()) {
  if (!/^\d\d:\d\d$/.test(time)) return false;
  const shift = (m) => (m - DAY_START_HOUR * 60 + 1440) % 1440;
  return shift(now.getHours() * 60 + now.getMinutes()) >= shift(minutes(time));
}

let eveningEl = null;
async function refreshEvening() {
  const el = eveningEl;
  if (!el?.isConnected) return;
  const day = logicalToday();
  let show = afterEveningTime() && localStorage.getItem(EVENING_LATER_KEY) !== day && !location.hash.startsWith('#heute/abend');
  if (isDemo()) show = false; // Beispieldaten: Hinweis bezieht sich nur auf echte Tage
  if (show) show = !(await getPlan(day)).closedAt;
  el.hidden = !show;
  el.replaceChildren(h('div', { class: 'remind-item' },
    h('span', { class: 'remind-ico', 'aria-hidden': 'true' }, '☾'),
    h('span', { class: 'remind-title' }, 'Zeit für die Abendroutine'),
    h('a', { class: 'btn small', href: '#heute/abend/1', id: 'evening-go' }, 'Starten'),
    h('button', { class: 'btn small', type: 'button', id: 'evening-later', onclick: () => {
      localStorage.setItem(EVENING_LATER_KEY, day);
      window.dispatchEvent(new Event(EVENING_EVENT));
      el.hidden = true;
    } }, 'Heute nicht')));
}
setInterval(refreshEvening, 60000);

export function eveningBar() {
  eveningEl = h('div', { class: 'remind-bar evening-bar', id: 'evening-bar', hidden: true, role: 'status' });
  setTimeout(refreshEvening); // erst wenn die Leiste eingehängt ist
  return eveningEl;
}
