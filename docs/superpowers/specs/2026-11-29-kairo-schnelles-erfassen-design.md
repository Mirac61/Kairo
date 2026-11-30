# Schnelles Erfassen: Aufgaben und Ideen vom iPhone

Stand: 2026-11-29 · Status: freigegeben am 2026-11-29

## Warum

Kairo wird selten geöffnet: Es packt nicht, und Eintragen fühlt sich nach Arbeit an. Unterwegs fallen vor allem Aufgaben und Ideen an. Sie festzuhalten soll fast nichts kosten.

## Ziele und Nicht-Ziele

- **Ziel:** Vom iPhone aus: Kurzbefehl starten, tippen oder diktieren, ein Tipp in Kairo, gespeichert.
- **Ziel:** Dasselbe Feld speichert auch in Kairo selbst (Handy und Mac) Ideen.
- **Nicht-Ziel:** Speichern, ohne Kairo zu öffnen. Eigener Bereich für Ideen. Automatisches Sortieren, auch nicht durch Jarvis. Offline-Erfassen (VPN ist immer an). Morgenmeldung (eigener Entwurf, folgt).
- **Fehlschlag wäre:** Ein eingegebener Text geht verloren, oder das Erfassen dauert länger als in der Notizen-App des iPhones.

## Ansätze

| Ansatz | Dafür | Dagegen |
|---|---|---|
| **A: Über die App (gewählt)** | Man sieht, was gespeichert wird. Kein Zugangsschlüssel im Kurzbefehl. Kürzel wie `#Projekt` oder `@fr` gelten wie gewohnt. | Kairo öffnet sich, ein zusätzlicher Tipp. |
| B: Direkt speichern | Am schnellsten, vermutlich auch über Siri. | Neuer Endpunkt, eigener Schlüssel nur zum Anlegen. Die Kürzel werden heute in der Oberfläche ausgewertet (`lib/quickAdd.ts`). |

Gewählt hat Mirac A. B kann später auf derselben Ablage für Ideen aufbauen.

## Entwurf

1. **Kurzbefehl** (Anleitung in der Doku, kein Code): Text abfragen (Diktat über die Tastatur), für die URL codieren, `<Kairo-Adresse>/tasks?new=1&text=…` öffnen. Diesen Link versteht Kairo schon, auch beim ersten Laden. `<Kairo-Adresse>` ist genau die Adresse, die auch die App auf dem Home-Bildschirm nutzt (mit HTTPS `https://<wg-ip>`, siehe `docs/PI_DEPLOYMENT.md`); `http://<wg-ip>:8742` wäre für den Browser eine andere Seite mit eigener Anmeldung.
2. **Schnelleingabe:** zeigt, sobald Text im Feld steht, zwei antippbare Knöpfe: **„Als Aufgabe“** und **„Als Idee“**. Heute gibt es dort keinen Knopf zum Anlegen, nur den Hinweis „↵ Anlegen“. Das reicht auf dem iPhone vermutlich nicht, weil nach dem Öffnen eines Links ohne Antippen keine Tastatur erscheint. Die Eingabetaste legt weiter eine Aufgabe an. Kein neues Feld, keine neue Seite.
3. **Ablage:** Notiz `Ideen.md` im Notizen-Hauptordner. Neueste oben, unter der Überschrift `# Ideen`, eine Zeile je Idee: `- 2026-11-29 Heizung im Bad prüfen`. Kürzel werden nicht ausgewertet. Hat der Text mehrere Zeilen, werden sie mit Leerzeichen zu einer verbunden (Claudes Wahl). Sonst bleibt er unverändert. Das Einfügen mehrerer Zeilen als mehrere Aufgaben bleibt, wie es ist.
4. **Rückmeldung:** Hinweis „Idee gespeichert“, das Feld wird erst dann geleert.
5. **Anmeldung:** Ist man abgemeldet, merkt sich Kairo das Ziel samt Text und öffnet es nach der Anmeldung. Heute geht beides verloren. Erlaubt sind nur Ziele innerhalb von Kairo, keine fremden Adressen.

## Grenzen und Fehlerfälle

- Gespeichert wird über die vorhandene Notizen-Schnittstelle. Fehlt `Ideen.md`, wird sie angelegt.
- Wurde die Notiz zwischenzeitlich geändert (Konflikt), wird neu gelesen und **einmal** erneut versucht. Nie mit Gewalt überschreiben.
- Bei jedem Fehler bleibt der Text im Feld, mit Fehlermeldung.
- Vorhandener Inhalt von `Ideen.md` bleibt erhalten, auch wenn die Überschrift fehlt; dann kommt die Zeile ganz nach oben.
- Der Text steht kurz in der URL und damit möglicherweise im Browserverlauf des iPhones und in Protokollen des eigenen Servers.

## Prüfung

- Unit-Tests für das Einfügen der Zeile: leere Notiz, mit und ohne Überschrift, mehrzeiliger Text.
- e2e: Idee speichern legt `Ideen.md` an und ergänzt sie; Link öffnen im abgemeldeten Zustand, anmelden, Text steht im Feld.
- Auf dem iPhone ausprobieren. **Erwartung, noch nicht geprüft:** Der Kurzbefehl öffnet Safari, nicht die App vom Home-Bildschirm. Beide haben getrennte Anmeldungen, auch bei gleicher Adresse, in Safari ist also einmal eine eigene Anmeldung nötig. Zu prüfen: Stimmt das, wie lange hält die Anmeldung, und lässt sich mit einem Tipp speichern? Ist das zu lästig, wird B neu bewertet.

## Offen für den Bauenden

Genaue Platzierung der Knöpfe, englische Texte, ob der Hinweis einen Link „Ansehen“ zur Notiz bekommt.
