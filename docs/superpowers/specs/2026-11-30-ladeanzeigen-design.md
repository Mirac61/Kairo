# Ladeanzeigen für langsames Netz

Freigegeben am 30.11.2026.

## Ziel
Bei langsamem Netz sieht man, dass etwas passiert. Die Platzhalter sehen aus wie die jeweilige Seite.

## Nicht dabei
Ladeanzeigen auf einzelnen Knöpfen beim Speichern, Offline-Modus, neue Abhängigkeiten.

## Wege
- **Gewählt: Skeletons je Seite** im Layout-Container der Seite, eine gemeinsame CSS-Klasse. Handy-Layout kommt über die vorhandenen Regeln mit.
- Ein allgemeines Skeleton: weniger Arbeit, passt aber nicht zur Seite.
- PrimeVue `Skeleton`: bringt gegenüber einer CSS-Klasse mit den eigenen Farben nichts.

## Teile
1. Skeleton nur beim ersten Laden (`!loaded`, nicht „lädt gerade“), erscheint nach etwa 150 ms. Schlägt das Laden fehl, gilt die Seite als geladen und zeigt den Fehler.
2. Keine Leer-Anzeige, bevor die Daten da sind.
3. Dünner Balken oben beim Seitenwechsel (auch beim ersten Aufruf während der Anmeldeprüfung).
4. Kleine Ladeanimation in `index.html`, bis die App startet.
5. Reduzierte Bewegung (System und App-Einstellung) hält die Animationen an, ohne den Platzhalter zu verstecken. Screenreader bekommen „Lädt …“.
