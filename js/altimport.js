// Einstellungen → Sync: Export der alten Mood-Tracker-App (CSV) einlesen. Erst Vorschau mit
// Zuordnung von Stimmungen und Aktivitäten, dann speichern. Die Datei selbst wird nirgends hochgeladen.

import { h, msgLine, busy } from './ui.js';
import { store } from './store.js';
import { readMoodCSV, fileText, names, fillMap, realAlt, saveImport, saveMap, removeImport, energyOf, groupOf, GROUP_ORDER, UNKNOWN, readMapText } from './altmood.js';
import { MAX_COLS } from './altansicht.js';
import { COLL, hasContent } from './tracker.js';

const nf = (n) => n.toLocaleString('de-DE');
const ACTIONS = [
  ['sp', 'Eigene Spalte'], ['gef', 'Gefühl'], ['tag', 'Nur Tagesseite'],
  ['auf:voll', 'Aufstehen: voll'], ['auf:halb', 'Aufstehen: halb'], ['auf:leer', 'Aufstehen: leer'],
  ['bett:voll', 'Ins Bett: voll'], ['bett:halb', 'Ins Bett: halb'], ['bett:leer', 'Ins Bett: leer'],
  ['sq:gut', 'Schlaf: gut'], ['sq:mittel', 'Schlaf: mittel'], ['sq:schlecht', 'Schlaf: schlecht'],
];
const monthText = (id) => new Date(Number(id.slice(0, 4)), Number(id.slice(5, 7)) - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

export function altImportCard() {
  const card = h('div', { class: 'card', id: 'alt-card' });
  const msg = msgLine();
  const input = h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv', hidden: true, id: 'alt-input' });
  const title = () => h('h3', {}, 'Alten Mood-Tracker importieren');

  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    msg.show('Lese die Datei …');
    try {
      const data = readMoodCSV(await fileText(file));
      const old = await realAlt();
      const own = (await store.list(COLL)).filter((r) => hasContent(r.data) && data.days[r.id]).length;
      msg.show('');
      preview(data, fillMap(data.days, old.map), own);
    } catch (e) {
      msg.show(e.message, 'error');
    }
    input.value = '';
  };
  const pick = (label, cls = 'btn primary') => h('button', { class: cls, type: 'button', id: 'alt-pick', onclick: () => input.click() }, label);

  async function start() {
    const alt = await realAlt();
    const ids = Object.keys(alt.raw).sort();
    const out = [title(), input, h('p', { class: 'small muted' }, 'CSV-Export mit den Spalten full_date, time, mood, activities, scales, note_title und note. Vor dem Speichern kommt eine Vorschau. Die Datei bleibt auf dem Gerät; die Einträge werden verschlüsselt gespeichert, als importiert gekennzeichnet und abgeglichen.')];
    if (!ids.length) out.push(h('div', { class: 'row' }, pick('CSV-Datei wählen')));
    else {
      const del = h('button', { class: 'btn danger', type: 'button', id: 'alt-remove' }, 'Import entfernen');
      let sure = false;
      del.onclick = () => {
        if (!sure) {
          sure = true;
          del.textContent = `Wirklich ${nf(ids.length)} Tage entfernen?`;
          return;
        }
        busy(del, msg, async () => {
          await removeImport();
          await start();
          msg.show('Import entfernt. Eigene Einträge sind unverändert.', 'ok');
        });
      };
      out.push(h('p', { class: 'small', id: 'alt-have' }, `Importiert: ${nf(ids.length)} Tage, `, h('a', { href: `#tracker/monat/${ids[0].slice(0, 7)}` }, monthText(ids[0])), ' bis ', h('a', { href: `#tracker/monat/${ids[ids.length - 1].slice(0, 7)}` }, monthText(ids[ids.length - 1])), '.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', id: 'alt-edit', onclick: () => {
            const days = Object.fromEntries(Object.entries(alt.raw).map(([id, r]) => [id, r.entries]));
            preview({ days, count: Object.values(days).flat().length, skipped: 0 }, fillMap(days, alt.map), 0, true);
          } }, 'Zuordnung ändern'),
          pick('Andere Datei wählen', 'btn'), del));
    }
    card.replaceChildren(...out, msg);
  }

  function preview(data, map, own, stored = false) {
    const ids = Object.keys(data.days).sort();
    const n = names(data.days);
    const all = Object.values(data.days).flat();
    const scales = all.filter((e) => e.scales);
    const unread = scales.filter((e) => energyOf(e.scales) == null);
    const save = h('button', { class: 'btn primary', type: 'button', id: 'alt-save' }, stored ? 'Speichern' : 'Importieren');
    const hint = h('p', { class: 'small msg error', id: 'alt-missing' }, 'Bitte jeder Stimmung eine Stufe geben.');
    const check = () => {
      const missing = n.moods.some(([m]) => !map.moods[m]);
      save.disabled = missing;
      hint.hidden = !missing;
    };
    const select = (value, options, label, on) => {
      const el = h('select', { 'aria-label': label }, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
      el.onchange = () => on(el.value);
      return el;
    };
    const line = (name, count, control) => h('div', { class: 'alt-row', 'data-name': name }, h('span', { class: 'alt-name' }, name), h('span', { class: 'small muted' }, `${nf(count)}×`), control);
    const moodRows = n.moods.map(([m, c]) => line(m, c, select(String(map.moods[m] || ''), [['', 'Stufe wählen'], ['5', '5 (am besten)'], ['4', '4'], ['3', '3'], ['2', '2'], ['1', '1 (am schlechtesten)']], `Stufe für ${m}`, (v) => {
      map.moods[m] = Number(v) || null;
      check();
    })));
    const actRow = ([a, c]) => {
      const cur = map.acts[a];
      const [, col, state] = cur.split(':');
      const special = cur.startsWith('sp:') ? [[cur, `Spalte „${col}“${state ? `: ${state}` : ''}`]] : [];
      return line(a, c, select(cur, [...special, ...ACTIONS], `Zuordnung für ${a}`, (v) => {
        map.acts[a] = v;
        drawOverview();
      }));
    };
    // Kurzfassung: welche Stichworte zusammen eine Spalte ergeben
    const overview = h('div', { id: 'alt-overview' });
    const drawOverview = () => {
      const by = new Map();
      for (const [a] of n.acts) {
        const [kind, name] = map.acts[a].split(':');
        const key = { sp: name || a, gef: 'Gefühle', tag: 'Nur Tagesseite', auf: 'Aufstehen', bett: 'Ins Bett', sq: 'Schlaf' }[kind];
        by.set(key, [...(by.get(key) || []), a]);
      }
      overview.replaceChildren(...[...by].map(([key, list]) => h('p', { class: 'small', 'data-col': key }, h('b', {}, key), list.length > 1 || list[0] !== key ? h('span', { class: 'muted' }, ` ${list.join(', ')}`) : null)));
    };
    const paste = h('textarea', { id: 'alt-paste', rows: '2', placeholder: 'Kopierte Zuordnung hier einfügen', 'aria-label': 'Zuordnung einfügen' });
    const pasteMsg = msgLine();
    paste.oninput = () => {
      if (!paste.value.trim()) return pasteMsg.show('');
      try {
        const { acts, hits } = readMapText(paste.value, n.acts.map(([a]) => a));
        Object.assign(map.acts, acts);
        drawActs();
        const rest = n.acts.filter(([a]) => !(a in acts)).map(([a]) => a);
        pasteMsg.show(`Übernommen: ${nf(hits)} von ${nf(n.acts.length)} Stichworten.${rest.length ? ` Nicht dabei: ${rest.join(', ')}.` : ''}`, 'ok');
      } catch (e) {
        pasteMsg.show(e.message, 'error');
      }
    };
    const actBox = h('div', { id: 'alt-acts' });
    const groups = [UNKNOWN, ...GROUP_ORDER.filter((g) => g !== UNKNOWN)].map((g) => [g, n.acts.filter(([a]) => groupOf(a) === g)]).filter(([, l]) => l.length);
    const drawActs = () => {
      actBox.replaceChildren(...groups.map(([g, list]) => h('details', { 'data-group': g },
        h('summary', {}, g === UNKNOWN ? `Unbekannt, bitte prüfen (${list.length})` : `${g} (${list.length})`), h('div', { class: 'alt-rows' }, list.map(actRow)))));
      drawOverview();
    };
    drawActs();
    save.onclick = () => busy(save, msg, async () => {
      if (stored) await saveMap(map);
      else await saveImport(data.days, map);
      await start();
      msg.show(stored ? 'Zuordnung gespeichert.' : `Fertig: ${nf(ids.length)} Tage importiert.`, 'ok');
    });
    card.replaceChildren(title(), input,
      h('p', { id: 'alt-found' }, `${nf(data.count)} Einträge an ${nf(ids.length)} Tagen, ${monthText(ids[0])} bis ${monthText(ids[ids.length - 1])}.`),
      data.skipped ? h('p', { class: 'small muted' }, `${nf(data.skipped)} Zeilen ohne Datum oder Stimmung übersprungen.`) : null,
      own ? h('p', { class: 'small muted', id: 'alt-own' }, `An ${nf(own)} Tagen gibt es schon eigene Einträge. Die bleiben und werden weiter angezeigt.`) : null,
      scales.length ? h('p', { class: 'small muted', id: 'alt-scales' }, unread.length
        ? `Energie bei ${nf(scales.length - unread.length)} von ${nf(scales.length)} Einträgen erkannt. Nicht erkannt, z. B.: „${unread[0].scales}“ (steht dann nur auf der Tagesseite).`
        : `Energie bei ${nf(scales.length)} Einträgen erkannt.`) : null,
      h('h4', {}, 'Stimmung'), h('div', { class: 'alt-rows', id: 'alt-moods' }, moodRows),
      n.acts.length ? h('h4', {}, 'Aktivitäten') : null,
      n.acts.length ? h('div', {},
        h('p', { class: 'small muted' }, `Im Monat stehen höchstens ${MAX_COLS} Spalten, die häufigsten zuerst. Alles andere steht auf der Tagesseite.`),
        paste, pasteMsg, overview,
        h('details', { id: 'alt-single' }, h('summary', {}, 'Stichworte einzeln ändern'), actBox)) : null,
      hint,
      h('div', { class: 'row' }, save, h('button', { class: 'btn', type: 'button', id: 'alt-cancel', onclick: () => {
        msg.show('');
        start();
      } }, 'Abbrechen')), msg);
    check();
  }
  start().catch((e) => msg.show(e.message, 'error'));
  card.append(title(), msg);
  return card;
}
