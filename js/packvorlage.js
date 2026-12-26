// Startvorlage der Packliste. Gilt, bis die Vorlage in der App geändert wird (dann liegt sie
// verschlüsselt im Bereich „packvorlage“). Reiseart = frei kombinierbare Merkmale (TAGS).

export const TAG_GROUPS = [
  ['Wetter', [['sommer', 'Sommer'], ['uebergang', 'Übergang'], ['winter', 'Winter']]],
  ['Was hast du vor?', [['baden', 'Baden'], ['ski', 'Ski / Schnee'], ['wandern', 'Wandern'], ['stadt', 'Stadt'], ['camping', 'Camping'], ['schick', 'Schicker Anlass']]],
  ['Wie und wohin?', [['auto', 'Auto'], ['bahn', 'Bahn'], ['flug', 'Flug'], ['ausland', 'Ausland']]],
];

export const PHASES = [
  ['vorher', 'Vorher', 'In den Tagen vor der Reise'],
  ['packen', 'Packen', 'Alles, was mitkommt'],
  ['losgehen', 'Losgehen', 'Kurz bevor du das Haus verlässt'],
];

// [ID, Schritt, Name, nur bei diesen Merkmalen (leer = immer), Sachen]
const START = [
  ['organisieren', 'vorher', 'Organisieren', [], ['Ausweis gültig?', 'Tickets', 'Unterkunft bestätigt', 'Bargeld holen', 'Offline-Karten laden', 'Wetter prüfen']],
  ['zuhause', 'vorher', 'Zuhause regeln', [], ['Pflanzen versorgen', 'Post / Pakete klären', 'Kühlschrank leeren', 'Wäsche waschen', 'Ersatzschlüssel abgeben']],
  ['ausland', 'vorher', 'Ausland', ['ausland'], ['Reisepass / Visum', 'Auslandskrankenversicherung', 'Reiseadapter', 'Währung / Kreditkarte', 'Roaming prüfen', 'Impfungen prüfen']],
  ['autocheck', 'vorher', 'Auto vorbereiten', ['auto'], ['Tanken / laden', 'Reifendruck', 'Scheibenwasser', 'Maut / Vignette']],

  ['dokumente', 'packen', 'Dokumente & Geld', [], ['Ausweis', 'Krankenkassenkarte', 'Bankkarte', 'Bargeld', 'Tickets / Buchungen']],
  ['kleidung', 'packen', 'Kleidung', [], ['Unterwäsche', 'Socken', 'T-Shirts', 'Pullover', 'Hosen', 'Schlafanzug', 'Schuhe', 'Regenjacke', 'Beutel für Schmutzwäsche']],
  ['bad', 'packen', 'Bad', [], ['Zahnbürste', 'Zahnpasta', 'Duschgel', 'Shampoo', 'Deo', 'Rasierer', 'Bürste / Kamm', 'Handtuch']],
  ['apotheke', 'packen', 'Reiseapotheke', [], ['Eigene Medikamente', 'Schmerzmittel', 'Pflaster', 'Mittel gegen Durchfall', 'Taschentücher']],
  ['technik', 'packen', 'Technik', [], ['Handy-Ladekabel', 'Netzteil', 'Powerbank', 'Kopfhörer']],
  ['freizeit', 'packen', 'Freizeit', [], ['Buch', 'Spiele', 'Notizbuch und Stift', 'Posaune und Noten']],
  ['unterwegs', 'packen', 'Für unterwegs', [], ['Trinkflasche', 'Snacks', 'Schlüssel']],
  ['sommer', 'packen', 'Sommer', ['sommer'], ['Kurze Hosen', 'Sonnencreme', 'Sonnenbrille', 'Kappe / Hut', 'Mückenschutz', 'Sandalen']],
  ['baden', 'packen', 'Baden', ['baden'], ['Badesachen', 'Badetuch', 'Badeschuhe', 'Wasserdichte Tasche']],
  ['uebergang', 'packen', 'Übergang', ['uebergang'], ['Übergangsjacke', 'Dünner Schal', 'Regenschirm']],
  ['winter', 'packen', 'Winter', ['winter'], ['Winterjacke', 'Mütze', 'Schal', 'Handschuhe', 'Warme Schuhe', 'Lippenpflege']],
  ['ski', 'packen', 'Ski / Schnee', ['ski'], ['Skijacke', 'Skihose', 'Helm', 'Skibrille', 'Skihandschuhe', 'Skisocken', 'Skiunterwäsche', 'Ski / Schuhe / Stöcke', 'Sonnencreme']],
  ['wandern', 'packen', 'Wandern', ['wandern'], ['Wanderschuhe', 'Wandersocken', 'Tagesrucksack', 'Blasenpflaster', 'Funktionskleidung', 'Karte / Route']],
  ['stadt', 'packen', 'Stadt', ['stadt'], ['Bequeme Schuhe', 'Kleine Tasche', 'Eintrittskarten', 'Studierenden- / Rabattausweis']],
  ['camping', 'packen', 'Camping', ['camping'], ['Zelt', 'Schlafsack', 'Isomatte', 'Stirnlampe', 'Kocher und Gas', 'Geschirr und Besteck', 'Taschenmesser', 'Müllbeutel']],
  ['schick', 'packen', 'Schicker Anlass', ['schick'], ['Hemd / Bluse / Kleid', 'Schicke Schuhe', 'Gürtel / Schmuck', 'Geschenk']],
  ['auto', 'packen', 'Auto', ['auto'], ['Führerschein', 'Fahrzeugschein', 'Handyhalterung', 'Ladekabel fürs Auto', 'Sonnenbrille fürs Fahren']],
  ['bahn', 'packen', 'Bahn', ['bahn'], ['BahnCard / Deutschlandticket', 'Reservierung', 'Unterhaltung offline laden']],
  ['flug', 'packen', 'Flug', ['flug'], ['Bordkarte', 'Flüssigkeiten in 1-Liter-Beutel', 'Nackenkissen', 'Ohrstöpsel', 'Powerbank ins Handgepäck']],

  ['wohnung', 'losgehen', 'Wohnung', [], ['Fenster zu', 'Herd und Ofen aus', 'Heizung runter', 'Stecker ziehen', 'Wasserhähne zu', 'Müll rausbringen', 'Licht aus']],
  ['griff', 'losgehen', 'Letzter Griff', [], ['Handy', 'Schlüssel', 'Geldbeutel', 'Ausweis', 'Ladekabel', 'Gepäck vollständig', 'Tür abschließen']],
];

export const startCats = () => START.map(([id, phase, name, when, items]) => ({
  id, phase, name, when: [...when], items: items.map((n, i) => ({ id: `${id}-${i}`, name: n })),
}));
